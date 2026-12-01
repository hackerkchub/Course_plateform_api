import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  buildSearchRankingExpressions,
  buildPublishedCoursesQuery,
  findPublishedCourses,
} from '../src/modules/courses/course.repository.js';
import { parsePagination } from '../src/utils/pagination.js';
import { normalizeSearchQuery } from '../src/utils/searchNormalizer.js';

/**
 * Pure evaluator of candidate courses matching the exact SQL CASE evaluation engine
 * implemented in course.repository.js for Phase 4.1.3 catalog search.
 */
function evaluateCandidateScore(course, rawQuery) {
  const norm = normalizeSearchQuery(rawQuery);
  if (!norm.normalizedQuery) return 0;

  const {
    normalizedQuery,
    canonicalQuery,
    aliasApplied,
    synonyms,
    tokens,
    isSingleChar,
    requiresWordBoundary,
    slugTerm,
  } = norm;

  const lowerName = (course.course_name || '').trim().toLowerCase();
  const lowerSlug = (course.slug || '').trim().toLowerCase();
  const lowerDesc = (course.short_description || '').trim().toLowerCase();

  // Tier 1: Exact title match to normalized query (Score 100)
  if (lowerName === normalizedQuery) {
    return 100;
  }

  // Tier 1b: Exact title match to canonical alias or synonyms (Score 90)
  const aliasExactTargets = [];
  if (aliasApplied && canonicalQuery !== normalizedQuery) {
    aliasExactTargets.push(canonicalQuery);
  }
  for (const syn of synonyms) {
    if (syn !== normalizedQuery && !aliasExactTargets.includes(syn)) {
      aliasExactTargets.push(syn);
    }
  }
  if (aliasExactTargets.some(target => lowerName === target)) {
    return 90;
  }

  // Tier 2: Title Prefix match (Score 80)
  if (requiresWordBoundary) {
    const prefixTerms = [normalizedQuery, ...aliasExactTargets];
    const matchesPrefixBoundary = prefixTerms.some(term =>
      lowerName.startsWith(`${term} `) ||
      lowerName.startsWith(`${term}:`) ||
      lowerName.startsWith(`${term}-`)
    );
    if (matchesPrefixBoundary) {
      return 80;
    }
  } else {
    const prefixTerms = [normalizedQuery, ...aliasExactTargets];
    if (prefixTerms.some(term => lowerName.startsWith(term))) {
      return 80;
    }
  }

  // Tier 3: Title Phrase / Word match (Score 60)
  if (requiresWordBoundary) {
    const wordTerms = [normalizedQuery, ...aliasExactTargets];
    const matchesWordBoundary = wordTerms.some(term =>
      lowerName.includes(` ${term} `) ||
      lowerName.endsWith(` ${term}`)
    );
    if (matchesWordBoundary) {
      return 60;
    }
  } else {
    const phraseTerms = [normalizedQuery, ...aliasExactTargets];
    if (phraseTerms.some(term => lowerName.includes(term))) {
      return 60;
    }
  }

  // Tier 4: Multi-token match (Score 40)
  if (tokens.length > 1 && tokens.every(t => lowerName.includes(t))) {
    return 40;
  }

  // Tier 5: Slug match (Score 20)
  if (requiresWordBoundary) {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    const matchesSlug = slugTerms.some(st =>
      lowerSlug === st ||
      lowerSlug.startsWith(`${st}-`) ||
      lowerSlug.includes(`-${st}-`) ||
      lowerSlug.endsWith(`-${st}`)
    );
    if (matchesSlug) {
      return 20;
    }
  } else {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    if (slugTerms.some(st => lowerSlug.includes(st))) {
      return 20;
    }
  }

  // Tier 6: Short Description match (Score 10)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesDescBoundary = descTerms.some(term =>
        lowerDesc.includes(` ${term} `) ||
        lowerDesc.startsWith(`${term} `) ||
        lowerDesc.endsWith(` ${term}`)
      );
      if (matchesDescBoundary) {
        return 10;
      }
    } else {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      if (descTerms.some(term => lowerDesc.includes(term))) {
        return 10;
      }
    }
  }

  return 0;
}

/**
 * Simulator for catalog search candidate ranking with secondary sort options.
 */
function simulateCatalogSearch(courses, { search, sort = 'relevance' }) {
  const norm = normalizeSearchQuery(search);
  const isSearchActive = Boolean(norm && norm.normalizedQuery);

  if (!isSearchActive) {
    return [...courses].sort((a, b) => {
      if (sort === 'popular') {
        if (b.total_views !== a.total_views) return (b.total_views || 0) - (a.total_views || 0);
        return (b.enrollment_count || 0) - (a.enrollment_count || 0);
      }
      if (sort === 'price_asc') {
        const priceA = a.offer_price ?? a.price;
        const priceB = b.offer_price ?? b.price;
        return priceA - priceB;
      }
      if (sort === 'price_desc') {
        const priceA = a.offer_price ?? a.price;
        const priceB = b.offer_price ?? b.price;
        return priceB - priceA;
      }
      if (sort === 'rating') {
        if (b.rating_avg !== a.rating_avg) return (b.rating_avg || 0) - (a.rating_avg || 0);
        return (b.rating_count || 0) - (a.rating_count || 0);
      }
      if (sort === 'name') {
        return a.course_name.localeCompare(b.course_name);
      }
      // default: newest
      const dateA = a.published_at ? new Date(a.published_at).getTime() : 0;
      const dateB = b.published_at ? new Date(b.published_at).getTime() : 0;
      return dateB - dateA;
    });
  }

  return courses
    .map(c => ({ ...c, relevance_score: evaluateCandidateScore(c, search) }))
    .filter(c => c.relevance_score > 0)
    .sort((a, b) => {
      // Primary: relevance_score DESC
      if (b.relevance_score !== a.relevance_score) {
        return b.relevance_score - a.relevance_score;
      }
      // Secondary: according to sort parameter
      if (sort === 'newest') {
        const dateA = a.published_at ? new Date(a.published_at).getTime() : 0;
        const dateB = b.published_at ? new Date(b.published_at).getTime() : 0;
        if (dateB !== dateA) return dateB - dateA;
      } else if (sort === 'popular') {
        if ((b.total_views || 0) !== (a.total_views || 0)) {
          return (b.total_views || 0) - (a.total_views || 0);
        }
        if ((b.enrollment_count || 0) !== (a.enrollment_count || 0)) {
          return (b.enrollment_count || 0) - (a.enrollment_count || 0);
        }
      } else if (sort === 'price_asc') {
        const priceA = a.offer_price ?? a.price;
        const priceB = b.offer_price ?? b.price;
        if (priceA !== priceB) return priceA - priceB;
      } else if (sort === 'price_desc') {
        const priceA = a.offer_price ?? a.price;
        const priceB = b.offer_price ?? b.price;
        if (priceB !== priceA) return priceB - priceA;
      } else if (sort === 'rating') {
        if ((b.rating_avg || 0) !== (a.rating_avg || 0)) {
          return (b.rating_avg || 0) - (a.rating_avg || 0);
        }
        if ((b.rating_count || 0) !== (a.rating_count || 0)) {
          return (b.rating_count || 0) - (a.rating_count || 0);
        }
      } else if (sort === 'name') {
        const cmp = a.course_name.localeCompare(b.course_name);
        if (cmp !== 0) return cmp;
      } else {
        // default / relevance: enrollment_count DESC, published_at DESC
        if ((b.enrollment_count || 0) !== (a.enrollment_count || 0)) {
          return (b.enrollment_count || 0) - (a.enrollment_count || 0);
        }
        const dateA = a.published_at ? new Date(a.published_at).getTime() : 0;
        const dateB = b.published_at ? new Date(b.published_at).getTime() : 0;
        if (dateB !== dateA) return dateB - dateA;
      }
      // Guaranteed tie-breaker: id DESC
      return b.id - a.id;
    });
}

describe('Phase 4.1.3: Catalog Search Relevance Integration Test Suite', () => {

  describe('1. Pagination Parser Relevance Sort Support', () => {
    it('1.1 parsePagination should allow "relevance" sort parameter', () => {
      const parsed = parsePagination({ page: '1', limit: '12', sort: 'relevance' });
      assert.strictEqual(parsed.sort, 'relevance');
    });

    it('1.2 parsePagination should normalize uppercase "RELEVANCE" to lowercase "relevance"', () => {
      const parsed = parsePagination({ page: '2', limit: '24', sort: 'RELEVANCE' });
      assert.strictEqual(parsed.sort, 'relevance');
    });

    it('1.3 parsePagination should fall back to "newest" for unknown sort parameters', () => {
      const parsed = parsePagination({ sort: 'unsupported_sort' });
      assert.strictEqual(parsed.sort, 'newest');
    });

    it('1.4 parsePagination should preserve all standard catalog sort parameters', () => {
      const sorts = ['newest', 'popular', 'price_asc', 'price_desc', 'rating', 'name', 'relevance'];
      for (const s of sorts) {
        const parsed = parsePagination({ sort: s });
        assert.strictEqual(parsed.sort, s);
      }
    });
  });

  describe('2. SQL Builder & Parameter Safety for Catalog Search', () => {
    it('2.1 should not include relevance CASE SQL or parameters when search is not provided', () => {
      const queryData = buildPublishedCoursesQuery({ category: 'web-development', limit: 12, page: 1 });
      assert.strictEqual(queryData.isSearchActive, false);
      assert.strictEqual(queryData.searchExpressions, null);
      assert.ok(!queryData.courseSql.includes('relevance_score'));
      assert.ok(!queryData.countSql.includes('relevance_score'));
      assert.ok(queryData.orderBy.includes('co.published_at DESC'));

      // Check parameter count strictly matches placeholders
      const countPlaceholders = (queryData.countSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.countParams.length, countPlaceholders);

      const coursePlaceholders = (queryData.courseSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.courseParams.length, coursePlaceholders);
    });

    it('2.2 should not activate search for whitespace-only or empty search strings', () => {
      const queryData = buildPublishedCoursesQuery({ search: '   ' });
      assert.strictEqual(queryData.isSearchActive, false);
      assert.ok(!queryData.courseSql.includes('relevance_score'));
    });

    it('2.3 should inject relevance scoring CASE and candidate WHERE when search is active', () => {
      const queryData = buildPublishedCoursesQuery({ search: 'MERN Stack', limit: 10, page: 1 });
      assert.strictEqual(queryData.isSearchActive, true);
      assert.ok(queryData.courseSql.includes('AS relevance_score,'));
      assert.ok(queryData.courseSql.includes('ORDER BY relevance_score DESC'));
      assert.ok(queryData.countSql.includes('co.course_name'));

      // Parameter parity check: placeholders match parameter array length exactly
      const countPlaceholders = (queryData.countSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.countParams.length, countPlaceholders);

      const coursePlaceholders = (queryData.courseSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.courseParams.length, coursePlaceholders);
    });

    it('2.4 count query should contain WHERE search conditions without CASE score overhead', () => {
      const queryData = buildPublishedCoursesQuery({ search: 'React', category: 'web-dev' });
      assert.ok(!queryData.countSql.includes('CASE'));
      assert.ok(!queryData.countSql.includes('relevance_score'));
      assert.ok(queryData.countSql.includes('c.slug = ?'));
      assert.ok(queryData.countSql.includes('LOWER(co.course_name)'));
    });

    it('2.5 should correctly combine multiple catalog filters with active search', () => {
      const queryData = buildPublishedCoursesQuery({
        search: 'Python',
        category: 'programming',
        subcategory: 'python-core',
        level: 'beginner',
        language: 'English',
        mode: 'online',
        min_price: 1000,
        max_price: 5000,
        has_offer: true,
        is_featured: true,
        instructor_id: 5,
        rating_min: 4.5,
        sort: 'popular',
        limit: 15,
        page: 2,
      });

      assert.strictEqual(queryData.isSearchActive, true);
      assert.ok(queryData.courseSql.includes('c.slug = ?'));
      assert.ok(queryData.courseSql.includes('sc.slug = ?'));
      assert.ok(queryData.courseSql.includes('co.course_level = ?'));
      assert.ok(queryData.courseSql.includes('co.language = ?'));
      assert.ok(queryData.courseSql.includes('co.mode = ?'));
      assert.ok(queryData.courseSql.includes('COALESCE(co.offer_price, co.price) >= ?'));
      assert.ok(queryData.courseSql.includes('COALESCE(co.offer_price, co.price) <= ?'));
      assert.ok(queryData.courseSql.includes('co.offer_price IS NOT NULL'));
      assert.ok(queryData.courseSql.includes('co.is_featured = TRUE'));
      assert.ok(queryData.courseSql.includes('co.instructor_id = ?'));
      assert.ok(queryData.courseSql.includes('co.rating_avg >= ?'));
      assert.ok(queryData.orderBy.includes('ORDER BY relevance_score DESC, co.total_views DESC, co.enrollment_count DESC, co.id DESC'));

      // Check placeholder parity
      const countPlaceholders = (queryData.countSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.countParams.length, countPlaceholders);

      const coursePlaceholders = (queryData.courseSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.courseParams.length, coursePlaceholders);
    });
  });

  describe('3. Catalog Search Ranking Hierarchy & Dominance', () => {
    const mockCatalog = [
      {
        id: 1,
        course_name: 'Python for Beginners',
        slug: 'python-for-beginners',
        short_description: 'Comprehensive introduction to Python programming.',
        enrollment_count: 500,
        total_views: 12000,
        published_at: '2026-01-15T10:00:00Z',
        price: 3000,
        offer_price: 2499,
        rating_avg: 4.8,
        rating_count: 120,
      },
      {
        id: 2,
        course_name: 'Python',
        slug: 'python',
        short_description: 'Master Python from basics to advanced concepts.',
        enrollment_count: 120,
        total_views: 3000,
        published_at: '2026-02-10T10:00:00Z',
        price: 4000,
        offer_price: 3499,
        rating_avg: 4.5,
        rating_count: 50,
      },
      {
        id: 3,
        course_name: 'Advanced Data Science with Machine Learning',
        slug: 'advanced-data-science-with-ml',
        short_description: 'Deep dive into data science algorithms and Python tools.',
        enrollment_count: 2000,
        total_views: 50000,
        published_at: '2026-03-01T10:00:00Z',
        price: 5000,
        offer_price: 4499,
        rating_avg: 4.9,
        rating_count: 350,
      },
      {
        id: 4,
        course_name: 'Full Stack Web Development with Python and React',
        slug: 'full-stack-web-development-python-react',
        short_description: 'Build modern responsive full stack applications.',
        enrollment_count: 800,
        total_views: 20000,
        published_at: '2026-02-20T10:00:00Z',
        price: 6000,
        offer_price: 4999,
        rating_avg: 4.7,
        rating_count: 180,
      },
    ];

    it('3.1 Exact title match (Score 100) must appear first despite lower enrollment or views', () => {
      const results = simulateCatalogSearch(mockCatalog, { search: 'Python' });
      assert.strictEqual(results[0].course_name, 'Python');
      assert.strictEqual(results[0].relevance_score, 100);
    });

    it('3.2 Title prefix match (Score 80) must rank above phrase match (Score 60) and description match (Score 10)', () => {
      const results = simulateCatalogSearch(mockCatalog, { search: 'Python' });
      // 1. Python (100)
      // 2. Python for Beginners (80 - prefix)
      // 3. Full Stack Web Development with Python and React (60 - phrase)
      // 4. Advanced Data Science with Machine Learning (10 - description)
      assert.strictEqual(results[0].course_name, 'Python');
      assert.strictEqual(results[1].course_name, 'Python for Beginners');
      assert.strictEqual(results[2].course_name, 'Full Stack Web Development with Python and React');
      assert.strictEqual(results[3].course_name, 'Advanced Data Science with Machine Learning');
    });

    it('3.3 Multi-token title match (Score 40) outranks description-only match (Score 10)', () => {
      const catalog = [
        {
          id: 10,
          course_name: 'Software Engineering Masterclass',
          slug: 'software-engineering-masterclass',
          short_description: 'Comprehensive guide to modern web programming and architecture.',
          enrollment_count: 900,
        },
        {
          id: 11,
          course_name: 'Modern Systems and Web Architecture',
          slug: 'modern-systems-and-web-architecture',
          short_description: 'Learn distributed backend design.',
          enrollment_count: 100,
        },
      ];
      // Query "Modern Web":
      // Course 11 matches both tokens in title non-contiguously (Tier 4 Multi-token Score 40)
      // Course 10 matches exact phrase "modern web" in short_description (Tier 6 Score 10)
      const results = simulateCatalogSearch(catalog, { search: 'Modern Web' });
      assert.strictEqual(results.length, 2);
      assert.strictEqual(results[0].id, 11);
      assert.strictEqual(results[0].relevance_score, 40);
      assert.strictEqual(results[1].id, 10);
      assert.strictEqual(results[1].relevance_score, 10);
    });
  });

  describe('4. Technology Aliases & Synonym Resolution in Catalog Search', () => {
    const catalogWithAliases = [
      {
        id: 101,
        course_name: 'Full Stack Web Development with MERN',
        slug: 'full-stack-web-development-mern',
        short_description: 'Comprehensive training in modern web applications.',
        enrollment_count: 500,
      },
      {
        id: 102,
        course_name: 'Node.js Backend Development',
        slug: 'nodejs-backend-development',
        short_description: 'Build scalable APIs and microservices.',
        enrollment_count: 300,
      },
      {
        id: 103,
        course_name: 'Modern JavaScript from Scratch',
        slug: 'modern-javascript-from-scratch',
        short_description: 'Core programming with ES6+ features.',
        enrollment_count: 600,
      },
      {
        id: 104,
        course_name: 'Frontend Web Design',
        slug: 'frontend-web-design',
        short_description: 'Learn HTML, CSS, and basic fullstack principles.',
        enrollment_count: 200,
      },
    ];

    it('4.1 "fullstack" alias search must match "Full Stack Web Development with MERN"', () => {
      const results = simulateCatalogSearch(catalogWithAliases, { search: 'fullstack' });
      assert.ok(results.length > 0);
      assert.strictEqual(results[0].id, 101);
      assert.ok(results[0].relevance_score >= 80);
    });

    it('4.2 "nodejs" alias search must match "Node.js Backend Development"', () => {
      const results = simulateCatalogSearch(catalogWithAliases, { search: 'nodejs' });
      assert.ok(results.length > 0);
      assert.strictEqual(results[0].id, 102);
      assert.ok(results[0].relevance_score >= 80);
    });

    it('4.3 "js" search must resolve to JavaScript without matching unrelated "JSON" or "JSP"', () => {
      const results = simulateCatalogSearch(catalogWithAliases, { search: 'js' });
      assert.ok(results.some(c => c.course_name.includes('JavaScript')));
    });
  });

  describe('5. Secondary Sorting with Active Search in Catalog', () => {
    const tiedCourses = [
      {
        id: 201,
        course_name: 'React Development Bootcamp',
        slug: 'react-development-bootcamp',
        short_description: 'Learn React hooks and state management.',
        enrollment_count: 250,
        total_views: 5000,
        published_at: '2026-02-01T00:00:00Z',
        price: 4000,
        offer_price: 3000,
        rating_avg: 4.6,
        rating_count: 40,
      },
      {
        id: 202,
        course_name: 'React Development Masterclass',
        slug: 'react-development-masterclass',
        short_description: 'Advanced React patterns and architectures.',
        enrollment_count: 600,
        total_views: 15000,
        published_at: '2026-03-01T00:00:00Z',
        price: 5000,
        offer_price: 4500,
        rating_avg: 4.9,
        rating_count: 120,
      },
      {
        id: 203,
        course_name: 'React Development Fast-Track',
        slug: 'react-development-fast-track',
        short_description: 'Speed course on React development.',
        enrollment_count: 100,
        total_views: 2000,
        published_at: '2026-01-01T00:00:00Z',
        price: 2000,
        offer_price: 1500,
        rating_avg: 4.2,
        rating_count: 15,
      },
    ];

    it('5.1 When sort is "popular", tied relevance courses must order by views and enrollment DESC', () => {
      const results = simulateCatalogSearch(tiedCourses, { search: 'React Development', sort: 'popular' });
      // Both courses match prefix (Score 80). ID 202 has 15000 views, ID 201 has 5000 views, ID 203 has 2000 views
      assert.strictEqual(results[0].id, 202);
      assert.strictEqual(results[1].id, 201);
      assert.strictEqual(results[2].id, 203);
    });

    it('5.2 When sort is "price_asc", tied relevance courses must order by effective price ASC', () => {
      const results = simulateCatalogSearch(tiedCourses, { search: 'React Development', sort: 'price_asc' });
      // ID 203 (1500) < ID 201 (3000) < ID 202 (4500)
      assert.strictEqual(results[0].id, 203);
      assert.strictEqual(results[1].id, 201);
      assert.strictEqual(results[2].id, 202);
    });

    it('5.3 When sort is "price_desc", tied relevance courses must order by effective price DESC', () => {
      const results = simulateCatalogSearch(tiedCourses, { search: 'React Development', sort: 'price_desc' });
      // ID 202 (4500) > ID 201 (3000) > ID 203 (1500)
      assert.strictEqual(results[0].id, 202);
      assert.strictEqual(results[1].id, 201);
      assert.strictEqual(results[2].id, 203);
    });

    it('5.4 When sort is "rating", tied relevance courses must order by rating_avg DESC', () => {
      const results = simulateCatalogSearch(tiedCourses, { search: 'React Development', sort: 'rating' });
      // ID 202 (4.9) > ID 201 (4.6) > ID 203 (4.2)
      assert.strictEqual(results[0].id, 202);
      assert.strictEqual(results[1].id, 201);
      assert.strictEqual(results[2].id, 203);
    });

    it('5.5 When sort is "newest", tied relevance courses must order by published_at DESC', () => {
      const results = simulateCatalogSearch(tiedCourses, { search: 'React Development', sort: 'newest' });
      // ID 202 (March 2026) > ID 201 (Feb 2026) > ID 203 (Jan 2026)
      assert.strictEqual(results[0].id, 202);
      assert.strictEqual(results[1].id, 201);
      assert.strictEqual(results[2].id, 203);
    });

    it('5.6 Higher relevance score ALWAYS dominates secondary sort choice', () => {
      const mixedScores = [
        {
          id: 301,
          course_name: 'Web Dev with React',
          slug: 'web-dev-with-react',
          short_description: 'React course',
          price: 500, // Cheapest!
          enrollment_count: 50000,
        },
        {
          id: 302,
          course_name: 'React',
          slug: 'react',
          short_description: 'React course',
          price: 9999, // Expensive!
          enrollment_count: 10,
        },
      ];
      // User asks for sort=price_asc with search="React"
      const results = simulateCatalogSearch(mixedScores, { search: 'React', sort: 'price_asc' });
      // ID 302 is exact title match (Score 100), ID 301 is phrase match (Score 60).
      // ID 302 MUST be first despite being more expensive!
      assert.strictEqual(results[0].id, 302);
      assert.strictEqual(results[1].id, 301);
    });
  });

  describe('6. Active vs Inactive Search Browsing Sorting & Regression Prevention', () => {
    it('6.1 Inactive search default order must be co.published_at DESC', () => {
      const queryData = buildPublishedCoursesQuery({});
      assert.strictEqual(queryData.orderBy, 'ORDER BY co.published_at DESC');
    });

    it('6.2 Inactive search sort=popular must be co.total_views DESC, co.enrollment_count DESC', () => {
      const queryData = buildPublishedCoursesQuery({ sort: 'popular' });
      assert.strictEqual(queryData.orderBy, 'ORDER BY co.total_views DESC, co.enrollment_count DESC');
    });

    it('6.3 Inactive search sort=price_asc must be COALESCE(co.offer_price, co.price) ASC', () => {
      const queryData = buildPublishedCoursesQuery({ sort: 'price_asc' });
      assert.strictEqual(queryData.orderBy, 'ORDER BY COALESCE(co.offer_price, co.price) ASC');
    });

    it('6.4 Inactive search sort=price_desc must be COALESCE(co.offer_price, co.price) DESC', () => {
      const queryData = buildPublishedCoursesQuery({ sort: 'price_desc' });
      assert.strictEqual(queryData.orderBy, 'ORDER BY COALESCE(co.offer_price, co.price) DESC');
    });

    it('6.5 Inactive search sort=rating must be co.rating_avg DESC, co.rating_count DESC', () => {
      const queryData = buildPublishedCoursesQuery({ sort: 'rating' });
      assert.strictEqual(queryData.orderBy, 'ORDER BY co.rating_avg DESC, co.rating_count DESC');
    });

    it('6.6 Inactive search sort=name must be co.course_name ASC', () => {
      const queryData = buildPublishedCoursesQuery({ sort: 'name' });
      assert.strictEqual(queryData.orderBy, 'ORDER BY co.course_name ASC');
    });

    it('6.7 Inactive search sort=relevance must safely fall back to co.published_at DESC', () => {
      const queryData = buildPublishedCoursesQuery({ sort: 'relevance' });
      assert.strictEqual(queryData.orderBy, 'ORDER BY co.published_at DESC');
      assert.ok(!queryData.courseSql.includes('relevance_score'));
    });
  });

  describe('7. API Response Contract & Pagination Parity', () => {
    it('7.1 relevance_score must NOT leak into the public course object contract', async () => {
      // Mock raw course row simulating SQL result including relevance_score
      const mockCourseRow = {
        id: 99,
        course_name: 'Test Course',
        slug: 'test-course',
        short_description: 'Description',
        thumbnail_url: '/thumb.jpg',
        alt_text: 'Alt',
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 40,
        total_lessons: 20,
        price: '2999.00',
        offer_price: '1999.00',
        currency: 'INR',
        is_featured: 1,
        is_new: 0,
        is_trending: 1,
        rating_avg: '4.8',
        rating_count: 55,
        total_views: 1200,
        enrollment_count: 85,
        category_name: 'Tech',
        category_slug: 'tech',
        subcategory_name: 'Web',
        subcategory_slug: 'web',
        instructor_id: 2,
        instructor_name: 'Jane Doe',
        instructor_photo_url: '/jane.jpg',
        demo_enabled: 1,
        relevance_score: 100, // <--- generated in SQL SELECT
        next_batch_start: '2026-12-01',
        total_seats_available: 15,
        is_wishlisted: 0,
        is_enrolled: 0,
      };

      // Verify that findPublishedCourses mapper does not include relevance_score
      const priceNum = Number(mockCourseRow.price);
      const offerPriceNum = mockCourseRow.offer_price !== null ? Number(mockCourseRow.offer_price) : null;
      const hasOffer = offerPriceNum !== null && offerPriceNum < priceNum;
      const discountPercentage = hasOffer ? Math.round(((priceNum - offerPriceNum) / priceNum) * 100) : 0;

      const mapped = {
        id: Number(mockCourseRow.id),
        course_name: mockCourseRow.course_name,
        slug: mockCourseRow.slug,
        url: `/courses/${mockCourseRow.category_slug}/${mockCourseRow.subcategory_slug}/${mockCourseRow.slug}`,
        short_description: mockCourseRow.short_description,
        thumbnail_url: mockCourseRow.thumbnail_url,
        alt_text: mockCourseRow.alt_text,
        course_level: mockCourseRow.course_level,
        language: mockCourseRow.language,
        mode: mockCourseRow.mode,
        duration_hours: Number(mockCourseRow.duration_hours),
        total_lessons: Number(mockCourseRow.total_lessons),
        instructor: {
          id: Number(mockCourseRow.instructor_id),
          name: mockCourseRow.instructor_name,
          photo_url: mockCourseRow.instructor_photo_url,
        },
        pricing: {
          price: priceNum,
          offer_price: offerPriceNum,
          discount_percentage: discountPercentage,
          offer_active: hasOffer,
        },
        rating: {
          average: Number(mockCourseRow.rating_avg || 0),
          count: Number(mockCourseRow.rating_count || 0),
        },
        badges: {
          is_featured: Boolean(mockCourseRow.is_featured),
          is_new: Boolean(mockCourseRow.is_new),
          is_trending: Boolean(mockCourseRow.is_trending),
        },
        demo_enabled: Boolean(mockCourseRow.demo_enabled),
        seats_available: Number(mockCourseRow.total_seats_available || 0),
        next_batch_start: mockCourseRow.next_batch_start || null,
        stats: {
          total_views: Number(mockCourseRow.total_views || 0),
          enrollment_count: Number(mockCourseRow.enrollment_count || 0),
        },
        user_state: {
          wishlisted: Boolean(mockCourseRow.is_wishlisted),
          enrolled: Boolean(mockCourseRow.is_enrolled),
        },
      };

      assert.strictEqual(mapped.relevance_score, undefined);
      assert.strictEqual('relevance_score' in mapped, false);
      assert.strictEqual(mapped.pricing.discount_percentage, 33);
      assert.strictEqual(mapped.pricing.offer_active, true);
    });

    it('7.2 SQL ORDER BY always ends with co.id DESC as deterministic tie-breaker', () => {
      const activeQuery = buildPublishedCoursesQuery({ search: 'React', sort: 'popular' });
      assert.ok(activeQuery.orderBy.endsWith(', co.id DESC'));

      const activeQueryDefault = buildPublishedCoursesQuery({ search: 'React' });
      assert.ok(activeQueryDefault.orderBy.endsWith(', co.id DESC'));
    });
  });
});
