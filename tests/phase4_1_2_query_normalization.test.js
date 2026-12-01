import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  CANONICAL_ALIASES,
  TECH_SYNONYMS,
  WORD_BOUNDARY_TERMS,
  normalizeSearchQuery,
} from '../src/utils/searchNormalizer.js';
import {
  buildCourseSearchQuery,
  searchCatalog,
} from '../src/modules/courses/course.repository.js';
import { searchQuerySchema } from '../src/modules/courses/course.validation.js';

/**
 * Pure simulator of the exact SQL CASE evaluation engine matching
 * course.repository.js with Phase 4.1.2 normalization and word-boundary rules.
 */
function evaluateRelevanceScore(course, rawQuery) {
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
  // Single-character queries never match descriptions
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      const matchesDesc = descTerms.some(term =>
        lowerDesc.includes(` ${term} `) ||
        lowerDesc.startsWith(`${term} `) ||
        lowerDesc.endsWith(` ${term}`)
      );
      if (matchesDesc) {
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
 * Sort helper simulating SQL deterministic ORDER BY
 */
function sortCoursesDeterministically(courses, query) {
  return [...courses]
    .map(c => ({ ...c, relevance_score: evaluateRelevanceScore(c, query) }))
    .filter(c => c.relevance_score > 0)
    .sort((a, b) => {
      if (b.relevance_score !== a.relevance_score) {
        return b.relevance_score - a.relevance_score;
      }
      const enrollA = a.enrollment_count || 0;
      const enrollB = b.enrollment_count || 0;
      if (enrollB !== enrollA) {
        return enrollB - enrollA;
      }
      const dateA = a.published_at ? new Date(a.published_at).getTime() : 0;
      const dateB = b.published_at ? new Date(b.published_at).getTime() : 0;
      if (dateB !== dateA) {
        return dateB - dateA;
      }
      return b.id - a.id;
    });
}

describe('Phase 4.1.2: Query Normalization & Token Matching Test Suite', () => {

  describe('1. Query Normalization Unit Tests', () => {
    it('1.1 should strip leading and trailing whitespace', () => {
      const res = normalizeSearchQuery('   React Native   ');
      assert.strictEqual(res.normalizedQuery, 'react native');
      assert.strictEqual(res.canonicalQuery, 'react native');
      assert.deepStrictEqual(res.tokens, ['react', 'native']);
    });

    it('1.2 should collapse multiple consecutive whitespace characters to a single space', () => {
      const res = normalizeSearchQuery('React     Full     Stack');
      assert.strictEqual(res.normalizedQuery, 'react full stack');
      assert.deepStrictEqual(res.tokens, ['react', 'full', 'stack']);
    });

    it('1.3 should perform case-insensitive normalization to lowercase', () => {
      const res = normalizeSearchQuery('PyThOn PrOgRaMmInG');
      assert.strictEqual(res.normalizedQuery, 'python programming');
      assert.deepStrictEqual(res.tokens, ['python', 'programming']);
    });

    it('1.4 should deduplicate identical tokens while preserving sequence', () => {
      const res = normalizeSearchQuery('React React React Native React');
      assert.strictEqual(res.normalizedQuery, 'react react react native react');
      assert.deepStrictEqual(res.tokens, ['react', 'native']);
    });

    it('1.5 should handle empty, null, and non-string inputs safely without throwing', () => {
      assert.strictEqual(normalizeSearchQuery('').normalizedQuery, '');
      assert.strictEqual(normalizeSearchQuery('   ').normalizedQuery, '');
      assert.strictEqual(normalizeSearchQuery(null).normalizedQuery, '');
      assert.strictEqual(normalizeSearchQuery(undefined).normalizedQuery, '');
      assert.strictEqual(normalizeSearchQuery(12345).normalizedQuery, '');
    });

    it('1.6 should preserve semantic technical symbols: +, #, .', () => {
      const cplus = normalizeSearchQuery('C++');
      assert.strictEqual(cplus.normalizedQuery, 'c++');
      assert.deepStrictEqual(cplus.tokens, ['c++']);

      const csharp = normalizeSearchQuery('C#');
      assert.strictEqual(csharp.normalizedQuery, 'c#');
      assert.deepStrictEqual(csharp.tokens, ['c#']);

      const nodejs = normalizeSearchQuery('Node.js');
      assert.strictEqual(nodejs.normalizedQuery, 'node.js');
      assert.ok(nodejs.tokens.includes('node.js'));
    });
  });

  describe('2. Explicit Canonical Alias Mapping Tests', () => {
    it('2.1 should resolve NodeJS and Node JS to canonical Node.js', () => {
      const q1 = normalizeSearchQuery('NodeJS');
      assert.strictEqual(q1.canonicalQuery, 'node.js');
      assert.strictEqual(q1.aliasApplied, true);

      const q2 = normalizeSearchQuery('Node JS');
      assert.strictEqual(q2.canonicalQuery, 'node.js');
      assert.strictEqual(q2.aliasApplied, true);
    });

    it('2.2 should resolve Fullstack to Full Stack', () => {
      const res = normalizeSearchQuery('Fullstack');
      assert.strictEqual(res.canonicalQuery, 'full stack');
      assert.strictEqual(res.aliasApplied, true);
    });

    it('2.3 should resolve Frontend / Backend aliases', () => {
      const fe = normalizeSearchQuery('Frontend');
      assert.strictEqual(fe.canonicalQuery, 'front end');
      assert.strictEqual(fe.aliasApplied, true);

      const be = normalizeSearchQuery('Backend');
      assert.strictEqual(be.canonicalQuery, 'back end');
      assert.strictEqual(be.aliasApplied, true);
    });

    it('2.4 should resolve Golang to Go and K8s to Kubernetes', () => {
      const go = normalizeSearchQuery('Golang');
      assert.strictEqual(go.canonicalQuery, 'go');
      assert.strictEqual(go.aliasApplied, true);

      const k8s = normalizeSearchQuery('K8s');
      assert.strictEqual(k8s.canonicalQuery, 'kubernetes');
      assert.strictEqual(k8s.aliasApplied, true);
    });

    it('2.5 should resolve JS, TS, Py, ReactJS, NextJS, VueJS aliases', () => {
      assert.strictEqual(normalizeSearchQuery('JS').canonicalQuery, 'javascript');
      assert.strictEqual(normalizeSearchQuery('TS').canonicalQuery, 'typescript');
      assert.strictEqual(normalizeSearchQuery('Py').canonicalQuery, 'python');
      assert.strictEqual(normalizeSearchQuery('ReactJS').canonicalQuery, 'react');
      assert.strictEqual(normalizeSearchQuery('NextJS').canonicalQuery, 'next.js');
      assert.strictEqual(normalizeSearchQuery('VueJS').canonicalQuery, 'vue');
    });
  });

  describe('3. Technology Isolation & Boundary Protection Tests', () => {
    it('3.1 Java must NOT match JavaScript as a title prefix or phrase match', () => {
      const mockCourses = [
        { id: 1, course_name: 'JavaScript Basics', short_description: 'JS basics' },
        { id: 2, course_name: 'Advanced Java Programming', short_description: 'Core Java and Spring' },
        { id: 3, course_name: 'Java: The Complete Reference', short_description: 'Complete Java' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'Java');
      // Java courses must rank first; JavaScript Basics must not receive a Java title prefix match
      assert.ok(ranked.length >= 2);
      assert.strictEqual(ranked[0].id, 3); // starts with "Java:"
      assert.strictEqual(ranked[0].relevance_score, 80);
      assert.strictEqual(ranked[1].id, 2); // contains " Java "
      assert.strictEqual(ranked[1].relevance_score, 60);

      // Verify JavaScript course is NOT ranked as a Java title prefix
      const jsCourseRank = ranked.find(c => c.id === 1);
      assert.strictEqual(jsCourseRank, undefined); // Does not match Java word boundary!
    });

    it('3.2 JavaScript search must correctly match JavaScript courses', () => {
      const mockCourses = [
        { id: 1, course_name: 'JavaScript Basics', short_description: 'Web development' },
        { id: 2, course_name: 'Advanced Java Programming', short_description: 'Core Java' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'JavaScript');
      assert.strictEqual(ranked.length, 1);
      assert.strictEqual(ranked[0].id, 1);
      assert.strictEqual(ranked[0].relevance_score, 80); // Title prefix
    });

    it('3.3 AI query must NOT match unrelated words containing substring "ai" (Tailwind, Blockchain, Domain)', () => {
      const mockCourses = [
        { id: 10, course_name: 'Tailwind CSS Masterclass', short_description: 'Utility first CSS' },
        { id: 11, course_name: 'Blockchain Architecture', short_description: 'Distributed ledger' },
        { id: 12, course_name: 'Domain-Driven Design', short_description: 'Enterprise architecture' },
        { id: 13, course_name: 'AI & Machine Learning Essentials', short_description: 'Learn AI models' },
        { id: 14, course_name: 'Introduction to AI', short_description: 'Generative AI' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'AI');
      assert.strictEqual(ranked.length, 2);
      assert.strictEqual(ranked[0].id, 13); // Starts with "AI " -> Score 80
      assert.strictEqual(ranked[1].id, 14); // Ends with " AI" -> Score 60

      // Tailwind, Blockchain, and Domain must not be present
      assert.ok(!ranked.some(c => c.id === 10));
      assert.ok(!ranked.some(c => c.id === 11));
      assert.ok(!ranked.some(c => c.id === 12));
    });

    it('3.4 Go query must NOT match unrelated words containing substring "go" (Algorithms, MongoDB, Django)', () => {
      const mockCourses = [
        { id: 20, course_name: 'Algorithms in Python', short_description: 'Data structures' },
        { id: 21, course_name: 'MongoDB for Beginners', short_description: 'NoSQL databases' },
        { id: 22, course_name: 'Django Web Development', short_description: 'Python web framework' },
        { id: 23, course_name: 'Go Programming Fundamentals', short_description: 'Learn Go' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'Go');
      assert.strictEqual(ranked.length, 1);
      assert.strictEqual(ranked[0].id, 23); // Starts with "Go " -> Score 80
      assert.ok(!ranked.some(c => c.id === 20));
      assert.ok(!ranked.some(c => c.id === 21));
      assert.ok(!ranked.some(c => c.id === 22));
    });

    it('3.5 C, C++, and C# must remain distinct and not collapse into one term', () => {
      const mockCourses = [
        { id: 30, course_name: 'C Programming Masterclass', short_description: 'Low level C' },
        { id: 31, course_name: 'C++ Systems Programming', short_description: 'Modern C++' },
        { id: 32, course_name: 'C# and .NET Enterprise Development', short_description: 'C# apps' },
      ];

      const cRanked = sortCoursesDeterministically(mockCourses, 'C');
      assert.strictEqual(cRanked.length, 1);
      assert.strictEqual(cRanked[0].id, 30);

      const cppRanked = sortCoursesDeterministically(mockCourses, 'C++');
      assert.strictEqual(cppRanked.length, 1);
      assert.strictEqual(cppRanked[0].id, 31);

      const csharpRanked = sortCoursesDeterministically(mockCourses, 'C#');
      assert.strictEqual(csharpRanked.length, 1);
      assert.strictEqual(csharpRanked[0].id, 32);
    });

    it('3.6 Node.js / NodeJS / Node JS equivalence works smoothly', () => {
      const mockCourses = [
        { id: 40, course_name: 'Node.js Backend Mastery', short_description: 'Express and Node' },
      ];

      const r1 = sortCoursesDeterministically(mockCourses, 'Node.js');
      assert.strictEqual(r1.length, 1);
      assert.strictEqual(r1[0].id, 40);

      const r2 = sortCoursesDeterministically(mockCourses, 'NodeJS');
      assert.strictEqual(r2.length, 1);
      assert.strictEqual(r2[0].id, 40);

      const r3 = sortCoursesDeterministically(mockCourses, 'Node JS');
      assert.strictEqual(r3.length, 1);
      assert.strictEqual(r3[0].id, 40);
    });

    it('3.7 Full Stack / Fullstack equivalence works smoothly', () => {
      const mockCourses = [
        { id: 50, course_name: 'Full Stack Web Development', short_description: 'Frontend and backend' },
      ];

      const r1 = sortCoursesDeterministically(mockCourses, 'Full Stack');
      assert.strictEqual(r1.length, 1);
      assert.strictEqual(r1[0].id, 50);

      const r2 = sortCoursesDeterministically(mockCourses, 'Fullstack');
      assert.strictEqual(r2.length, 1);
      assert.strictEqual(r2[0].id, 50);
    });
  });

  describe('4. Ranking Dominance & Alias Hierarchy', () => {
    it('4.1 Genuine exact title (Score 100) outranks alias exact match (Score 90)', () => {
      const mockCourses = [
        { id: 60, course_name: 'Node.js', short_description: 'Canonical title' },
        { id: 61, course_name: 'NodeJS', short_description: 'Raw query title' },
      ];

      // When searching "NodeJS", course titled "NodeJS" has exact match (100)
      // and course titled "Node.js" has alias exact match (90)
      const ranked = sortCoursesDeterministically(mockCourses, 'NodeJS');
      assert.strictEqual(ranked[0].id, 61);
      assert.strictEqual(ranked[0].relevance_score, 100);
      assert.strictEqual(ranked[1].id, 60);
      assert.strictEqual(ranked[1].relevance_score, 90);
    });

    it('4.2 Alias match (Score 90/80) outranks weak description matches (Score 10)', () => {
      const mockCourses = [
        { id: 70, course_name: 'General Web Development', short_description: 'Includes a brief chapter on fullstack concepts' },
        { id: 71, course_name: 'Full Stack Masterclass', short_description: 'Comprehensive course' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'fullstack');
      assert.strictEqual(ranked[0].id, 71); // Starts with "Full Stack " via alias -> Score 80
      assert.strictEqual(ranked[1].id, 70); // Description match -> Score 10
    });

    it('4.3 Reversed token order matches Tier 4 multi-token and outranks description-only match', () => {
      const mockCourses = [
        { id: 80, course_name: 'React Web Developer Bootcamp', short_description: 'Web development' },
        { id: 81, course_name: 'Frontend Overview', short_description: 'Course for any developer react enthusiast' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'developer react');
      assert.strictEqual(ranked[0].id, 80); // Title contains both tokens (score 40)
      assert.strictEqual(ranked[1].id, 81); // Description match (score 10)
    });

    it('4.4 Preserves enrollment_count and published_at deterministic tie-breaking', () => {
      const mockCourses = [
        { id: 90, course_name: 'React Native Basics', enrollment_count: 200, published_at: '2026-01-01' },
        { id: 91, course_name: 'React Native Advanced', enrollment_count: 800, published_at: '2026-01-01' },
      ];

      const ranked = sortCoursesDeterministically(mockCourses, 'React Native');
      assert.strictEqual(ranked[0].id, 91); // Higher enrollments breaks tie
      assert.strictEqual(ranked[1].id, 90);
    });
  });

  describe('5. SQL Generation & API Validation Safety', () => {
    it('5.1 searchQuerySchema should accept 1-character queries (C, R) and reject empty strings', () => {
      const validC = searchQuerySchema.safeParse({ q: 'C' });
      assert.strictEqual(validC.success, true);
      assert.strictEqual(validC.data.q, 'C');

      const validR = searchQuerySchema.safeParse({ q: 'R' });
      assert.strictEqual(validR.success, true);
      assert.strictEqual(validR.data.q, 'R');

      const invalidEmpty = searchQuerySchema.safeParse({ q: '   ' });
      assert.strictEqual(invalidEmpty.success, false);
    });

    it('5.2 buildCourseSearchQuery should construct safe SQL for 1-character query C without wildcard scan', () => {
      const queryData = buildCourseSearchQuery({ q: 'C', limit: 10 });
      assert.ok(queryData.sql.length > 0);
      assert.strictEqual(queryData.normalized.isSingleChar, true);

      // Verify NO unrestricted LIKE '%c%' is in WHERE or CASE
      assert.ok(!queryData.params.includes('%c%'));

      // Verify parameter count matches placeholder count
      const placeholders = (queryData.sql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.params.length, placeholders);
    });

    it('5.3 buildCourseSearchQuery should maintain exact placeholder and parameter parity for multi-token alias queries', () => {
      const queryData = buildCourseSearchQuery({ q: 'Node JS Backend', limit: 10 });
      const placeholders = (queryData.sql.match(/\?/g) || []).length;
      assert.strictEqual(queryData.params.length, placeholders);
      assert.strictEqual(queryData.params[queryData.params.length - 1], 10);
    });
  });
});
