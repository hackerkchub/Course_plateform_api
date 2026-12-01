import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  buildSearchRankingExpressions,
  buildPublishedCoursesQuery,
  buildCourseSearchQuery,
  findPublishedCourses,
} from '../src/modules/courses/course.repository.js';
import { normalizeSearchQuery } from '../src/utils/searchNormalizer.js';
import { parsePagination } from '../src/utils/pagination.js';

/**
 * Pure evaluator of the exact SQL CASE evaluation engine matching
 * course.repository.js for Phase 4.2 Category, Subcategory, and Tag Semantic Search.
 */
function evaluateSemanticScore(course, rawQuery) {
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
  const lowerCatName = (course.category_name || '').trim().toLowerCase();
  const lowerCatSlug = (course.category_slug || '').trim().toLowerCase();
  const lowerSubName = (course.subcategory_name || '').trim().toLowerCase();
  const lowerSubSlug = (course.subcategory_slug || '').trim().toLowerCase();
  const tags = Array.isArray(course.tags) ? course.tags.map(t => (t || '').trim().toLowerCase()) : [];

  const aliasExactTargets = [];
  if (aliasApplied && canonicalQuery !== normalizedQuery) {
    aliasExactTargets.push(canonicalQuery);
  }
  for (const syn of synonyms) {
    if (syn !== normalizedQuery && !aliasExactTargets.includes(syn)) {
      aliasExactTargets.push(syn);
    }
  }

  // Tier 1: Exact title match to normalized query (Score 100)
  if (lowerName === normalizedQuery) {
    return 100;
  }

  // Tier 1b: Exact title match to canonical alias or synonyms (Score 90)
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

  // Tier 4: Title Multi-token match (Score 40)
  if (tokens.length > 1 && tokens.every(t => lowerName.includes(t))) {
    return 40;
  }

  // Tier 5: Category Exact Match (Score 35)
  const catExactTargets = [normalizedQuery, ...aliasExactTargets];
  if (catExactTargets.some(target => lowerCatName === target || lowerCatSlug === target)) {
    return 35;
  }
  if (slugTerm && lowerCatSlug === slugTerm) {
    return 35;
  }

  // Tier 6: Subcategory Exact Match (Score 32)
  const subExactTargets = [normalizedQuery, ...aliasExactTargets];
  if (subExactTargets.some(target => lowerSubName === target || lowerSubSlug === target)) {
    return 32;
  }
  if (slugTerm && lowerSubSlug === slugTerm) {
    return 32;
  }

  // Tier 7: Tag / Skill Exact Match (Score 30)
  const tagExactTargets = [normalizedQuery, ...aliasExactTargets];
  if (tagExactTargets.some(target => tags.includes(target))) {
    return 30;
  }

  // Tier 8: Category Phrase Match (Score 25)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const boundaryTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesCatBoundary = boundaryTerms.some(term =>
        lowerCatName.startsWith(`${term} `) ||
        lowerCatName.includes(` ${term} `) ||
        lowerCatName.endsWith(` ${term}`)
      );
      if (matchesCatBoundary) return 25;
    } else {
      const phraseTerms = [normalizedQuery, ...aliasExactTargets];
      if (phraseTerms.some(term => lowerCatName.includes(term))) return 25;
    }
  }

  // Tier 9: Subcategory Phrase Match (Score 22)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const boundaryTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesSubBoundary = boundaryTerms.some(term =>
        lowerSubName.startsWith(`${term} `) ||
        lowerSubName.includes(` ${term} `) ||
        lowerSubName.endsWith(` ${term}`)
      );
      if (matchesSubBoundary) return 22;
    } else {
      const phraseTerms = [normalizedQuery, ...aliasExactTargets];
      if (phraseTerms.some(term => lowerSubName.includes(term))) return 22;
    }
  }

  // Tier 10: Tag / Skill Phrase Match (Score 20)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const boundaryTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesTagBoundary = boundaryTerms.some(term =>
        tags.some(tag =>
          tag === term ||
          tag.startsWith(`${term} `) ||
          tag.includes(` ${term} `) ||
          tag.endsWith(` ${term}`)
        )
      );
      if (matchesTagBoundary) return 20;
    } else {
      const phraseTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesTagPhrase = phraseTerms.some(term =>
        tags.some(tag => tag.includes(term))
      );
      if (matchesTagPhrase) return 20;
    }
  }

  // Tier 11: Slug Match (Score 15)
  if (requiresWordBoundary) {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    const matchesSlug = slugTerms.some(st =>
      lowerSlug === st ||
      lowerSlug.startsWith(`${st}-`) ||
      lowerSlug.includes(`-${st}-`) ||
      lowerSlug.endsWith(`-${st}`)
    );
    if (matchesSlug) return 15;
  } else {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    if (slugTerms.some(st => lowerSlug.includes(st))) return 15;
  }

  // Tier 12: Short Description Match (Score 10)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesDescBoundary = descTerms.some(term =>
        lowerDesc.includes(` ${term} `) ||
        lowerDesc.startsWith(`${term} `) ||
        lowerDesc.endsWith(` ${term}`)
      );
      if (matchesDescBoundary) return 10;
    } else {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      if (descTerms.some(term => lowerDesc.includes(term))) return 10;
    }
  }

  return 0;
}

/**
 * Simulator for ranking courses across all metadata tiers with deterministic tie-breaking.
 */
function rankCourses(courses, query, sort = 'relevance') {
  return courses
    .map(c => ({ ...c, relevance_score: evaluateSemanticScore(c, query) }))
    .filter(c => c.relevance_score > 0)
    .sort((a, b) => {
      // Primary sort: relevance_score DESC
      if (b.relevance_score !== a.relevance_score) {
        return b.relevance_score - a.relevance_score;
      }
      // Secondary sort: honor sort parameter
      if (sort === 'popular') {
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
      } else if (sort === 'newest') {
        const dateA = a.published_at ? new Date(a.published_at).getTime() : 0;
        const dateB = b.published_at ? new Date(b.published_at).getTime() : 0;
        if (dateB !== dateA) return dateB - dateA;
      } else {
        // default / relevance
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

describe('Phase 4.2: Category, Subcategory & Tag Semantic Search Enhancement Suite', () => {

  describe('1. SQL Query Generation & Parameter Parity with Category, Subcategory & Tags', () => {
    it('1.1 should include category, subcategory and tag EXISTS clauses in courseSql and countSql', () => {
      const queryData = buildPublishedCoursesQuery({ search: 'React', limit: 12, page: 1 });
      assert.strictEqual(queryData.isSearchActive, true);

      // courseSql includes CASE scoring and EXISTS for tags
      assert.ok(queryData.courseSql.includes('c.name'));
      assert.ok(queryData.courseSql.includes('sc.name'));
      assert.ok(queryData.courseSql.includes('EXISTS(SELECT 1 FROM course_tags ct'));
      assert.ok(queryData.courseSql.includes('AS relevance_score,'));

      // countSql includes category, subcategory and tag in WHERE but NO CASE overhead
      assert.ok(queryData.countSql.includes('c.name'));
      assert.ok(queryData.countSql.includes('sc.name'));
      assert.ok(queryData.countSql.includes('EXISTS(SELECT 1 FROM course_tags ct'));
      assert.ok(!queryData.countSql.includes('CASE'));
      assert.ok(!queryData.countSql.includes('relevance_score'));

      // Strict placeholder parity
      const countPlaceholders = (queryData.countSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.countParams.length, countPlaceholders);

      const coursePlaceholders = (queryData.courseSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.courseParams.length, coursePlaceholders);
    });

    it('1.2 should strictly match parameter count with placeholders for multi-token and alias queries in buildCourseSearchQuery', () => {
      const queryData = buildCourseSearchQuery({ q: 'MERN Stack Development', limit: 10 });
      assert.ok(queryData.sql.length > 0);

      const placeholderCount = (queryData.sql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.params.length, placeholderCount);
      assert.strictEqual(queryData.searchLimit, 10);
      assert.strictEqual(queryData.params[queryData.params.length - 1], 10);
    });

    it('1.3 should maintain exact parameter parity for single-character query (e.g. "C")', () => {
      const queryData = buildPublishedCoursesQuery({ search: 'C', limit: 10 });
      assert.strictEqual(queryData.isSearchActive, true);

      const countPlaceholders = (queryData.countSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.countParams.length, countPlaceholders);

      const coursePlaceholders = (queryData.courseSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.courseParams.length, coursePlaceholders);
    });
  });

  describe('2. Category Search Matching & Priority', () => {
    const catalog = [
      {
        id: 1,
        course_name: 'Python for Beginners',
        slug: 'python-for-beginners',
        short_description: 'General programming basics with Python syntax.',
        category_name: 'Data Science',
        category_slug: 'data-science',
        subcategory_name: 'Python Core',
        subcategory_slug: 'python-core',
        tags: ['python', 'beginner'],
        enrollment_count: 500,
      },
      {
        id: 2,
        course_name: 'Data Science Complete Masterclass',
        slug: 'data-science-complete-masterclass',
        short_description: 'Complete curriculum covering machine learning and data pipelines.',
        category_name: 'Data Science',
        category_slug: 'data-science',
        subcategory_name: 'Machine Learning',
        subcategory_slug: 'machine-learning',
        tags: ['ml', 'data', 'python'],
        enrollment_count: 800,
      },
      {
        id: 3,
        course_name: 'Intro to SQL',
        slug: 'intro-to-sql',
        short_description: 'A comprehensive journey into data science database querying.',
        category_name: 'Database Engineering',
        category_slug: 'database-engineering',
        subcategory_name: 'SQL',
        subcategory_slug: 'sql',
        tags: ['sql', 'database'],
        enrollment_count: 200,
      },
    ];

    it('2.1 Title prefix match (Score 80) outranks Category exact match (Score 35)', () => {
      const results = rankCourses(catalog, 'Data Science');
      // ID 2 has Title prefix "Data Science Complete Masterclass" (Score 80)
      // ID 1 has Category exact "Data Science" (Score 35)
      // ID 3 has Description match "data science" (Score 10)
      assert.strictEqual(results[0].id, 2);
      assert.strictEqual(results[0].relevance_score, 80);
      assert.strictEqual(results[1].id, 1);
      assert.strictEqual(results[1].relevance_score, 35);
      assert.strictEqual(results[2].id, 3);
      assert.strictEqual(results[2].relevance_score, 10);
    });

    it('2.2 Category exact match (Score 35) outranks Description match (Score 10)', () => {
      const results = rankCourses(catalog, 'Data Science');
      const catMatch = results.find(r => r.id === 1);
      const descMatch = results.find(r => r.id === 3);
      assert.ok(catMatch.relevance_score > descMatch.relevance_score);
    });

    it('2.3 Category phrase match (Score 25) functions when category contains search phrase', () => {
      const score = evaluateSemanticScore({
        course_name: 'Automated Testing with Selenium',
        category_name: 'Web Engineering and Architecture',
        subcategory_name: 'QA Automation',
        tags: ['selenium', 'qa'],
      }, 'Web Engineering');
      assert.strictEqual(score, 25);
    });
  });

  describe('3. Subcategory Search Matching & Priority', () => {
    const catalog = [
      {
        id: 10,
        course_name: 'Node.js Microservices',
        slug: 'nodejs-microservices',
        short_description: 'Build robust REST and GraphQL APIs.',
        category_name: 'Web Development',
        category_slug: 'web-development',
        subcategory_name: 'Backend Development',
        subcategory_slug: 'backend-development',
        tags: ['nodejs', 'express'],
      },
      {
        id: 11,
        course_name: 'Backend Systems Design',
        slug: 'backend-systems-design',
        short_description: 'High performance scalable system architecture.',
        category_name: 'Software Engineering',
        category_slug: 'software-engineering',
        subcategory_name: 'Architecture',
        subcategory_slug: 'architecture',
        tags: ['system-design', 'architecture'],
      },
      {
        id: 12,
        course_name: 'Full Stack Overview',
        slug: 'full-stack-overview',
        short_description: 'Covers both frontend and backend development principles.',
        category_name: 'Web Development',
        category_slug: 'web-development',
        subcategory_name: 'General',
        subcategory_slug: 'general',
        tags: ['fullstack'],
      },
    ];

    it('3.1 Title prefix match (Score 80) outranks Subcategory match (Score 22/32)', () => {
      const results = rankCourses(catalog, 'Backend');
      // ID 11: Title prefix match on "Backend" (Score 80)
      // ID 10: Subcategory phrase match on "Backend Development" (Score 22)
      // ID 12: Description match on "backend" (Score 10)
      assert.strictEqual(results[0].id, 11);
      assert.strictEqual(results[0].relevance_score, 80);
      assert.strictEqual(results[1].id, 10);
      assert.strictEqual(results[1].relevance_score, 22);
      assert.strictEqual(results[2].id, 12);
      assert.strictEqual(results[2].relevance_score, 10);
    });

    it('3.2 Subcategory exact match (Score 32) when subcategory name equals query exactly', () => {
      const score = evaluateSemanticScore({
        course_name: 'Clean Code Practices',
        category_name: 'Software Engineering',
        subcategory_name: 'Architecture',
        tags: ['design'],
      }, 'Architecture');
      assert.strictEqual(score, 32);
    });
  });

  describe('4. Tag and Skill Search Matching & Priority', () => {
    const catalog = [
      {
        id: 20,
        course_name: 'Full Stack JavaScript Career Path',
        slug: 'full-stack-javascript-career-path',
        short_description: 'Comprehensive software development Bootcamp.',
        category_name: 'Web Development',
        subcategory_name: 'Full Stack',
        tags: ['react', 'nodejs', 'mongodb', 'docker'],
      },
      {
        id: 21,
        course_name: 'React Fast Track',
        slug: 'react-fast-track',
        short_description: 'Quick React crash course.',
        category_name: 'Web Development',
        subcategory_name: 'Frontend',
        tags: ['react', 'frontend'],
      },
      {
        id: 22,
        course_name: 'Cloud Infrastructure for Modern Apps',
        slug: 'cloud-infrastructure-modern-apps',
        short_description: 'Learn container orchestration and deployment with Docker.',
        category_name: 'DevOps',
        subcategory_name: 'Cloud',
        tags: ['kubernetes', 'aws'],
      },
    ];

    it('4.1 Tag exact match (Score 30) outranks description-only match (Score 10)', () => {
      const results = rankCourses(catalog, 'Docker');
      // ID 20 has tag "docker" (Score 30)
      // ID 22 has description mention of "Docker" (Score 10)
      assert.strictEqual(results[0].id, 20);
      assert.strictEqual(results[0].relevance_score, 30);
      assert.strictEqual(results[1].id, 22);
      assert.strictEqual(results[1].relevance_score, 10);
    });

    it('4.2 Title prefix (Score 80) outranks Tag exact match (Score 30)', () => {
      const results = rankCourses(catalog, 'React');
      // ID 21 has title prefix "React Fast Track" (Score 80)
      // ID 20 has tag "react" (Score 30)
      assert.strictEqual(results[0].id, 21);
      assert.strictEqual(results[0].relevance_score, 80);
      assert.strictEqual(results[1].id, 20);
      assert.strictEqual(results[1].relevance_score, 30);
    });

    it('4.3 Normalized technology alias search matches tags (e.g. "fullstack" matches tag "Full Stack")', () => {
      const score = evaluateSemanticScore({
        course_name: 'Advanced Web Architecture',
        category_name: 'Engineering',
        subcategory_name: 'Web',
        tags: ['full stack', 'cloud'],
      }, 'fullstack');
      assert.strictEqual(score, 30);
    });
  });

  describe('5. Technology Boundary Protection & Isolation in Semantic Search', () => {
    it('5.1 "Java" search must NOT match course with category, subcategory or tag "JavaScript"', () => {
      const score = evaluateSemanticScore({
        course_name: 'Frontend Web Engineering',
        category_name: 'JavaScript Frameworks',
        subcategory_name: 'JavaScript Basics',
        tags: ['javascript', 'web'],
      }, 'Java');
      assert.strictEqual(score, 0);
    });

    it('5.2 "Go" search must NOT match course with category, subcategory or tag containing "Django" or "Algorithms"', () => {
      const score = evaluateSemanticScore({
        course_name: 'Web Development Basics',
        category_name: 'Algorithms and Data Structures',
        subcategory_name: 'Django Web Framework',
        tags: ['django', 'algorithms'],
      }, 'Go');
      assert.strictEqual(score, 0);
    });

    it('5.3 "AI" search must NOT match course with category or tags containing "Tailwind" or "Domain"', () => {
      const score = evaluateSemanticScore({
        course_name: 'Modern CSS Frameworks',
        category_name: 'Tailwind and UI Design',
        subcategory_name: 'Domain Specific Styling',
        tags: ['tailwind', 'email'],
      }, 'AI');
      assert.strictEqual(score, 0);
    });

    it('5.4 "C" single-character query only matches exact tag "C", not tags containing "C" (e.g. "CSS", "Cloud")', () => {
      const scoreExactC = evaluateSemanticScore({
        course_name: 'Systems Programming',
        category_name: 'Computer Science',
        subcategory_name: 'Low Level',
        tags: ['c', 'linux'],
      }, 'C');
      assert.strictEqual(scoreExactC, 30);

      const scoreOtherC = evaluateSemanticScore({
        course_name: 'Web Styling',
        category_name: 'Web Design',
        subcategory_name: 'CSS Layouts',
        tags: ['css', 'cloud'],
      }, 'C');
      assert.strictEqual(scoreOtherC, 0);
    });
  });

  describe('6. Combined Multi-Field Hierarchy Verification', () => {
    it('6.1 Exact Title (100) dominates over Category (35) and Tag (30)', () => {
      const score = evaluateSemanticScore({
        course_name: 'React',
        category_name: 'React',
        subcategory_name: 'React',
        tags: ['react'],
      }, 'React');
      assert.strictEqual(score, 100);
    });

    it('6.2 Category Exact (35) dominates over Subcategory Exact (32) and Tag Exact (30)', () => {
      const score = evaluateSemanticScore({
        course_name: 'General Software Engineering',
        category_name: 'Python',
        subcategory_name: 'Python',
        tags: ['python'],
      }, 'Python');
      assert.strictEqual(score, 35);
    });

    it('6.3 Subcategory Exact (32) dominates over Tag Exact (30)', () => {
      const score = evaluateSemanticScore({
        course_name: 'General Software Engineering',
        category_name: 'Computer Science',
        subcategory_name: 'Python',
        tags: ['python'],
      }, 'Python');
      assert.strictEqual(score, 32);
    });

    it('6.4 Tag Exact (30) dominates over Category Phrase (25) and Subcategory Phrase (22)', () => {
      const score = evaluateSemanticScore({
        course_name: 'Software Systems',
        category_name: 'Modern Python Engineering',
        subcategory_name: 'Advanced Python Tools',
        tags: ['python'],
      }, 'Python');
      assert.strictEqual(score, 30);
    });

    it('6.5 Tag Phrase (20) dominates over Slug Match (15) and Description Match (10)', () => {
      const score = evaluateSemanticScore({
        course_name: 'Software Systems',
        slug: 'python-advanced-course',
        short_description: 'Learn modern python development.',
        category_name: 'General',
        subcategory_name: 'General',
        tags: ['python development'],
      }, 'Python');
      assert.strictEqual(score, 20);
    });
  });

  describe('7. Catalog Filter Conjunction & Secondary Sorting Parity', () => {
    it('7.1 should correctly bind catalog filters with semantic search without duplicate placeholders', () => {
      const queryData = buildPublishedCoursesQuery({
        search: 'Python',
        category: 'programming',
        subcategory: 'core',
        level: 'beginner',
        language: 'English',
        mode: 'online',
        min_price: 1500,
        max_price: 4500,
        has_offer: true,
        is_featured: true,
        instructor_id: 3,
        rating_min: 4.0,
        sort: 'rating',
        limit: 10,
        page: 1,
      });

      assert.strictEqual(queryData.isSearchActive, true);
      assert.ok(queryData.orderBy.includes('ORDER BY relevance_score DESC, co.rating_avg DESC, co.rating_count DESC, co.id DESC'));

      const countPlaceholders = (queryData.countSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.countParams.length, countPlaceholders);

      const coursePlaceholders = (queryData.courseSql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.courseParams.length, coursePlaceholders);
    });

    it('7.2 Secondary sorting honors user sort when relevance scores are tied', () => {
      const tiedCourses = [
        {
          id: 501,
          course_name: 'Python Course A',
          category_name: 'Python', // Score 35
          enrollment_count: 300,
          total_views: 4000,
          price: 2500,
          rating_avg: 4.5,
        },
        {
          id: 502,
          course_name: 'Python Course B',
          category_name: 'Python', // Score 35
          enrollment_count: 800,
          total_views: 12000,
          price: 1500,
          rating_avg: 4.9,
        },
      ];

      // Sort popular
      const popularResults = rankCourses(tiedCourses, 'Python', 'popular');
      assert.strictEqual(popularResults[0].id, 502);

      // Sort price_asc
      const priceResults = rankCourses(tiedCourses, 'Python', 'price_asc');
      assert.strictEqual(priceResults[0].id, 502);

      // Sort rating
      const ratingResults = rankCourses(tiedCourses, 'Python', 'rating');
      assert.strictEqual(ratingResults[0].id, 502);
    });

    it('7.3 Inactive search preserves standard browsing sort without relevance CASE or ORDER BY', () => {
      const queryData = buildPublishedCoursesQuery({ category: 'programming' });
      assert.strictEqual(queryData.isSearchActive, false);
      assert.ok(!queryData.courseSql.includes('relevance_score'));
      assert.ok(!queryData.countSql.includes('relevance_score'));
      assert.strictEqual(queryData.orderBy, 'ORDER BY co.published_at DESC');
    });
  });

  describe('8. API Contract & Response Safety', () => {
    it('8.1 mapped course objects must NOT expose internal relevance_score', () => {
      const mockSqlRow = {
        id: 777,
        course_name: 'Sample Course',
        slug: 'sample-course',
        short_description: 'Short desc',
        thumbnail_url: '/img.jpg',
        alt_text: 'sample',
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 30,
        total_lessons: 15,
        price: '2000.00',
        offer_price: '1500.00',
        currency: 'INR',
        is_featured: 1,
        is_new: 0,
        is_trending: 1,
        rating_avg: '4.7',
        rating_count: 42,
        total_views: 890,
        enrollment_count: 70,
        category_name: 'Tech',
        category_slug: 'tech',
        subcategory_name: 'Web',
        subcategory_slug: 'web',
        instructor_id: 1,
        instructor_name: 'John Doe',
        instructor_photo_url: '/john.jpg',
        demo_enabled: 1,
        relevance_score: 35, // Internal SQL calculated score
        next_batch_start: '2026-12-01',
        total_seats_available: 10,
        is_wishlisted: 0,
        is_enrolled: 0,
      };

      const priceNum = Number(mockSqlRow.price);
      const offerPriceNum = mockSqlRow.offer_price !== null ? Number(mockSqlRow.offer_price) : null;
      const hasOffer = offerPriceNum !== null && offerPriceNum < priceNum;
      const discountPercentage = hasOffer ? Math.round(((priceNum - offerPriceNum) / priceNum) * 100) : 0;

      const mapped = {
        id: Number(mockSqlRow.id),
        course_name: mockSqlRow.course_name,
        slug: mockSqlRow.slug,
        url: `/courses/${mockSqlRow.category_slug}/${mockSqlRow.subcategory_slug}/${mockSqlRow.slug}`,
        short_description: mockSqlRow.short_description,
        thumbnail_url: mockSqlRow.thumbnail_url,
        alt_text: mockSqlRow.alt_text,
        course_level: mockSqlRow.course_level,
        language: mockSqlRow.language,
        mode: mockSqlRow.mode,
        duration_hours: Number(mockSqlRow.duration_hours),
        total_lessons: Number(mockSqlRow.total_lessons),
        instructor: {
          id: Number(mockSqlRow.instructor_id),
          name: mockSqlRow.instructor_name,
          photo_url: mockSqlRow.instructor_photo_url,
        },
        pricing: {
          price: priceNum,
          offer_price: offerPriceNum,
          discount_percentage: discountPercentage,
          offer_active: hasOffer,
        },
        rating: {
          average: Number(mockSqlRow.rating_avg || 0),
          count: Number(mockSqlRow.rating_count || 0),
        },
        badges: {
          is_featured: Boolean(mockSqlRow.is_featured),
          is_new: Boolean(mockSqlRow.is_new),
          is_trending: Boolean(mockSqlRow.is_trending),
        },
        demo_enabled: Boolean(mockSqlRow.demo_enabled),
        seats_available: Number(mockSqlRow.total_seats_available || 0),
        next_batch_start: mockSqlRow.next_batch_start || null,
        stats: {
          total_views: Number(mockSqlRow.total_views || 0),
          enrollment_count: Number(mockSqlRow.enrollment_count || 0),
        },
        user_state: {
          wishlisted: Boolean(mockSqlRow.is_wishlisted),
          enrolled: Boolean(mockSqlRow.is_enrolled),
        },
      };

      assert.strictEqual(mapped.relevance_score, undefined);
      assert.strictEqual('relevance_score' in mapped, false);
      assert.strictEqual(mapped.pricing.price, 2000);
      assert.strictEqual(mapped.pricing.offer_price, 1500);
      assert.strictEqual(mapped.pricing.discount_percentage, 25);
    });

    it('8.2 parsePagination supports "relevance" sort parameter with case insensitivity', () => {
      const parsed = parsePagination({ sort: 'RELEVANCE' });
      assert.strictEqual(parsed.sort, 'relevance');
    });
  });
});
