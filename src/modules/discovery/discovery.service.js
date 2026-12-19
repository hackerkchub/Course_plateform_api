import * as repo from './discovery.repository.js';
import { getPool } from '../../config/db.js';

let activeRepo = repo;

async function enrichCoursesWithWishlist(courses, userId) {
  if (!userId || !Array.isArray(courses) || courses.length === 0 || activeRepo !== repo) {
    return courses;
  }

  try {
    const courseIds = courses.map(c => Number(c.id)).filter(n => Number.isFinite(n) && n > 0);
    if (courseIds.length === 0) return courses;

    const pool = getPool();
    const placeholders = courseIds.map(() => '?').join(',');
    const [rows] = await pool.query(
      `SELECT course_id FROM wishlists WHERE user_id = ? AND course_id IN (${placeholders})`,
      [Number(userId), ...courseIds]
    );
    const likedSet = new Set(rows.map(r => Number(r.course_id)));

    return courses.map(c => {
      const wishlisted = likedSet.has(Number(c.id));
      return {
        ...c,
        is_wishlisted: wishlisted,
        user_state: {
          ...(c.user_state || {}),
          wishlisted,
        },
      };
    });
  } catch {
    return courses;
  }
}

/**
 * Injects a mock or custom repository for testing.
 * @param {object|null} customRepo
 */
export function _setActiveRepo(customRepo) {
  activeRepo = customRepo || repo;
}

/**
 * Resets the active repository to the default implementation.
 */
export function _resetRepo() {
  activeRepo = repo;
}

/**
 * Calculates a personalized relevance score for a course candidate (0 - 100).
 * @param {object} course
 * @param {object} profile
 * @param {object} explicitOptions
 * @returns {{ score: number, explanation: string, explanationType: string }}
 */
export function scorePersonalizedCourse(course, profile = {}, explicitOptions = {}) {
  let score = 0;
  const reasons = [];

  const categoryAffinities = profile.categoryAffinities || {};
  const subcategoryAffinities = profile.subcategoryAffinities || {};
  const tagAffinities = profile.tagAffinities || {};
  const preferredLevel = profile.preferredLevel || null;

  // Explicit user interests (comma-separated or array)
  let explicitTags = [];
  if (explicitOptions.interests) {
    if (Array.isArray(explicitOptions.interests)) {
      explicitTags = explicitOptions.interests.map(t => String(t).trim().toLowerCase()).filter(Boolean);
    } else if (typeof explicitOptions.interests === 'string') {
      explicitTags = explicitOptions.interests.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
    }
  }

  // 1. Category Affinity (max 25 pts)
  let catScore = 0;
  const courseCatId = Number(course.category_id);
  if (explicitOptions.category && (String(course.category?.slug) === explicitOptions.category || String(courseCatId) === explicitOptions.category)) {
    catScore = 25;
    reasons.push({ type: 'category_affinity', score: 25, label: `Selected category: ${course.category?.name || 'this category'}` });
  } else if (categoryAffinities[courseCatId]) {
    catScore = Math.min(categoryAffinities[courseCatId] * 12, 25);
    reasons.push({ type: 'category_affinity', score: catScore, label: `Based on your interest in ${course.category?.name || 'this field'}` });
  }
  score += catScore;

  // 2. Subcategory Affinity (max 20 pts)
  let subScore = 0;
  const courseSubId = Number(course.subcategory_id);
  if (subcategoryAffinities[courseSubId]) {
    subScore = Math.min(subcategoryAffinities[courseSubId] * 10, 20);
    reasons.push({ type: 'subcategory_affinity', score: subScore, label: `Matches your focus in ${course.subcategory?.name || 'this topic'}` });
  }
  score += subScore;

  // 3. Tag / Skill Overlap (max 20 pts)
  let tagScore = 0;
  const courseTags = (course.tags || []).map(t => String(t).toLowerCase());
  const matchedTags = [];

  for (const t of courseTags) {
    if (explicitTags.includes(t)) {
      matchedTags.push(t);
      tagScore += 10;
    } else if (tagAffinities[t]) {
      matchedTags.push(t);
      tagScore += Math.min(tagAffinities[t] * 6, 8);
    }
  }
  tagScore = Math.min(tagScore, 20);
  if (matchedTags.length > 0) {
    reasons.push({
      type: 'tag_match',
      score: tagScore,
      label: `Matches skills you explore: ${matchedTags.slice(0, 2).join(', ')}`,
    });
  }
  score += tagScore;

  // 4. Level Progression / Match (max 10 pts)
  let levelScore = 0;
  const targetLevel = explicitOptions.level || null;
  if (targetLevel) {
    if (course.course_level === targetLevel) {
      levelScore = 10;
      reasons.push({ type: 'level_match', score: 10, label: `Targeted for ${targetLevel} level` });
    }
  } else if (preferredLevel) {
    if (preferredLevel === 'beginner' && course.course_level === 'intermediate') {
      levelScore = 10;
      reasons.push({ type: 'level_progression', score: 10, label: 'Recommended next step after beginner topics' });
    } else if (preferredLevel === 'intermediate' && course.course_level === 'advanced') {
      levelScore = 10;
      reasons.push({ type: 'level_progression', score: 10, label: 'Advanced mastery recommendation' });
    } else if (course.course_level === preferredLevel) {
      levelScore = 8;
      reasons.push({ type: 'level_match', score: 8, label: `Matches your current ${preferredLevel} level` });
    } else {
      levelScore = 4;
    }
  } else {
    levelScore = 5;
  }
  score += levelScore;

  // 5. Rating Quality (Bayesian Dampened, max 10 pts)
  const ratingAvg = Number(course.rating_avg || 0);
  const ratingCount = Number(course.rating_count || 0);
  const ratingConfidence = Math.min(ratingCount / 10, 1.0);
  const ratingScore = (ratingAvg / 5.0) * ratingConfidence * 10;
  if (ratingAvg >= 4.5 && ratingCount >= 3) {
    reasons.push({ type: 'highly_rated', score: ratingScore, label: `Highly rated (${ratingAvg.toFixed(1)} ★)` });
  }
  score += ratingScore;

  // 6. Popularity (Enrollments & Views, max 10 pts)
  const enrollments = Number(course.enrollment_count || 0);
  const views = Number(course.total_views || 0);
  const popScore = Math.min((enrollments / 200) * 6 + (views / 1000) * 4, 10);
  if (enrollments >= 20) {
    reasons.push({ type: 'popular_choice', score: popScore, label: `Popular among ${enrollments} learners` });
  }
  score += popScore;

  // 7. Badges & Recency (max 5 pts)
  let badgeScore = 0;
  if (course.is_trending) {
    badgeScore += 3;
    reasons.push({ type: 'trending_now', score: 3, label: 'Trending course' });
  }
  if (course.is_new) {
    badgeScore += 2;
    reasons.push({ type: 'new_release', score: 2, label: 'New course release' });
  }
  badgeScore = Math.min(badgeScore, 5);
  score += badgeScore;

  // Cap at 100 and round to 1 decimal place
  const finalScore = Math.round(Math.min(Math.max(score, 0), 100) * 10) / 10;

  // Select top contributor for explanation
  reasons.sort((a, b) => b.score - a.score);
  const topReason = reasons[0] || {
    type: 'recommended_for_you',
    label: 'Recommended based on platform curriculum',
  };

  return {
    score: finalScore,
    explanation: topReason.label,
    explanationType: topReason.type,
  };
}

/**
 * Calculates a cold-start relevance score for anonymous users or users with zero history (0 - 100).
 * @param {object} course
 * @returns {{ score: number, explanation: string, explanationType: string }}
 */
export function scoreColdStartCourse(course) {
  let score = 0;
  const reasons = [];

  // 1. Popularity (max 35 pts)
  const enrollments = Number(course.enrollment_count || 0);
  const views = Number(course.total_views || 0);
  const popScore = Math.min((enrollments / 200) * 20 + (views / 1000) * 15, 35);
  score += popScore;
  if (enrollments >= 20) {
    reasons.push({ type: 'popular_choice', score: popScore, label: `Popular with ${enrollments} learners` });
  }

  // 2. Rating Quality (max 30 pts)
  const ratingAvg = Number(course.rating_avg || 0);
  const ratingCount = Number(course.rating_count || 0);
  const ratingConfidence = Math.min(ratingCount / 10, 1.0);
  const ratingScore = (ratingAvg / 5.0) * 20 + ratingConfidence * 10;
  score += ratingScore;
  if (ratingAvg >= 4.5 && ratingCount >= 3) {
    reasons.push({ type: 'highly_rated', score: ratingScore, label: `Top rated (${ratingAvg.toFixed(1)} ★)` });
  }

  // 3. Badges (max 20 pts)
  let badgeScore = 0;
  if (course.is_trending) {
    badgeScore += 10;
    reasons.push({ type: 'trending_now', score: 10, label: 'Trending right now' });
  }
  if (course.is_featured) {
    badgeScore += 10;
    reasons.push({ type: 'featured_pick', score: 10, label: 'Featured course' });
  }
  score += badgeScore;

  // 4. Recency (max 15 pts)
  let recencyScore = 5;
  if (course.is_new) {
    recencyScore = 15;
    reasons.push({ type: 'new_release', score: 15, label: 'Newly added course' });
  }
  score += recencyScore;

  // Cap at 100 and round to 1 decimal place
  const finalScore = Math.round(Math.min(Math.max(score, 0), 100) * 10) / 10;

  reasons.sort((a, b) => b.score - a.score);
  const topReason = reasons[0] || {
    type: 'popular_choice',
    label: 'Popular course on Vidyarthiwala',
  };

  return {
    score: finalScore,
    explanation: topReason.label,
    explanationType: topReason.type,
  };
}

/**
 * Enforces category diversity by capping the number of recommendations from a single category.
 * Prevents over-concentration in a single domain.
 * @param {Array<object>} scoredCourses
 * @param {number} limit
 * @param {number} maxPerCategory
 * @returns {Array<object>}
 */
export function applyCategoryDiversity(scoredCourses, limit = 10, maxPerCategory = 2) {
  if (!Array.isArray(scoredCourses) || scoredCourses.length === 0) return [];

  const targetLimit = Math.max(Number(limit) || 10, 1);
  const maxCap = Math.max(Number(maxPerCategory) || 2, 1);

  const selected = [];
  const categoryCounts = {};
  const overflow = [];

  for (const course of scoredCourses) {
    const catId = course.category_id || 0;
    const currentCount = categoryCounts[catId] || 0;

    if (currentCount < maxCap) {
      categoryCounts[catId] = currentCount + 1;
      selected.push(course);
      if (selected.length >= targetLimit) {
        return selected;
      }
    } else {
      overflow.push(course);
    }
  }

  // If diversity cap left open slots, backfill from remaining high-scoring candidates
  for (const course of overflow) {
    if (selected.length >= targetLimit) break;
    selected.push(course);
  }

  return selected;
}

/**
 * Returns personalized or cold-start recommendations for a user.
 * @param {number|string|null} userId
 * @param {object} options
 * @returns {Promise<{courses: Array<object>, total: number, page: number, limit: number, totalPages: number, is_personalized: boolean}>}
 */
export async function getPersonalizedRecommendations(userId = null, options = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const applyDiversity = options.diversity !== false && options.diversity !== 'false';

  // 1. Fetch user affinity profile
  const profile = await activeRepo.getUserAffinityProfile(userId);
  const isPersonalized = Boolean(profile.hasHistory || options.category || options.level || options.interests);

  // 2. Fetch candidate pool (exclude courses already enrolled by user)
  const candidates = await activeRepo.getCourseCandidatePool({
    excludeIds: profile.enrolledCourseIds || [],
    categoryId: options.category && /^\d+$/.test(options.category) ? Number(options.category) : null,
    level: options.level || null,
    limit: 60,
  });

  // 3. Score candidates
  const scored = candidates.map(course => {
    let scoringResult;
    if (isPersonalized) {
      scoringResult = scorePersonalizedCourse(course, profile, options);
    } else {
      scoringResult = scoreColdStartCourse(course);
    }

    return {
      ...course,
      recommendation_score: scoringResult.score,
      recommendation_reason: scoringResult.explanation,
      explanation_type: scoringResult.explanationType,
    };
  });

  // 4. Sort descending by score, tie-breaking by enrollment_count, rating_avg, id
  scored.sort((a, b) => {
    if (b.recommendation_score !== a.recommendation_score) {
      return b.recommendation_score - a.recommendation_score;
    }
    if (b.enrollment_count !== a.enrollment_count) {
      return b.enrollment_count - a.enrollment_count;
    }
    if (b.rating_avg !== a.rating_avg) {
      return b.rating_avg - a.rating_avg;
    }
    return b.id - a.id;
  });

  // 5. Apply category diversity (if enabled and not single-category filtered)
  const shouldDiversify = applyDiversity && !options.category;
  const processed = shouldDiversify ? applyCategoryDiversity(scored, 60, 2) : scored;

  // 6. Paginate in memory
  const total = processed.length;
  const totalPages = Math.ceil(total / limit) || 1;
  const offset = (page - 1) * limit;
  const paginatedCourses = await enrichCoursesWithWishlist(
    processed.slice(offset, offset + limit),
    userId
  );

  return {
    courses: paginatedCourses,
    total,
    page,
    limit,
    totalPages,
    is_personalized: isPersonalized,
  };
}

/**
 * Returns multi-section discovery feed.
 * Aggregates recommended, popular, trending, beginner friendly, and recently added sections.
 * @param {number|string|null} userId
 * @param {object} options
 * @returns {Promise<object>}
 */
export async function getDiscoveryFeed(userId = null, options = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 6, 1), 20);
  const section = options.section || 'all';

  const feed = {};
  const meta = {
    personalized: false,
    user_id: userId ? Number(userId) : null,
    generated_at: new Date().toISOString(),
  };

  // Section: recommended
  if (section === 'all' || section === 'recommended') {
    const recResult = await getPersonalizedRecommendations(userId, { limit });
    feed.recommended = recResult.courses;
    meta.personalized = recResult.is_personalized;
  }

  // Section: popular
  if (section === 'all' || section === 'popular') {
    const popularResult = await activeRepo.getPopularCourses({ limit });
    const mapped = (popularResult.courses || []).map(c => ({
      ...c,
      recommendation_reason: `Popular choice (${c.enrollment_count} learners enrolled)`,
      explanation_type: 'popular_choice',
    }));
    feed.popular = await enrichCoursesWithWishlist(mapped, userId);
  }

  // Section: trending
  if (section === 'all' || section === 'trending') {
    const trendingResult = await activeRepo.getTrendingCourses({ limit });
    const mapped = (trendingResult.courses || []).map(c => ({
      ...c,
      recommendation_reason: 'Trending now on Vidyarthiwala',
      explanation_type: 'trending_now',
    }));
    feed.trending = await enrichCoursesWithWishlist(mapped, userId);
  }

  // Section: beginner_friendly
  if (section === 'all' || section === 'beginner_friendly') {
    const beginnerResult = await activeRepo.getBeginnerFriendlyCourses({ limit });
    const mapped = (beginnerResult.courses || []).map(c => ({
      ...c,
      recommendation_reason: 'Great starting point for beginners',
      explanation_type: 'beginner_friendly',
    }));
    feed.beginner_friendly = await enrichCoursesWithWishlist(mapped, userId);
  }

  // Section: recently_added
  if (section === 'all' || section === 'recently_added') {
    const recentResult = await activeRepo.getRecentlyAddedCourses({ limit });
    const mapped = (recentResult.courses || []).map(c => ({
      ...c,
      recommendation_reason: 'Recently added course',
      explanation_type: 'new_release',
    }));
    feed.recently_added = await enrichCoursesWithWishlist(mapped, userId);
  }

  return {
    ...feed,
    meta,
  };
}

/**
 * Returns popular courses.
 * @param {object} options
 * @returns {Promise<{courses: Array<object>, total: number, page: number, limit: number, totalPages: number}>}
 */
export async function getPopularCourses(options = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const result = await activeRepo.getPopularCourses({
    limit,
    page,
    categoryId: options.category && /^\d+$/.test(options.category) ? Number(options.category) : null,
  });

  const mapped = (result.courses || []).map(c => ({
    ...c,
    recommendation_reason: `Popular choice (${c.enrollment_count} enrollments)`,
    explanation_type: 'popular_choice',
  }));
  const courses = await enrichCoursesWithWishlist(mapped, options.userId || null);

  const total = Number(result.total || 0);
  return {
    courses,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Returns trending courses.
 * @param {object} options
 * @returns {Promise<{courses: Array<object>, total: number, page: number, limit: number, totalPages: number}>}
 */
export async function getTrendingCourses(options = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const result = await activeRepo.getTrendingCourses({
    limit,
    page,
    categoryId: options.category && /^\d+$/.test(options.category) ? Number(options.category) : null,
  });

  const mapped = (result.courses || []).map(c => ({
    ...c,
    recommendation_reason: 'Trending now on Vidyarthiwala',
    explanation_type: 'trending_now',
  }));
  const courses = await enrichCoursesWithWishlist(mapped, options.userId || null);

  const total = Number(result.total || 0);
  return {
    courses,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Returns related courses for a specified course (by ID or Slug).
 * @param {string|number} idOrSlug
 * @param {object} options
 * @returns {Promise<{course: object, relatedCourses: Array<object>}>}
 */
export async function getRelatedCourses(idOrSlug, options = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 6, 1), 20);

  // 1. Resolve source course
  const course = await activeRepo.getCourseByIdOrSlug(idOrSlug);
  if (!course) {
    const error = new Error(`Course not found for identifier: ${idOrSlug}`);
    error.statusCode = 404;
    throw error;
  }

  // 2. Fetch related courses based on category, subcategory, and tags
  const rawRelated = await activeRepo.getRelatedCourses({
    courseId: course.id,
    categoryId: course.category_id,
    subcategoryId: course.subcategory_id,
    tags: course.tags || [],
    limit,
  });
  const relatedCourses = await enrichCoursesWithWishlist(rawRelated, options.userId || null);

  return {
    course: {
      id: course.id,
      course_name: course.course_name,
      slug: course.slug,
      category: course.category,
      subcategory: course.subcategory,
    },
    relatedCourses,
  };
}

export default {
  _setActiveRepo,
  _resetRepo,
  scorePersonalizedCourse,
  scoreColdStartCourse,
  applyCategoryDiversity,
  getPersonalizedRecommendations,
  getDiscoveryFeed,
  getPopularCourses,
  getTrendingCourses,
  getRelatedCourses,
};
