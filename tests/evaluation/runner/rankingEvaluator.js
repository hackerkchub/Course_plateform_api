/**
 * Isolated Search Ranking Evaluator
 * Phase 4.4: Search Quality Evaluation & Ranking Optimization
 * 
 * Provides an isolated, pure in-memory execution of the exact multi-tier SQL CASE
 * scoring engine and deterministic tie-breaking logic defined in course.repository.js.
 * Enables reproducible search evaluation without requiring live database connections.
 */

import { normalizeSearchQuery } from '../../../src/utils/searchNormalizer.js';

/**
 * Checks whether a candidate string matches word-boundary requirements for a term.
 */
function matchesWordBoundary(text, term) {
  if (!text || !term) return false;
  const lowerText = text.trim().toLowerCase();
  const lowerTerm = term.trim().toLowerCase();

  if (lowerText === lowerTerm) return true;
  if (lowerText.startsWith(`${lowerTerm} `) || lowerText.startsWith(`${lowerTerm}:`) || lowerText.startsWith(`${lowerTerm}-`)) return true;
  if (lowerText.endsWith(` ${lowerTerm}`)) return true;
  if (lowerText.includes(` ${lowerTerm} `)) return true;
  return false;
}

/**
 * Checks whether a course record satisfies the SQL WHERE candidate filter.
 * Strictly mirrors the candidate filter from course.repository.js.
 */
export function isCourseCandidate(course, norm) {
  if (!norm || !norm.normalizedQuery) return false;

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

  // 1. Single character queries (e.g. "C")
  if (isSingleChar) {
    const isNameMatch = lowerName === normalizedQuery ||
      lowerName.startsWith(`${normalizedQuery} `) ||
      lowerName.startsWith(`${normalizedQuery}:`) ||
      lowerName.startsWith(`${normalizedQuery}-`) ||
      lowerName.includes(` ${normalizedQuery} `) ||
      lowerName.endsWith(` ${normalizedQuery}`);

    const st = slugTerm || normalizedQuery;
    const isSlugMatch = lowerSlug === st ||
      lowerSlug.startsWith(`${st}-`) ||
      lowerSlug.includes(`-${st}-`) ||
      lowerSlug.endsWith(`-${st}`);

    const isCatMatch = lowerCatName === normalizedQuery || lowerCatSlug === st;
    const isSubMatch = lowerSubName === normalizedQuery || lowerSubSlug === st;
    const isTagMatch = tags.some(t => t === normalizedQuery);

    return isNameMatch || isSlugMatch || isCatMatch || isSubMatch || isTagMatch;
  }

  // 2. Word boundary queries (e.g. "Java", "Go", "AI", "JS", "TS")
  if (requiresWordBoundary) {
    const boundaryTerms = [normalizedQuery, ...aliasExactTargets];

    const isNameMatch = boundaryTerms.some(term => matchesWordBoundary(lowerName, term));
    const isDescMatch = boundaryTerms.some(term =>
      lowerDesc.includes(` ${term} `) || lowerDesc.startsWith(`${term} `) || lowerDesc.endsWith(` ${term}`)
    );
    const isCatMatch = boundaryTerms.some(term => matchesWordBoundary(lowerCatName, term));
    const isSubMatch = boundaryTerms.some(term => matchesWordBoundary(lowerSubName, term));

    const st = slugTerm || normalizedQuery;
    const isSlugMatch = lowerSlug === st ||
      lowerSlug.startsWith(`${st}-`) ||
      lowerSlug.includes(`-${st}-`) ||
      lowerSlug.endsWith(`-${st}`) ||
      lowerCatSlug === st ||
      lowerSubSlug === st;

    const isTagMatch = boundaryTerms.some(term => tags.some(t => matchesWordBoundary(t, term)));

    return isNameMatch || isDescMatch || isCatMatch || isSubMatch || isSlugMatch || isTagMatch;
  }

  // 3. Multi-token queries (AND condition across tokens)
  if (tokens.length > 1) {
    // All tokens must be represented across course searchable text
    const allTokensPresent = tokens.every(token => {
      return lowerName.includes(token) ||
        lowerDesc.includes(token) ||
        lowerSlug.includes(token) ||
        lowerCatName.includes(token) ||
        lowerSubName.includes(token) ||
        tags.some(t => t.includes(token));
    });
    if (allTokensPresent) return true;
  }

  // 4. Standard query phrase/token matching
  const searchTerms = [normalizedQuery, ...aliasExactTargets];
  for (const term of searchTerms) {
    if (lowerName.includes(term)) return true;
    if (lowerDesc.includes(term)) return true;
    if (lowerCatName.includes(term)) return true;
    if (lowerSubName.includes(term)) return true;
    if (tags.some(t => t.includes(term))) return true;
  }

  const st = slugTerm || normalizedQuery;
  if (lowerSlug.includes(st) || lowerCatSlug.includes(st) || lowerSubSlug.includes(st)) {
    return true;
  }

  return false;
}

/**
 * Calculates the exact multi-tier relevance score for a course record.
 * Mirrors the SQL CASE expression in buildSearchRankingExpressions (course.repository.js).
 * 
 * @param {object} course - Course record
 * @param {object|string} queryInput - Raw query string or normalized query object
 * @returns {number} Score from 0 to 100
 */
export function calculateRelevanceScore(course, queryInput) {
  const norm = typeof queryInput === 'string' ? normalizeSearchQuery(queryInput) : queryInput;
  if (!norm || !norm.normalizedQuery) return 0;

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
    const matchesPrefix = prefixTerms.some(term =>
      lowerName.startsWith(`${term} `) || lowerName.startsWith(`${term}:`) || lowerName.startsWith(`${term}-`)
    );
    if (matchesPrefix) return 80;
  } else {
    const prefixTerms = [normalizedQuery, ...aliasExactTargets];
    if (prefixTerms.some(term => lowerName.startsWith(term))) {
      return 80;
    }
  }

  // Tier 3: Title Phrase / Word match (Score 60)
  if (requiresWordBoundary) {
    const wordTerms = [normalizedQuery, ...aliasExactTargets];
    const matchesWord = wordTerms.some(term =>
      lowerName.includes(` ${term} `) || lowerName.endsWith(` ${term}`)
    );
    if (matchesWord) return 60;
  } else {
    const phraseTerms = [normalizedQuery, ...aliasExactTargets];
    if (phraseTerms.some(term => lowerName.includes(term))) {
      return 60;
    }
  }

  // Tier 4: Title Multi-token match (Score 40)
  if (tokens.length > 1 && tokens.every(token => lowerName.includes(token))) {
    return 40;
  }

  // Tier 5: Category Exact Match (Score 35)
  const catExactTerms = [normalizedQuery, ...aliasExactTargets];
  if (catExactTerms.some(term => lowerCatName === term || lowerCatSlug === term)) {
    return 35;
  }
  if (slugTerm && lowerCatSlug === slugTerm) {
    return 35;
  }

  // Tier 6: Subcategory Exact Match (Score 32)
  const subExactTerms = [normalizedQuery, ...aliasExactTargets];
  if (subExactTerms.some(term => lowerSubName === term || lowerSubSlug === term)) {
    return 32;
  }
  if (slugTerm && lowerSubSlug === slugTerm) {
    return 32;
  }

  // Tier 7: Tag/Skill Exact Match (Score 30)
  const tagExactTerms = [normalizedQuery, ...aliasExactTargets];
  if (tagExactTerms.some(term => tags.includes(term))) {
    return 30;
  }

  // Tier 8: Category Phrase Match (Score 25)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      if (catExactTerms.some(term =>
        lowerCatName.startsWith(`${term} `) || lowerCatName.includes(` ${term} `) || lowerCatName.endsWith(` ${term}`)
      )) {
        return 25;
      }
    } else {
      if (catExactTerms.some(term => lowerCatName.includes(term))) {
        return 25;
      }
    }
  }

  // Tier 9: Subcategory Phrase Match (Score 22)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      if (subExactTerms.some(term =>
        lowerSubName.startsWith(`${term} `) || lowerSubName.includes(` ${term} `) || lowerSubName.endsWith(` ${term}`)
      )) {
        return 22;
      }
    } else {
      if (subExactTerms.some(term => lowerSubName.includes(term))) {
        return 22;
      }
    }
  }

  // Tier 10: Tag/Skill Phrase Match (Score 20)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      if (tagExactTerms.some(term =>
        tags.some(t => t.startsWith(`${term} `) || t.includes(` ${term} `) || t.endsWith(` ${term}`))
      )) {
        return 20;
      }
    } else {
      if (tagExactTerms.some(term => tags.some(t => t.includes(term)))) {
        return 20;
      }
    }
  }

  // Tier 11: Slug Match (Score 15)
  if (requiresWordBoundary) {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    const isSlugMatch = slugTerms.some(st =>
      lowerSlug === st || lowerSlug.startsWith(`${st}-`) || lowerSlug.includes(`-${st}-`) || lowerSlug.endsWith(`-${st}`)
    );
    if (isSlugMatch) return 15;
  } else {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    if (slugTerms.some(st => lowerSlug.includes(st))) {
      return 15;
    }
  }

  // Tier 12: Short Description Match (Score 10)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      if (descTerms.some(term =>
        lowerDesc.includes(` ${term} `) || lowerDesc.startsWith(`${term} `) || lowerDesc.endsWith(` ${term}`)
      )) {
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
 * Executes isolated course ranking over an array of course records.
 * Filters candidates and applies the deterministic multi-column ORDER BY:
 * 1. relevance_score DESC
 * 2. enrollment_count DESC
 * 3. published_at DESC
 * 4. id DESC
 * 
 * @param {Array<object>} courses - Array of course records
 * @param {string} rawQuery - Search query
 * @param {number} [limit=10] - Result limit
 * @returns {Array<object>} Ranked course objects with score and rank
 */
export function rankCourses(courses = [], rawQuery = '', limit = 10) {
  const norm = normalizeSearchQuery(rawQuery);
  if (!norm.normalizedQuery) {
    return [];
  }

  const scoredCourses = [];

  for (const course of courses) {
    if (course.status && course.status !== 'published') continue;
    if (course.deleted_at) continue;

    // Must satisfy WHERE candidate condition
    if (!isCourseCandidate(course, norm)) continue;

    const score = calculateRelevanceScore(course, norm);
    if (score > 0) {
      scoredCourses.push({
        ...course,
        relevance_score: score,
      });
    }
  }

  // Deterministic 4-level ORDER BY:
  scoredCourses.sort((a, b) => {
    // 1. Relevance score DESC
    if (b.relevance_score !== a.relevance_score) {
      return b.relevance_score - a.relevance_score;
    }
    // 2. Enrollment count DESC
    const aEnroll = Number(a.enrollment_count || 0);
    const bEnroll = Number(b.enrollment_count || 0);
    if (bEnroll !== aEnroll) {
      return bEnroll - aEnroll;
    }
    // 3. Published at DESC
    const aTime = a.published_at ? new Date(a.published_at).getTime() : 0;
    const bTime = b.published_at ? new Date(b.published_at).getTime() : 0;
    if (bTime !== aTime) {
      return bTime - aTime;
    }
    // 4. ID DESC (unique deterministic tie-breaker)
    return Number(b.id) - Number(a.id);
  });

  const sliced = scoredCourses.slice(0, limit);
  return sliced.map((c, index) => ({
    ...c,
    rank: index + 1,
  }));
}

export default {
  isCourseCandidate,
  calculateRelevanceScore,
  rankCourses,
};
