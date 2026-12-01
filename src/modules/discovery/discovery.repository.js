import { getPool } from '../../config/db.js';

/**
 * Format a raw database course row into a clean public course object.
 * @param {object} row
 * @returns {object}
 */
export function formatDiscoveryCourse(row) {
  if (!row) return null;

  const priceNum = Number(row.price || 0);
  const offerPriceNum = row.offer_price !== null && row.offer_price !== undefined ? Number(row.offer_price) : null;
  const hasOffer = offerPriceNum !== null && offerPriceNum < priceNum;

  // Process tags
  let tags = [];
  if (Array.isArray(row.tags)) {
    tags = row.tags;
  } else if (typeof row.tags === 'string' && row.tags.trim().length > 0) {
    tags = row.tags.split(',').map(t => t.trim()).filter(Boolean);
  }

  return {
    id: Number(row.id),
    course_code: row.course_code || null,
    course_name: row.course_name,
    slug: row.slug,
    short_description: row.short_description || '',
    category_id: Number(row.category_id),
    category: {
      id: Number(row.category_id),
      name: row.category_name || null,
      slug: row.category_slug || null,
    },
    subcategory_id: Number(row.subcategory_id),
    subcategory: {
      id: Number(row.subcategory_id),
      name: row.subcategory_name || null,
      slug: row.subcategory_slug || null,
    },
    instructor: row.instructor_name ? {
      id: row.instructor_id ? Number(row.instructor_id) : null,
      name: row.instructor_name,
      designation: row.instructor_designation || null,
      photo_url: row.instructor_photo_url || null,
    } : null,
    course_level: row.course_level,
    language: row.language || 'English',
    mode: row.mode || 'online',
    duration_hours: Number(row.duration_hours || 0),
    thumbnail_url: row.thumbnail_url || null,
    banner_url: row.banner_url || null,
    price: priceNum,
    offer_price: offerPriceNum,
    has_offer: hasOffer,
    currency: row.currency || 'INR',
    is_featured: Boolean(row.is_featured),
    is_new: Boolean(row.is_new),
    is_trending: Boolean(row.is_trending),
    total_views: Number(row.total_views || 0),
    enrollment_count: Number(row.enrollment_count || 0),
    rating_avg: Number(row.rating_avg || 0),
    rating_count: Number(row.rating_count || 0),
    published_at: row.published_at || null,
    tags,
    // Discovery scoring metadata (populated by service if applicable)
    recommendation_score: row.recommendation_score !== undefined ? Number(row.recommendation_score) : undefined,
    recommendation_reason: row.recommendation_reason || undefined,
    explanation_type: row.explanation_type || undefined,
  };
}

/**
 * Extracts the user's implicit and explicit affinity profile across enrollments,
 * wishlists, demo requests, and search clicks.
 * @param {number|string|null} userId
 * @param {object|null} connection
 * @returns {Promise<object>}
 */
export async function getUserAffinityProfile(userId, connection = null) {
  const emptyProfile = {
    userId: userId ? Number(userId) : null,
    hasHistory: false,
    enrolledCourseIds: [],
    categoryAffinities: {},
    subcategoryAffinities: {},
    tagAffinities: {},
    levelDistribution: { beginner: 0, intermediate: 0, advanced: 0 },
    preferredLevel: null,
  };

  if (!userId) {
    return emptyProfile;
  }

  const pool = connection || getPool();
  const uid = Number(userId);

  const categoryAffinities = {};
  const subcategoryAffinities = {};
  const tagAffinities = {};
  const levelDistribution = { beginner: 0, intermediate: 0, advanced: 0 };
  const enrolledCourseIds = [];

  function recordSignals(items, weight) {
    for (const item of items) {
      if (item.category_id) {
        const catId = Number(item.category_id);
        categoryAffinities[catId] = (categoryAffinities[catId] || 0) + weight;
      }
      if (item.subcategory_id) {
        const subId = Number(item.subcategory_id);
        subcategoryAffinities[subId] = (subcategoryAffinities[subId] || 0) + weight;
      }
      if (item.course_level && levelDistribution[item.course_level] !== undefined) {
        levelDistribution[item.course_level] += weight;
      }
      if (item.tags) {
        const tagList = Array.isArray(item.tags)
          ? item.tags
          : item.tags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
        for (const t of tagList) {
          tagAffinities[t] = (tagAffinities[t] || 0) + weight;
        }
      }
    }
  }

  try {
    // 1. Enrolled courses (weight: 1.0)
    const [enrollmentRows] = await pool.query(
      `SELECT ce.course_id, c.category_id, c.subcategory_id, c.course_level,
              GROUP_CONCAT(DISTINCT ct.tag) AS tags
       FROM course_enrollments ce
       JOIN courses c ON c.id = ce.course_id
       LEFT JOIN course_tags ct ON ct.course_id = c.id
       WHERE ce.user_id = ? AND ce.enrollment_status IN ('active', 'completed')
       GROUP BY ce.course_id, c.category_id, c.subcategory_id, c.course_level`,
      [uid]
    );

    for (const r of enrollmentRows) {
      enrolledCourseIds.push(Number(r.course_id));
    }
    recordSignals(enrollmentRows, 1.0);

    // 2. Wishlist courses (weight: 0.8)
    const [wishlistRows] = await pool.query(
      `SELECT w.course_id, c.category_id, c.subcategory_id, c.course_level,
              GROUP_CONCAT(DISTINCT ct.tag) AS tags
       FROM wishlists w
       JOIN courses c ON c.id = w.course_id
       LEFT JOIN course_tags ct ON ct.course_id = c.id
       WHERE w.user_id = ?
       GROUP BY w.course_id, c.category_id, c.subcategory_id, c.course_level`,
      [uid]
    );
    recordSignals(wishlistRows, 0.8);

    // 3. Demo requests (weight: 0.6)
    const [demoRows] = await pool.query(
      `SELECT dr.course_id, c.category_id, c.subcategory_id, c.course_level,
              GROUP_CONCAT(DISTINCT ct.tag) AS tags
       FROM demo_requests dr
       JOIN courses c ON c.id = dr.course_id
       LEFT JOIN course_tags ct ON ct.course_id = c.id
       WHERE dr.user_id = ?
       GROUP BY dr.course_id, c.category_id, c.subcategory_id, c.course_level`,
      [uid]
    );
    recordSignals(demoRows, 0.6);

    // 4. Search clicks (weight: 0.4)
    try {
      const [clickRows] = await pool.query(
        `SELECT sc.course_id, c.category_id, c.subcategory_id, c.course_level,
                GROUP_CONCAT(DISTINCT ct.tag) AS tags
         FROM search_clicks sc
         JOIN courses c ON c.id = sc.course_id
         LEFT JOIN course_tags ct ON ct.course_id = c.id
         WHERE sc.user_id = ?
         GROUP BY sc.course_id, c.category_id, c.subcategory_id, c.course_level`,
        [uid]
      );
      recordSignals(clickRows, 0.4);
    } catch {
      // Table may not have data or optional in isolated environments
    }

    const hasHistory =
      enrolledCourseIds.length > 0 ||
      wishlistRows.length > 0 ||
      demoRows.length > 0 ||
      Object.keys(categoryAffinities).length > 0;

    // Determine preferred level
    let preferredLevel = null;
    let highestLevelWeight = 0;
    for (const [lvl, wt] of Object.entries(levelDistribution)) {
      if (wt > highestLevelWeight) {
        highestLevelWeight = wt;
        preferredLevel = lvl;
      }
    }

    return {
      userId: uid,
      hasHistory,
      enrolledCourseIds: [...new Set(enrolledCourseIds)],
      categoryAffinities,
      subcategoryAffinities,
      tagAffinities,
      levelDistribution,
      preferredLevel,
    };
  } catch (error) {
    return emptyProfile;
  }
}

/**
 * Retrieves a single published course by ID or slug with category, subcategory, and tags.
 * @param {string|number} idOrSlug
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getCourseByIdOrSlug(idOrSlug, connection = null) {
  const pool = connection || getPool();
  const isNumeric = /^\d+$/.test(String(idOrSlug).trim());

  const sql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE (co.id = ? OR co.slug = ?) AND co.status = 'published'
    GROUP BY co.id
    LIMIT 1
  `;

  const [rows] = await pool.query(sql, [isNumeric ? Number(idOrSlug) : 0, String(idOrSlug).trim()]);
  if (!rows || rows.length === 0) return null;
  return formatDiscoveryCourse(rows[0]);
}

/**
 * Retrieves a candidate pool of published courses for recommendation scoring.
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getCourseCandidatePool(options = {}, connection = null) {
  const pool = connection || getPool();
  const {
    excludeIds = [],
    categoryId = null,
    level = null,
    limit = 60,
  } = options;

  const conditions = ["co.status = 'published'"];
  const params = [];

  if (Array.isArray(excludeIds) && excludeIds.length > 0) {
    const validIds = excludeIds.map(Number).filter(n => !isNaN(n) && n > 0);
    if (validIds.length > 0) {
      conditions.push(`co.id NOT IN (${validIds.map(() => '?').join(',')})`);
      params.push(...validIds);
    }
  }

  if (categoryId) {
    conditions.push('co.category_id = ?');
    params.push(Number(categoryId));
  }

  if (level) {
    conditions.push('co.course_level = ?');
    params.push(String(level));
  }

  const sql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE ${conditions.join(' AND ')}
    GROUP BY co.id
    ORDER BY co.is_featured DESC, co.is_trending DESC, co.rating_avg DESC, co.enrollment_count DESC, co.id DESC
    LIMIT ?
  `;
  params.push(Math.min(Math.max(Number(limit) || 60, 10), 100));

  const [rows] = await pool.query(sql, params);
  return (rows || []).map(formatDiscoveryCourse);
}

/**
 * Retrieves popular courses based on enrollments, views, and ratings.
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<{courses: Array<object>, total: number}>}
 */
export async function getPopularCourses(options = {}, connection = null) {
  const pool = connection || getPool();
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const offset = (page - 1) * limit;

  const conditions = ["co.status = 'published'"];
  const params = [];

  if (options.categoryId) {
    conditions.push('co.category_id = ?');
    params.push(Number(options.categoryId));
  }

  const whereClause = conditions.join(' AND ');

  const countSql = `SELECT COUNT(*) AS total FROM courses co WHERE ${whereClause}`;
  const [countRows] = await pool.query(countSql, params);
  const total = Number(countRows[0]?.total || 0);

  const courseSql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE ${whereClause}
    GROUP BY co.id
    ORDER BY co.enrollment_count DESC, co.total_views DESC, co.rating_avg DESC, co.id DESC
    LIMIT ? OFFSET ?
  `;

  const [rows] = await pool.query(courseSql, [...params, limit, offset]);
  return {
    courses: (rows || []).map(formatDiscoveryCourse),
    total,
  };
}

/**
 * Retrieves trending courses based on is_trending flag and rolling 7-day activity.
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<{courses: Array<object>, total: number}>}
 */
export async function getTrendingCourses(options = {}, connection = null) {
  const pool = connection || getPool();
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const offset = (page - 1) * limit;
  const windowDays = Number(options.windowDays) || 7;

  const conditions = ["co.status = 'published'"];
  const params = [windowDays];

  if (options.categoryId) {
    conditions.push('co.category_id = ?');
  }

  const whereClause = conditions.join(' AND ');

  const countSql = `SELECT COUNT(*) AS total FROM courses co WHERE ${whereClause.replace('co.category_id = ?', `co.category_id = ${Number(options.categoryId)}`)}`;
  const [countRows] = await pool.query(countSql);
  const total = Number(countRows[0]?.total || 0);

  const queryParams = [windowDays];
  if (options.categoryId) {
    queryParams.push(Number(options.categoryId));
  }
  queryParams.push(limit, offset);

  const courseSql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags,
      COALESCE(cad.recent_views, 0) AS recent_views,
      COALESCE(cad.recent_enrollments, 0) AS recent_enrollments,
      (COALESCE(cad.recent_views, 0) + (COALESCE(cad.recent_enrollments, 0) * 5)) AS trend_velocity
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    LEFT JOIN (
      SELECT course_id,
             SUM(total_views) AS recent_views,
             SUM(enrollment_count) AS recent_enrollments
      FROM course_analytics_daily
      WHERE analytics_date >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
      GROUP BY course_id
    ) cad ON cad.course_id = co.id
    WHERE ${whereClause}
    GROUP BY co.id
    ORDER BY co.is_trending DESC, trend_velocity DESC, co.total_views DESC, co.id DESC
    LIMIT ? OFFSET ?
  `;

  const [rows] = await pool.query(courseSql, queryParams);
  return {
    courses: (rows || []).map(formatDiscoveryCourse),
    total,
  };
}

/**
 * Retrieves beginner-friendly courses.
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<{courses: Array<object>, total: number}>}
 */
export async function getBeginnerFriendlyCourses(options = {}, connection = null) {
  const pool = connection || getPool();
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const offset = (page - 1) * limit;

  const conditions = ["co.status = 'published'", "co.course_level = 'beginner'"];
  const params = [];

  if (options.categoryId) {
    conditions.push('co.category_id = ?');
    params.push(Number(options.categoryId));
  }

  const whereClause = conditions.join(' AND ');

  const countSql = `SELECT COUNT(*) AS total FROM courses co WHERE ${whereClause}`;
  const [countRows] = await pool.query(countSql, params);
  const total = Number(countRows[0]?.total || 0);

  const courseSql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE ${whereClause}
    GROUP BY co.id
    ORDER BY co.rating_avg DESC, co.enrollment_count DESC, co.total_views DESC, co.id DESC
    LIMIT ? OFFSET ?
  `;

  const [rows] = await pool.query(courseSql, [...params, limit, offset]);
  return {
    courses: (rows || []).map(formatDiscoveryCourse),
    total,
  };
}

/**
 * Retrieves recently added published courses.
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<{courses: Array<object>, total: number}>}
 */
export async function getRecentlyAddedCourses(options = {}, connection = null) {
  const pool = connection || getPool();
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const page = Math.max(Number(options.page) || 1, 1);
  const offset = (page - 1) * limit;

  const conditions = ["co.status = 'published'"];
  const params = [];

  if (options.categoryId) {
    conditions.push('co.category_id = ?');
    params.push(Number(options.categoryId));
  }

  const whereClause = conditions.join(' AND ');

  const countSql = `SELECT COUNT(*) AS total FROM courses co WHERE ${whereClause}`;
  const [countRows] = await pool.query(countSql, params);
  const total = Number(countRows[0]?.total || 0);

  const courseSql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE ${whereClause}
    GROUP BY co.id
    ORDER BY co.published_at DESC, co.id DESC
    LIMIT ? OFFSET ?
  `;

  const [rows] = await pool.query(courseSql, [...params, limit, offset]);
  return {
    courses: (rows || []).map(formatDiscoveryCourse),
    total,
  };
}

/**
 * Retrieves related courses for a given course.
 * Prioritizes shared subcategory (highest priority), then category, then shared tags.
 * Excludes the current course.
 * @param {object} params
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getRelatedCourses(params = {}, connection = null) {
  const pool = connection || getPool();
  const {
    courseId,
    categoryId,
    subcategoryId,
    tags = [],
    limit = 6,
  } = params;

  if (!courseId) return [];

  const maxLimit = Math.min(Math.max(Number(limit) || 6, 1), 20);

  const queryParams = [Number(courseId)];
  const caseScoring = [];

  // 1. Shared subcategory (+40 pts)
  if (subcategoryId) {
    caseScoring.push('WHEN co.subcategory_id = ? THEN 40');
    queryParams.push(Number(subcategoryId));
  }

  // 2. Shared category (+20 pts)
  if (categoryId) {
    caseScoring.push('WHEN co.category_id = ? THEN 20');
    queryParams.push(Number(categoryId));
  }

  const scoreExpr = caseScoring.length > 0 ? `(${caseScoring.join(' ')} ELSE 0 END)` : '0';

  const sql = `
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags,
      ${scoreExpr} AS relation_score
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE co.id != ? AND co.status = 'published'
      AND (co.subcategory_id = ? OR co.category_id = ?)
    GROUP BY co.id
    ORDER BY relation_score DESC, co.rating_avg DESC, co.enrollment_count DESC, co.id DESC
    LIMIT ?
  `;

  // Filter params: courseId, subcategoryId, categoryId, limit
  const execParams = [
    ...(subcategoryId ? [Number(subcategoryId)] : []),
    ...(categoryId ? [Number(categoryId)] : []),
    Number(courseId),
    subcategoryId ? Number(subcategoryId) : 0,
    categoryId ? Number(categoryId) : 0,
    maxLimit,
  ];

  const [rows] = await pool.query(sql, execParams);
  return (rows || []).map(row => {
    const formatted = formatDiscoveryCourse(row);
    // Provide a human-readable relation reason
    if (subcategoryId && row.subcategory_id === Number(subcategoryId)) {
      formatted.recommendation_reason = `Similar topic in ${row.subcategory_name || 'same topic'}`;
      formatted.explanation_type = 'same_subcategory';
    } else if (categoryId && row.category_id === Number(categoryId)) {
      formatted.recommendation_reason = `More from ${row.category_name || 'same category'}`;
      formatted.explanation_type = 'same_category';
    } else {
      formatted.recommendation_reason = 'Learners also explored this course';
      formatted.explanation_type = 'related_explore';
    }
    return formatted;
  });
}

export default {
  formatDiscoveryCourse,
  getUserAffinityProfile,
  getCourseByIdOrSlug,
  getCourseCandidatePool,
  getPopularCourses,
  getTrendingCourses,
  getBeginnerFriendlyCourses,
  getRecentlyAddedCourses,
  getRelatedCourses,
};
