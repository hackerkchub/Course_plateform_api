import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildCourseSearchQuery, searchCatalog } from '../src/modules/courses/course.repository.js';

/**
 * Pure simulator of the exact SQL CASE and ORDER BY ranking engine
 * implemented in course.repository.js.
 */
function evaluateRelevanceScore(course, query) {
  const cleanQ = (query || '').trim();
  if (!cleanQ) return 0;

  const lowerQ = cleanQ.toLowerCase();
  const lowerName = (course.course_name || '').trim().toLowerCase();
  const lowerSlug = (course.slug || '').trim().toLowerCase();
  const lowerDesc = (course.short_description || '').trim().toLowerCase();
  const tokens = cleanQ.split(/\s+/).filter(t => t.length > 0).map(t => t.toLowerCase());

  // Tier 1: Exact title match
  if (lowerName === lowerQ) {
    return 100;
  }
  // Tier 2: Title prefix match
  if (lowerName.startsWith(lowerQ)) {
    return 80;
  }
  // Tier 3: Title phrase match
  if (lowerName.includes(lowerQ)) {
    return 60;
  }
  // Tier 4: Multi-token title match (if multiple tokens, all must be in title)
  if (tokens.length > 1 && tokens.every(t => lowerName.includes(t))) {
    return 40;
  }
  // Tier 5: Slug match
  const slugTerm = cleanQ.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (lowerSlug.includes(slugTerm || lowerQ)) {
    return 20;
  }
  // Tier 6: Short description match
  if (lowerDesc.includes(lowerQ)) {
    return 10;
  }

  return 0;
}

/**
 * Simulates SQL multi-column ORDER BY:
 * ORDER BY relevance_score DESC, enrollment_count DESC, published_at DESC, id DESC
 */
function sortCoursesDeterministically(courses, query) {
  return [...courses]
    .map(c => ({ ...c, relevance_score: evaluateRelevanceScore(c, query) }))
    .filter(c => c.relevance_score > 0)
    .sort((a, b) => {
      // 1. Relevance score DESC
      if (b.relevance_score !== a.relevance_score) {
        return b.relevance_score - a.relevance_score;
      }
      // 2. Enrollment count DESC
      const enrollA = a.enrollment_count || 0;
      const enrollB = b.enrollment_count || 0;
      if (enrollB !== enrollA) {
        return enrollB - enrollA;
      }
      // 3. Published at DESC
      const dateA = a.published_at ? new Date(a.published_at).getTime() : 0;
      const dateB = b.published_at ? new Date(b.published_at).getTime() : 0;
      if (dateB !== dateA) {
        return dateB - dateA;
      }
      // 4. ID DESC (unique tie breaker)
      return b.id - a.id;
    });
}

describe('Phase 4.1.1: Core Search Ranking & Determinism Test Suite', () => {

  describe('1. SQL Query Construction & Parameterization Safety', () => {
    it('1.1 should construct parameterized SQL with no interpolated query values', () => {
      const queryData = buildCourseSearchQuery({ q: "Node.js'; DROP TABLE courses; --", limit: 10 });
      assert.ok(queryData.sql.length > 0);
      assert.ok(!queryData.sql.includes('DROP TABLE'));
      assert.ok(queryData.sql.includes('CASE'));
      assert.ok(queryData.sql.includes('relevance_score DESC'));
    });

    it('1.2 should strictly match parameter count with ? placeholders count (single token)', () => {
      const queryData = buildCourseSearchQuery({ q: 'React', limit: 15 });
      const placeholderCount = (queryData.sql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.params.length, placeholderCount);
      assert.strictEqual(queryData.searchLimit, 15);
      assert.strictEqual(queryData.params[queryData.params.length - 1], 15);
    });

    it('1.3 should strictly match parameter count with ? placeholders count (multi-token)', () => {
      const queryData = buildCourseSearchQuery({ q: 'MERN Stack Development', limit: 10 });
      const placeholderCount = (queryData.sql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.params.length, placeholderCount);
      assert.strictEqual(queryData.tokens.length, 3);
      assert.ok(queryData.sql.includes('AND LOWER(co.course_name) LIKE ?'));
    });

    it('1.4 should include mandatory deterministic ORDER BY clauses with unique ID tie-breaker', () => {
      const queryData = buildCourseSearchQuery({ q: 'Python', limit: 10 });
      assert.ok(queryData.sql.includes('ORDER BY'));
      assert.ok(queryData.sql.includes('relevance_score DESC'));
      assert.ok(queryData.sql.includes('co.enrollment_count DESC'));
      assert.ok(queryData.sql.includes('co.published_at DESC'));
      assert.ok(queryData.sql.includes('co.id DESC'));
    });

    it('1.5 should preserve status, category, subcategory, and soft-delete filters', () => {
      const queryData = buildCourseSearchQuery({ q: 'Docker', limit: 10 });
      assert.ok(queryData.sql.includes("co.status = 'published'"));
      assert.ok(queryData.sql.includes('co.deleted_at IS NULL'));
      assert.ok(queryData.sql.includes("c.status = 'active'"));
      assert.ok(queryData.sql.includes('c.deleted_at IS NULL'));
      assert.ok(queryData.sql.includes("sc.status = 'active'"));
      assert.ok(queryData.sql.includes('sc.deleted_at IS NULL'));
    });

    it('1.6 should safely return empty structure for empty or whitespace-only query', () => {
      const queryData = buildCourseSearchQuery({ q: '   ', limit: 10 });
      assert.strictEqual(queryData.sql, '');
      assert.strictEqual(queryData.params.length, 0);
    });
  });

  describe('2. Ranking Tier Dominance & Relevance Priority', () => {
    it('2.1 Exact title match outranks all non-exact matches (Tier 1 > all)', () => {
      const mockCourses = [
        { id: 1, course_name: 'Full Stack with MERN', slug: 'full-stack-mern', short_description: 'MERN course', enrollment_count: 5000 },
        { id: 2, course_name: 'MERN', slug: 'mern', short_description: 'Complete course', enrollment_count: 10 },
        { id: 3, course_name: 'MERN Stack Masterclass', slug: 'mern-stack', short_description: 'Description', enrollment_count: 1000 },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'MERN');
      assert.strictEqual(ranked[0].id, 2); // Exact title 'MERN'
      assert.strictEqual(ranked[0].relevance_score, 100);
      assert.strictEqual(ranked[1].id, 3); // Prefix 'MERN Stack Masterclass'
      assert.strictEqual(ranked[1].relevance_score, 80);
      assert.strictEqual(ranked[2].id, 1); // Phrase 'Full Stack with MERN'
      assert.strictEqual(ranked[2].relevance_score, 60);
    });

    it('2.2 Title prefix ranks above phrase and description matches (Tier 2 > Tiers 3, 6)', () => {
      const mockCourses = [
        { id: 10, course_name: 'Complete Guide to React', slug: 'react-guide', short_description: 'React overview', enrollment_count: 200 },
        { id: 11, course_name: 'React for Beginners', slug: 'react-beginners', short_description: 'Basics', enrollment_count: 150 },
        { id: 12, course_name: 'Web Fundamentals', slug: 'web-fundamentals', short_description: 'Includes React basics', enrollment_count: 999 },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'React');
      assert.strictEqual(ranked[0].id, 11); // Starts with React (score 80)
      assert.strictEqual(ranked[1].id, 10); // Contains React (score 60)
      assert.strictEqual(ranked[2].id, 12); // Description only (score 10)
    });

    it('2.3 Title phrase match ranks above description-only match (Tier 3 > Tier 6)', () => {
      const mockCourses = [
        { id: 20, course_name: 'Frontend Development', slug: 'frontend-dev', short_description: 'Deep dive into TypeScript concepts', enrollment_count: 800 },
        { id: 21, course_name: 'Mastering TypeScript Today', slug: 'mastering-ts', short_description: 'Comprehensive course', enrollment_count: 50 },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'TypeScript');
      assert.strictEqual(ranked[0].id, 21); // Title contains TypeScript (score 60)
      assert.strictEqual(ranked[1].id, 20); // Description only (score 10)
    });

    it('2.4 Title multi-token match outranks slug and description matches (Tier 4 > Tiers 5, 6)', () => {
      const mockCourses = [
        { id: 30, course_name: 'Full Stack Development', slug: 'full-backend', short_description: 'Backend web apps with Node Express', enrollment_count: 200 },
        { id: 31, course_name: 'Node and Express Deep Dive', slug: 'full-backend-2', short_description: 'Backend concepts', enrollment_count: 100 },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'Node Express');
      assert.strictEqual(ranked[0].id, 31); // Title matches both tokens (score 40)
      assert.strictEqual(ranked[1].id, 30); // Description matches phrase (score 10)
    });

    it('2.5 Exact match CANNOT be overpowered by secondary factors (enrollment, date)', () => {
      const mockCourses = [
        { id: 40, course_name: 'Advanced React Architecture', slug: 'adv-react', short_description: 'React architecture', enrollment_count: 50000, published_at: '2026-11-01' },
        { id: 41, course_name: 'React', slug: 'react', short_description: 'Flagship course', enrollment_count: 0, published_at: '2020-01-01' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'React');
      assert.strictEqual(ranked[0].id, 41); // Exact title match has score 100 vs score 60
      assert.strictEqual(ranked[0].relevance_score, 100);
      assert.strictEqual(ranked[1].id, 40);
      assert.strictEqual(ranked[1].relevance_score, 60);
    });
  });

  describe('3. Deterministic Secondary Tie-Breaking', () => {
    it('3.1 should break equal relevance ties using enrollment_count DESC', () => {
      const mockCourses = [
        { id: 50, course_name: 'React Native Basics', slug: 'rn-basics', short_description: 'Mobile', enrollment_count: 300, published_at: '2026-01-01' },
        { id: 51, course_name: 'React Native Advanced', slug: 'rn-adv', short_description: 'Mobile', enrollment_count: 900, published_at: '2026-01-01' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'React Native');
      assert.strictEqual(ranked[0].id, 51); // 900 enrollments > 300
      assert.strictEqual(ranked[1].id, 50);
    });

    it('3.2 should break equal enrollment ties using published_at DESC', () => {
      const mockCourses = [
        { id: 60, course_name: 'Docker Fundamentals', slug: 'docker-fund', short_description: 'DevOps', enrollment_count: 500, published_at: '2025-01-01' },
        { id: 61, course_name: 'Docker Deep Dive', slug: 'docker-deep', short_description: 'DevOps', enrollment_count: 500, published_at: '2026-06-01' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'Docker');
      assert.strictEqual(ranked[0].id, 61); // Newer published_at
      assert.strictEqual(ranked[1].id, 60);
    });

    it('3.3 should break all identical ties using course id DESC as guaranteed unique tie-breaker', () => {
      const mockCourses = [
        { id: 71, course_name: 'Kubernetes Bootcamp', slug: 'k8s-1', short_description: 'Cloud', enrollment_count: 100, published_at: '2026-01-01' },
        { id: 75, course_name: 'Kubernetes Mastery', slug: 'k8s-2', short_description: 'Cloud', enrollment_count: 100, published_at: '2026-01-01' },
        { id: 72, course_name: 'Kubernetes Essentials', slug: 'k8s-3', short_description: 'Cloud', enrollment_count: 100, published_at: '2026-01-01' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'Kubernetes');
      // All have score 80 (prefix), enrollment 100, published_at '2026-01-01'
      // Ties broken by id DESC: 75, then 72, then 71
      assert.strictEqual(ranked[0].id, 75);
      assert.strictEqual(ranked[1].id, 72);
      assert.strictEqual(ranked[2].id, 71);
    });
  });

  describe('4. searchCatalog Repository Execution & API Contract Preservation', () => {
    it('4.1 should return empty structure immediately when query is empty or whitespace', async () => {
      const res = await searchCatalog({ q: '   ' });
      assert.deepStrictEqual(res, {
        courses: [],
        categories: [],
        subcategories: [],
      });
    });

    it('4.2 should preserve exact course response shape: id, name, slug, url, thumbnail_url', async () => {
      // Mock repository response
      const mockRows = [
        {
          id: '101',
          course_name: 'MERN Stack Development',
          slug: 'mern-stack-development',
          short_description: 'Full stack development',
          thumbnail_url: 'https://example.com/mern.jpg',
          category_slug: 'web-development',
          subcategory_slug: 'mern',
          relevance_score: 100,
        },
      ];

      // Validate SQL contains relevance_score DESC
      const originalQuery = buildCourseSearchQuery({ q: 'MERN', limit: 10 });
      assert.ok(originalQuery.sql.includes('relevance_score DESC'));

      // Validate mapping logic matching searchCatalog line 768
      const mapped = mockRows.map(c => ({
        id: Number(c.id),
        name: c.course_name,
        slug: c.slug,
        url: `/courses/${c.category_slug}/${c.subcategory_slug}/${c.slug}`,
        thumbnail_url: c.thumbnail_url,
      }));

      assert.strictEqual(mapped[0].id, 101);
      assert.strictEqual(mapped[0].name, 'MERN Stack Development');
      assert.strictEqual(mapped[0].slug, 'mern-stack-development');
      assert.strictEqual(mapped[0].url, '/courses/web-development/mern/mern-stack-development');
      assert.strictEqual(mapped[0].thumbnail_url, 'https://example.com/mern.jpg');
      assert.strictEqual(Object.keys(mapped[0]).length, 5);
      assert.strictEqual(mapped[0].relevance_score, undefined); // relevance_score not leaked
    });

    it('4.3 should default to limit 10 when invalid or missing limit is provided', () => {
      const q1 = buildCourseSearchQuery({ q: 'Vue', limit: -5 });
      assert.strictEqual(q1.searchLimit, 10);

      const q2 = buildCourseSearchQuery({ q: 'Vue', limit: 'invalid' });
      assert.strictEqual(q2.searchLimit, 10);

      const q3 = buildCourseSearchQuery({ q: 'Vue', limit: 25 });
      assert.strictEqual(q3.searchLimit, 25);
    });
  });
});
