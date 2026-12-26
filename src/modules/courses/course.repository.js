import { getPool } from '../../config/db.js';
import { interpolateWhatsAppMessage, buildClickToChatUrl, DEFAULT_MESSAGE_TEMPLATE, buildCourseUrl } from '../whatsapp/whatsapp.service.js';
import { normalizeSearchQuery } from '../../utils/searchNormalizer.js';
import { normalizeCoursePricing, fetchActiveOffersByCourseIds } from './course.pricing.js';

function normalizeDurationDays(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Builds reusable SQL CASE relevance scoring expressions and WHERE candidate filter
 * clauses with strictly bound parameterized placeholders.
 * Phase 4.2: Integrated with Category, Subcategory, and Tag Semantic Relevance Ranking.
 */
export function buildSearchRankingExpressions(norm) {
  if (!norm || !norm.normalizedQuery) {
    return {
      caseSql: '0',
      caseParams: [],
      whereSql: '1=1',
      whereParams: [],
      tokens: [],
      aliasApplied: false,
      canonicalQuery: '',
      synonyms: [],
    };
  }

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

  const caseConditions = [];
  const caseParams = [];

  // Tier 1: Exact title match to user's normalized query (Score 100)
  caseConditions.push('WHEN LOWER(TRIM(co.course_name)) = ? THEN 100');
  caseParams.push(normalizedQuery);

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
  if (aliasExactTargets.length > 0) {
    caseConditions.push(`WHEN (${aliasExactTargets.map(() => 'LOWER(TRIM(co.course_name)) = ?').join(' OR ')}) THEN 90`);
    caseParams.push(...aliasExactTargets);
  }

  // Tier 2: Title Prefix match (Score 80)
  if (requiresWordBoundary) {
    const prefixTerms = [normalizedQuery, ...aliasExactTargets];
    const prefixClauses = [];
    for (const term of prefixTerms) {
      prefixClauses.push('LOWER(co.course_name) LIKE ?', 'LOWER(co.course_name) LIKE ?', 'LOWER(co.course_name) LIKE ?');
      caseParams.push(`${term} %`, `${term}:%`, `${term}-%`);
    }
    caseConditions.push(`WHEN (${prefixClauses.join(' OR ')}) THEN 80`);
  } else {
    const prefixTerms = [normalizedQuery, ...aliasExactTargets];
    const prefixClauses = prefixTerms.map(() => 'LOWER(co.course_name) LIKE ?');
    caseConditions.push(`WHEN (${prefixClauses.join(' OR ')}) THEN 80`);
    caseParams.push(...prefixTerms.map(t => `${t}%`));
  }

  // Tier 3: Title Phrase / Word match (Score 60)
  if (requiresWordBoundary) {
    const wordTerms = [normalizedQuery, ...aliasExactTargets];
    const wordClauses = [];
    for (const term of wordTerms) {
      wordClauses.push('LOWER(co.course_name) LIKE ?', 'LOWER(co.course_name) LIKE ?');
      caseParams.push(`% ${term} %`, `% ${term}`);
    }
    caseConditions.push(`WHEN (${wordClauses.join(' OR ')}) THEN 60`);
  } else {
    const phraseTerms = [normalizedQuery, ...aliasExactTargets];
    const phraseClauses = phraseTerms.map(() => 'LOWER(co.course_name) LIKE ?');
    caseConditions.push(`WHEN (${phraseClauses.join(' OR ')}) THEN 60`);
    caseParams.push(...phraseTerms.map(t => `%${t}%`));
  }

  // Tier 4: Title Multi-token match (Score 40)
  const hasMultipleTokens = tokens.length > 1;
  if (hasMultipleTokens) {
    caseConditions.push(`WHEN (${tokens.map(() => 'LOWER(co.course_name) LIKE ?').join(' AND ')}) THEN 40`);
    caseParams.push(...tokens.map(t => `%${t}%`));
  }

  // Tier 5: Category Exact Match (Score 35)
  const catExactTerms = [normalizedQuery, ...aliasExactTargets];
  const catExactClauses = [];
  for (const term of catExactTerms) {
    catExactClauses.push('LOWER(TRIM(c.name)) = ?', 'LOWER(TRIM(c.slug)) = ?');
    caseParams.push(term, term);
  }
  if (slugTerm && !catExactTerms.includes(slugTerm)) {
    catExactClauses.push('LOWER(TRIM(c.slug)) = ?');
    caseParams.push(slugTerm);
  }
  caseConditions.push(`WHEN (${catExactClauses.join(' OR ')}) THEN 35`);

  // Tier 6: Subcategory Exact Match (Score 32)
  const subExactTerms = [normalizedQuery, ...aliasExactTargets];
  const subExactClauses = [];
  for (const term of subExactTerms) {
    subExactClauses.push('LOWER(TRIM(sc.name)) = ?', 'LOWER(TRIM(sc.slug)) = ?');
    caseParams.push(term, term);
  }
  if (slugTerm && !subExactTerms.includes(slugTerm)) {
    subExactClauses.push('LOWER(TRIM(sc.slug)) = ?');
    caseParams.push(slugTerm);
  }
  caseConditions.push(`WHEN (${subExactClauses.join(' OR ')}) THEN 32`);

  // Tier 7: Tag/Skill Exact Match (Score 30)
  const tagExactTerms = [normalizedQuery, ...aliasExactTargets];
  const tagExactClauses = tagExactTerms.map(() => 'LOWER(TRIM(ct.tag)) = ?');
  caseConditions.push(`WHEN EXISTS(SELECT 1 FROM course_tags ct WHERE ct.course_id = co.id AND (${tagExactClauses.join(' OR ')})) THEN 30`);
  caseParams.push(...tagExactTerms);

  // Tier 8: Category Phrase Match (Score 25)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const catPhraseClauses = [];
      for (const term of catExactTerms) {
        catPhraseClauses.push('LOWER(c.name) LIKE ?', 'LOWER(c.name) LIKE ?', 'LOWER(c.name) LIKE ?');
        caseParams.push(`${term} %`, `% ${term} %`, `% ${term}`);
      }
      caseConditions.push(`WHEN (${catPhraseClauses.join(' OR ')}) THEN 25`);
    } else {
      const catPhraseClauses = catExactTerms.map(() => 'LOWER(c.name) LIKE ?');
      caseConditions.push(`WHEN (${catPhraseClauses.join(' OR ')}) THEN 25`);
      caseParams.push(...catExactTerms.map(t => `%${t}%`));
    }
  }

  // Tier 9: Subcategory Phrase Match (Score 22)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const subPhraseClauses = [];
      for (const term of subExactTerms) {
        subPhraseClauses.push('LOWER(sc.name) LIKE ?', 'LOWER(sc.name) LIKE ?', 'LOWER(sc.name) LIKE ?');
        caseParams.push(`${term} %`, `% ${term} %`, `% ${term}`);
      }
      caseConditions.push(`WHEN (${subPhraseClauses.join(' OR ')}) THEN 22`);
    } else {
      const subPhraseClauses = subExactTerms.map(() => 'LOWER(sc.name) LIKE ?');
      caseConditions.push(`WHEN (${subPhraseClauses.join(' OR ')}) THEN 22`);
      caseParams.push(...subExactTerms.map(t => `%${t}%`));
    }
  }

  // Tier 10: Tag/Skill Phrase Match (Score 20)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const tagPhraseClauses = [];
      for (const term of tagExactTerms) {
        tagPhraseClauses.push('LOWER(ct.tag) LIKE ?', 'LOWER(ct.tag) LIKE ?', 'LOWER(ct.tag) LIKE ?');
        caseParams.push(`${term} %`, `% ${term} %`, `% ${term}`);
      }
      caseConditions.push(`WHEN EXISTS(SELECT 1 FROM course_tags ct WHERE ct.course_id = co.id AND (${tagPhraseClauses.join(' OR ')})) THEN 20`);
    } else {
      const tagPhraseClauses = tagExactTerms.map(() => 'LOWER(ct.tag) LIKE ?');
      caseConditions.push(`WHEN EXISTS(SELECT 1 FROM course_tags ct WHERE ct.course_id = co.id AND (${tagPhraseClauses.join(' OR ')})) THEN 20`);
      caseParams.push(...tagExactTerms.map(t => `%${t}%`));
    }
  }

  // Tier 11: Slug Match (Score 15)
  if (requiresWordBoundary) {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    const slugClauses = [];
    for (const st of slugTerms) {
      slugClauses.push('LOWER(co.slug) = ?', 'LOWER(co.slug) LIKE ?', 'LOWER(co.slug) LIKE ?', 'LOWER(co.slug) LIKE ?');
      caseParams.push(st, `${st}-%`, `%-` + st + `-%`, `%-` + st);
    }
    caseConditions.push(`WHEN (${slugClauses.join(' OR ')}) THEN 15`);
  } else {
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    const slugClauses = slugTerms.map(() => 'LOWER(co.slug) LIKE ?');
    caseConditions.push(`WHEN (${slugClauses.join(' OR ')}) THEN 15`);
    caseParams.push(...slugTerms.map(st => `%${st}%`));
  }

  // Tier 12: Short Description Match (Score 10)
  if (!isSingleChar) {
    if (requiresWordBoundary) {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      const descClauses = [];
      for (const term of descTerms) {
        descClauses.push('LOWER(co.short_description) LIKE ?', 'LOWER(co.short_description) LIKE ?', 'LOWER(co.short_description) LIKE ?');
        caseParams.push(`% ${term} %`, `${term} %`, `% ${term}`);
      }
      caseConditions.push(`WHEN (${descClauses.join(' OR ')}) THEN 10`);
    } else {
      const descTerms = [normalizedQuery, ...aliasExactTargets];
      const descClauses = descTerms.map(() => 'LOWER(co.short_description) LIKE ?');
      caseConditions.push(`WHEN (${descClauses.join(' OR ')}) THEN 10`);
      caseParams.push(...descTerms.map(t => `%${t}%`));
    }
  }

  // WHERE Clause (Candidate filter)
  const whereClauses = [];
  const whereParams = [];

  if (isSingleChar) {
    whereClauses.push(
      'LOWER(TRIM(co.course_name)) = ?',
      'LOWER(co.course_name) LIKE ?',
      'LOWER(co.course_name) LIKE ?',
      'LOWER(co.course_name) LIKE ?',
      'LOWER(co.course_name) LIKE ?',
      'LOWER(co.course_name) LIKE ?',
      'LOWER(co.slug) = ?',
      'LOWER(co.slug) LIKE ?',
      'LOWER(co.slug) LIKE ?',
      'LOWER(co.slug) LIKE ?'
    );
    whereParams.push(
      normalizedQuery,
      `${normalizedQuery} %`,
      `${normalizedQuery}:%`,
      `${normalizedQuery}-%`,
      `% ${normalizedQuery} %`,
      `% ${normalizedQuery}`,
      slugTerm || normalizedQuery,
      `${slugTerm || normalizedQuery}-%`,
      `%-` + (slugTerm || normalizedQuery) + `-%`,
      `%-` + (slugTerm || normalizedQuery)
    );
    // Category exact
    whereClauses.push('LOWER(TRIM(c.name)) = ?', 'LOWER(TRIM(c.slug)) = ?');
    whereParams.push(normalizedQuery, slugTerm || normalizedQuery);
    // Subcategory exact
    whereClauses.push('LOWER(TRIM(sc.name)) = ?', 'LOWER(TRIM(sc.slug)) = ?');
    whereParams.push(normalizedQuery, slugTerm || normalizedQuery);
    // Tag exact
    whereClauses.push('EXISTS(SELECT 1 FROM course_tags ct WHERE ct.course_id = co.id AND LOWER(TRIM(ct.tag)) = ?)');
    whereParams.push(normalizedQuery);
  } else if (requiresWordBoundary) {
    const boundaryTerms = [normalizedQuery, ...aliasExactTargets];
    for (const term of boundaryTerms) {
      whereClauses.push(
        'LOWER(TRIM(co.course_name)) = ?',
        'LOWER(co.course_name) LIKE ?',
        'LOWER(co.course_name) LIKE ?',
        'LOWER(co.course_name) LIKE ?',
        'LOWER(co.course_name) LIKE ?',
        'LOWER(co.short_description) LIKE ?',
        'LOWER(co.short_description) LIKE ?',
        'LOWER(co.short_description) LIKE ?',
        'LOWER(TRIM(c.name)) = ?',
        'LOWER(c.name) LIKE ?',
        'LOWER(c.name) LIKE ?',
        'LOWER(c.name) LIKE ?',
        'LOWER(TRIM(sc.name)) = ?',
        'LOWER(sc.name) LIKE ?',
        'LOWER(sc.name) LIKE ?',
        'LOWER(sc.name) LIKE ?'
      );
      whereParams.push(
        term,
        `${term} %`,
        `${term}:%`,
        `% ${term} %`,
        `% ${term}`,
        `% ${term} %`,
        `${term} %`,
        `% ${term}`,
        term,
        `${term} %`,
        `% ${term} %`,
        `% ${term}`,
        term,
        `${term} %`,
        `% ${term} %`,
        `% ${term}`
      );
    }
    const st = slugTerm || normalizedQuery;
    whereClauses.push(
      'LOWER(co.slug) = ?',
      'LOWER(co.slug) LIKE ?',
      'LOWER(co.slug) LIKE ?',
      'LOWER(co.slug) LIKE ?',
      'LOWER(c.slug) = ?',
      'LOWER(sc.slug) = ?'
    );
    whereParams.push(st, `${st}-%`, `%-` + st + `-%`, `%-` + st, st, st);

    // Tag exact + boundary phrase
    const tagConditions = [];
    for (const term of boundaryTerms) {
      tagConditions.push('LOWER(TRIM(ct.tag)) = ?', 'LOWER(ct.tag) LIKE ?', 'LOWER(ct.tag) LIKE ?', 'LOWER(ct.tag) LIKE ?');
      whereParams.push(term, `${term} %`, `% ${term} %`, `% ${term}`);
    }
    whereClauses.push(`EXISTS(SELECT 1 FROM course_tags ct WHERE ct.course_id = co.id AND (${tagConditions.join(' OR ')}))`);

    if (hasMultipleTokens) {
      whereClauses.push(`(${tokens.map(() => 'LOWER(co.course_name) LIKE ?').join(' AND ')})`);
      whereParams.push(...tokens.map(t => `%${t}%`));
    }
  } else {
    const phraseTerms = [normalizedQuery, ...aliasExactTargets];
    for (const term of phraseTerms) {
      whereClauses.push(
        'LOWER(co.course_name) LIKE ?',
        'LOWER(co.short_description) LIKE ?',
        'LOWER(c.name) LIKE ?',
        'LOWER(sc.name) LIKE ?'
      );
      whereParams.push(`%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`);
    }
    const slugTerms = [slugTerm || normalizedQuery, ...aliasExactTargets.map(a => a.replace(/[^a-z0-9+#.]+/g, '-'))];
    for (const st of slugTerms) {
      whereClauses.push('LOWER(co.slug) LIKE ?', 'LOWER(c.slug) LIKE ?', 'LOWER(sc.slug) LIKE ?');
      whereParams.push(`%${st}%`, `%${st}%`, `%${st}%`);
    }

    // Tag phrase match
    const tagConditions = phraseTerms.map(() => 'LOWER(ct.tag) LIKE ?');
    whereClauses.push(`EXISTS(SELECT 1 FROM course_tags ct WHERE ct.course_id = co.id AND (${tagConditions.join(' OR ')}))`);
    whereParams.push(...phraseTerms.map(t => `%${t}%`));

    if (hasMultipleTokens) {
      whereClauses.push(`(${tokens.map(() => 'LOWER(co.course_name) LIKE ?').join(' AND ')})`);
      whereParams.push(...tokens.map(t => `%${t}%`));
    }
  }

  const caseSql = `CASE
          ${caseConditions.join('\n          ')}
          ELSE 0
        END`;
  const whereSql = `(
          ${whereClauses.join('\n          OR ')}
        )`;

  return {
    caseSql,
    caseParams,
    whereSql,
    whereParams,
    tokens,
    aliasApplied,
    canonicalQuery,
    synonyms,
  };
}

/**
 * Builds the parameterized SQL queries and parameter arrays for catalog course listing.
 * Pure builder function enabling deterministic testing and SQL verification.
 */
export function buildPublishedCoursesQuery(filters = {}, userId = null) {
  const conditions = [
    "co.status = 'published'",
    'co.deleted_at IS NULL',
    "c.status = 'active'",
    'c.deleted_at IS NULL',
    "sc.status = 'active'",
    'sc.deleted_at IS NULL',
  ];
  const params = [];

  if (filters.category) {
    conditions.push('c.slug = ?');
    params.push(filters.category);
  }

  if (filters.subcategory) {
    conditions.push('sc.slug = ?');
    params.push(filters.subcategory);
  }

  if (filters.level && filters.level !== 'all') {
    conditions.push('co.course_level = ?');
    params.push(filters.level);
  }

  if (filters.language && filters.language !== 'all') {
    conditions.push('co.language = ?');
    params.push(filters.language);
  }

  if (filters.mode && filters.mode !== 'all') {
    conditions.push('co.mode = ?');
    params.push(filters.mode);
  }

  if (filters.is_free !== undefined && filters.is_free !== null && filters.is_free !== '') {
    if (filters.is_free === true || filters.is_free === 'true' || filters.is_free === '1' || filters.is_free === 1) {
      conditions.push('(co.is_free = 1 OR COALESCE(co.offer_price, co.price) <= 0)');
    } else if (filters.is_free === false || filters.is_free === 'false' || filters.is_free === '0' || filters.is_free === 0) {
      conditions.push('co.is_free = 0 AND COALESCE(co.offer_price, co.price) > 0');
    }
  }

  if (filters.min_price !== undefined && !isNaN(filters.min_price)) {
    const minVal = Number(filters.min_price);
    if (minVal > 0) {
      conditions.push('co.is_free = 0 AND COALESCE(co.offer_price, co.price) >= ?');
      params.push(minVal);
    } else {
      conditions.push('COALESCE(co.offer_price, co.price) >= ?');
      params.push(minVal);
    }
  }

  if (filters.max_price !== undefined && !isNaN(filters.max_price)) {
    const maxVal = Number(filters.max_price);
    if (maxVal === 0) {
      conditions.push('(co.is_free = 1 OR COALESCE(co.offer_price, co.price) <= 0)');
    } else {
      conditions.push('COALESCE(co.offer_price, co.price) <= ?');
      params.push(maxVal);
    }
  }

  if (filters.has_offer === true || filters.has_offer === 'true') {
    conditions.push('co.offer_price IS NOT NULL AND co.offer_price < co.price');
  }

  if (filters.is_featured === true || filters.is_featured === 'true') {
    conditions.push('co.is_featured = TRUE');
  }

  if (filters.instructor_id) {
    conditions.push('co.instructor_id = ?');
    params.push(Number(filters.instructor_id));
  }

  if (filters.rating_min !== undefined && !isNaN(filters.rating_min)) {
    conditions.push('co.rating_avg >= ?');
    params.push(Number(filters.rating_min));
  }

  // Search relevance integration (Phase 4.1.3 & 4.2)
  const searchNorm = filters.search ? normalizeSearchQuery(filters.search) : null;
  const isSearchActive = Boolean(searchNorm && searchNorm.normalizedQuery);
  let searchExpressions = null;

  if (isSearchActive) {
    searchExpressions = buildSearchRankingExpressions(searchNorm);
    conditions.push(searchExpressions.whereSql);
    params.push(...searchExpressions.whereParams);
  }

  const whereClause = conditions.join(' AND ');

  let orderBy;
  if (isSearchActive) {
    if (filters.sort === 'newest') {
      orderBy = 'ORDER BY relevance_score DESC, co.published_at DESC, co.id DESC';
    } else if (filters.sort === 'popular') {
      orderBy = 'ORDER BY relevance_score DESC, co.total_views DESC, co.enrollment_count DESC, co.id DESC';
    } else if (filters.sort === 'price_asc') {
      orderBy = 'ORDER BY relevance_score DESC, COALESCE(co.offer_price, co.price) ASC, co.id DESC';
    } else if (filters.sort === 'price_desc') {
      orderBy = 'ORDER BY relevance_score DESC, COALESCE(co.offer_price, co.price) DESC, co.id DESC';
    } else if (filters.sort === 'rating') {
      orderBy = 'ORDER BY relevance_score DESC, co.rating_avg DESC, co.rating_count DESC, co.id DESC';
    } else if (filters.sort === 'name') {
      orderBy = 'ORDER BY relevance_score DESC, co.course_name ASC, co.id DESC';
    } else {
      // Default or 'relevance'
      orderBy = 'ORDER BY relevance_score DESC, co.enrollment_count DESC, co.published_at DESC, co.id DESC';
    }
  } else {
    // Inactive search browsing: preserve existing sorting exactly
    orderBy = 'ORDER BY co.published_at DESC';
    if (filters.sort === 'popular') orderBy = 'ORDER BY co.total_views DESC, co.enrollment_count DESC';
    if (filters.sort === 'price_asc') orderBy = 'ORDER BY COALESCE(co.offer_price, co.price) ASC';
    if (filters.sort === 'price_desc') orderBy = 'ORDER BY COALESCE(co.offer_price, co.price) DESC';
    if (filters.sort === 'rating') orderBy = 'ORDER BY co.rating_avg DESC, co.rating_count DESC';
    if (filters.sort === 'name') orderBy = 'ORDER BY co.course_name ASC';
  }

  const limit = filters.limit ? Math.min(Math.max(Number(filters.limit), 1), 100) : 12;
  const page = filters.page ? Math.max(Number(filters.page), 1) : 1;
  const offset = (page - 1) * limit;

  const countSql = `SELECT COUNT(*) AS total 
     FROM courses co
     JOIN categories c ON c.id = co.category_id
     JOIN subcategories sc ON sc.id = co.subcategory_id
     WHERE ${whereClause}`;
  const countParams = [...params];

  const hasUser = Number.isInteger(Number(userId)) && Number(userId) > 0;
  const uid = hasUser ? Number(userId) : null;
  const relevanceSelect = isSearchActive ? `${searchExpressions.caseSql} AS relevance_score,` : '';
  const courseParams = [
    ...(isSearchActive ? searchExpressions.caseParams : []),
    ...(hasUser ? [uid, uid] : []),
    ...params,
    limit,
    offset,
  ];

  const courseSql = `
    SELECT 
      co.id, co.course_name, co.slug, co.short_description, co.thumbnail_url, co.alt_text,
      co.course_level, co.language, co.mode, co.duration_hours, co.duration_days, co.total_lessons,
      co.price, co.offer_price, co.is_free, co.currency, co.is_featured, co.is_new, co.is_trending,
      co.rating_avg, co.rating_count, co.total_views, co.enrollment_count,
      c.name AS category_name, c.slug AS category_slug,
      sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      ins.id AS instructor_id, ins.name AS instructor_name, ins.photo_url AS instructor_photo_url,
      cds.demo_enabled,
      ${relevanceSelect}
      (SELECT MIN(cb.start_date) FROM course_batches cb WHERE cb.course_id = co.id AND cb.start_date >= CURDATE() AND cb.status = 'open') AS next_batch_start,
      (SELECT SUM(cb.seats_available) FROM course_batches cb WHERE cb.course_id = co.id AND cb.start_date >= CURDATE() AND cb.status = 'open') AS total_seats_available,
      ${hasUser ? 'EXISTS(SELECT 1 FROM wishlists w WHERE w.course_id = co.id AND w.user_id = ?)' : '0'} AS is_wishlisted,
      ${hasUser ? "EXISTS(SELECT 1 FROM course_enrollments ce WHERE ce.course_id = co.id AND ce.user_id = ? AND ce.enrollment_status IN ('active', 'completed'))" : '0'} AS is_enrolled
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_demo_settings cds ON cds.course_id = co.id
    WHERE ${whereClause}
    ${orderBy}
    LIMIT ? OFFSET ?
  `;

  return {
    whereClause,
    orderBy,
    countSql,
    countParams,
    courseSql,
    courseParams,
    limit,
    page,
    offset,
    isSearchActive,
    searchNorm,
    searchExpressions,
  };
}

export async function findPublishedCourses(filters = {}, userId = null) {
  const pool = getPool();
  const queryData = buildPublishedCoursesQuery(filters, userId);

  const [countRows] = await pool.query(queryData.countSql, queryData.countParams);
  const total = Number(countRows[0]?.total || 0);

  const [courseRows] = await pool.query(queryData.courseSql, queryData.courseParams);
  const activeOffersMap = await fetchActiveOffersByCourseIds(courseRows.map(c => c.id), pool);

  const courses = courseRows.map(c => {
    const normalizedPricing = normalizeCoursePricing({
      price: c.price,
      offer_price: c.offer_price,
      is_free: c.is_free,
      currency: c.currency,
      activeOffer: activeOffersMap.get(Number(c.id)) || null,
      courseId: c.id,
    });
    const ratingAvg = Number(c.rating_avg || 0);
    const ratingCount = Number(c.rating_count || 0);
    const isFeatured = Boolean(c.is_featured);
    const isNew = Boolean(c.is_new);
    const isTrending = Boolean(c.is_trending);
    const isWishlisted = Boolean(c.is_wishlisted);
    const isEnrolled = Boolean(c.is_enrolled);

    return {
      id: Number(c.id),
      course_name: c.course_name,
      slug: c.slug,
      url: `/courses/${c.category_slug}/${c.subcategory_slug}/${c.slug}`,
      short_description: c.short_description,
      thumbnail_url: c.thumbnail_url,
      alt_text: c.alt_text,
      category: {
        name: c.category_name,
        slug: c.category_slug,
      },
      subcategory: {
        name: c.subcategory_name,
        slug: c.subcategory_slug,
      },
      category_name: c.category_name,
      category_slug: c.category_slug,
      subcategory_name: c.subcategory_name,
      subcategory_slug: c.subcategory_slug,
      course_level: c.course_level,
      language: c.language,
      mode: c.mode,
      duration_hours: Number(c.duration_hours),
      duration_days: normalizeDurationDays(c.duration_days),
      total_lessons: Number(c.total_lessons),
      instructor: c.instructor_id ? {
        id: Number(c.instructor_id),
        name: c.instructor_name,
        photo_url: c.instructor_photo_url,
      } : null,
      // Canonical flat pricing fields used across frontend cards
      price: normalizedPricing.price,
      offer_price: normalizedPricing.offer_price,
      is_free: normalizedPricing.is_free,
      has_offer: normalizedPricing.offer_active,
      discount_percentage: normalizedPricing.discount_percentage,
      currency: normalizedPricing.currency,
      pricing_status: normalizedPricing.pricing_status,
      // Nested pricing object preserved for API compatibility
      pricing: {
        price: normalizedPricing.price,
        offer_price: normalizedPricing.offer_price,
        selling_price: normalizedPricing.selling_price,
        discount_percentage: normalizedPricing.discount_percentage,
        offer_active: normalizedPricing.offer_active,
        is_free: normalizedPricing.is_free,
        currency: normalizedPricing.currency,
        pricing_status: normalizedPricing.pricing_status,
      },
      rating_avg: ratingAvg,
      rating_count: ratingCount,
      rating: {
        average: ratingAvg,
        count: ratingCount,
      },
      is_featured: isFeatured,
      is_new: isNew,
      is_trending: isTrending,
      badges: {
        is_featured: isFeatured,
        is_new: isNew,
        is_trending: isTrending,
      },
      demo_enabled: Boolean(c.demo_enabled),
      seats_available: Number(c.total_seats_available || 0),
      next_batch_start: c.next_batch_start || null,
      stats: {
        total_views: Number(c.total_views || 0),
        enrollment_count: Number(c.enrollment_count || 0),
      },
      is_wishlisted: isWishlisted,
      is_enrolled: isEnrolled,
      user_state: {
        wishlisted: isWishlisted,
        enrolled: isEnrolled,
      },
    };
  });

  return {
    courses,
    total,
    page: queryData.page,
    limit: queryData.limit,
    totalPages: Math.ceil(total / queryData.limit) || 1,
  };
}

export async function findCourseBySlug(slug, userId = null) {
  const pool = getPool();

  // 1. Check if slug was modified and exists in slug history (301 redirect check)
  const [historyRows] = await pool.query(`
    SELECT c.slug AS current_slug
    FROM course_slug_history csh
    JOIN courses c ON c.id = csh.course_id
    WHERE (csh.old_slug = ? OR csh.old_slug = ?)
      AND c.deleted_at IS NULL AND c.status = 'published'
    LIMIT 1
  `, [slug, `/courses/${slug}`]);

  if (historyRows.length > 0) {
    return {
      redirected: true,
      newSlug: historyRows[0].current_slug,
    };
  }

  const hasUser = Number.isInteger(Number(userId)) && Number(userId) > 0;
  const uid = hasUser ? Number(userId) : null;
  const slugParams = hasUser ? [uid, uid, uid, slug] : [slug];

  // 2. Fetch main course record with category, subcategory, instructor, seo, demo, eligibility, benefits, enrollment_settings
  const [rows] = await pool.query(`
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description, co.description,
      co.category_id, co.subcategory_id, co.instructor_id,
      co.course_level, co.language, co.mode, co.duration_hours, co.duration_days,
      co.total_modules, co.total_lessons, co.thumbnail_url, co.banner_url,
      co.intro_video_url, co.demo_video_url, co.alt_text, co.brochure_url, co.syllabus_url,
      co.gallery_images, co.price, co.offer_price, co.currency, co.tax_inclusive,
      co.gst_percentage, co.is_free, co.refund_policy, co.refund_days,
      co.is_featured, co.is_new, co.is_trending, co.display_order, co.status,
      co.total_views, co.unique_visitors, co.enquiry_count, co.demo_request_count,
      co.wishlist_count, co.share_count, co.enrollment_count, co.rating_avg, co.rating_count,
      co.whatsapp_contact_id, co.whatsapp_enabled,
      co.published_at, co.created_at, co.updated_at,
      c.id AS cat_id, c.name AS cat_name, c.slug AS cat_slug, c.status AS cat_status,
      sc.id AS sub_id, sc.name AS sub_name, sc.slug AS sub_slug, sc.status AS sub_status,
      ins.id AS ins_id, ins.name AS ins_name, ins.designation AS ins_designation,
      ins.experience_years AS ins_experience_years, ins.bio AS ins_bio, ins.photo_url AS ins_photo_url,
      seo.seo_title, seo.seo_description, seo.focus_keyword, seo.canonical_url,
      seo.og_title, seo.og_description, seo.og_image_url, seo.robots_directive,
      seo.schema_type, seo.schema_markup,
      cds.demo_enabled, cds.demo_request_enabled, cds.demo_type, cds.demo_duration_minutes,
      cds.demo_schedule, cds.time_slots, cds.accepting_requests, cds.request_start_at,
      cds.request_end_at, cds.max_requests_per_slot, cds.allowed_demo_types, cds.meeting_platform,
      cds.requires_approval, cds.form_title, cds.submit_button_text, cds.success_message,
      cds.form_fields, cds.custom_questions AS demo_custom_questions, cds.honeypot_enabled,
      cer.eligibility_enabled, cer.minimum_qualification, cer.minimum_percentage,
      cer.eligible_streams, cer.minimum_age, cer.maximum_age, cer.required_skills,
      cer.experience_required, cer.custom_questions AS eligibility_custom_questions, cer.disclaimer,
      cb.certificate_enabled, cb.certificate_type, cb.career_support_enabled, cb.mock_interviews,
      cb.resume_support, cb.placement_assistance, cb.internship_support, cb.project_count,
      cb.lifetime_access, cb.access_duration_days,
      ces.enrollment_limit, ces.enrollment_start_at, ces.enrollment_end_at, ces.drip_content_enabled,
      ${hasUser ? 'EXISTS(SELECT 1 FROM wishlists w WHERE w.course_id = co.id AND w.user_id = ?)' : '0'} AS is_wishlisted,
      ${hasUser ? "EXISTS(SELECT 1 FROM course_enrollments ce WHERE ce.course_id = co.id AND ce.user_id = ? AND ce.enrollment_status IN ('active', 'completed'))" : '0'} AS is_enrolled,
      ${hasUser ? 'EXISTS(SELECT 1 FROM demo_requests dr WHERE dr.course_id = co.id AND dr.user_id = ? AND dr.deleted_at IS NULL)' : '0'} AS has_demo_request
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_seo seo ON seo.course_id = co.id
    LEFT JOIN course_demo_settings cds ON cds.course_id = co.id
    LEFT JOIN course_eligibility_rules cer ON cer.course_id = co.id
    LEFT JOIN course_benefits cb ON cb.course_id = co.id
    LEFT JOIN course_enrollment_settings ces ON ces.course_id = co.id
    WHERE co.slug = ?
      AND co.status = 'published' AND co.deleted_at IS NULL
      AND c.status = 'active' AND c.deleted_at IS NULL
      AND sc.status = 'active' AND sc.deleted_at IS NULL
  `, slugParams);

  if (rows.length === 0) {
    return null;
  }

  const course = rows[0];
  const courseId = course.id;

  // 3. Fetch tags
  const [tagsRows] = await pool.query(
    'SELECT tag FROM course_tags WHERE course_id = ?',
    [courseId]
  );
  const tags = tagsRows.map(t => t.tag);

  // 4. Fetch learning points
  const [pointsRows] = await pool.query(
    'SELECT point_type, text FROM course_points WHERE course_id = ? ORDER BY display_order ASC, id ASC',
    [courseId]
  );
  const whatYouWillLearn = pointsRows.filter(p => p.point_type === 'learn').map(p => p.text);
  const toolsCovered = pointsRows.filter(p => p.point_type === 'tool').map(p => p.text);
  const prerequisites = pointsRows.filter(p => p.point_type === 'prerequisite').map(p => p.text);

  // 5. Fetch FAQs
  const [faqsRows] = await pool.query(
    'SELECT id, question, answer, display_order FROM course_faqs WHERE course_id = ? ORDER BY display_order ASC',
    [courseId]
  );

  // 6. Fetch testimonials
  const [testimonialsRows] = await pool.query(
    'SELECT id, name, text, video_url, photo_url FROM course_testimonials WHERE course_id = ? AND is_active = TRUE',
    [courseId]
  );

  // 7. Fetch curriculum (modules and lessons)
  const [modulesRows] = await pool.query(
    'SELECT id, title, description, display_order FROM course_modules WHERE course_id = ? AND is_published = TRUE ORDER BY display_order ASC',
    [courseId]
  );

  let curriculum = [];
  if (modulesRows.length > 0) {
    const modIds = modulesRows.map(m => m.id);
    const modPlaceholders = modIds.map(() => '?').join(',');
    const isEnrolled = Boolean(course.is_enrolled);
    const [lessonsRows] = await pool.query(`
      SELECT id, module_id, title, description, lesson_type, content_url, duration_seconds, is_preview, display_order
      FROM course_lessons
      WHERE module_id IN (${modPlaceholders}) AND is_published = TRUE
      ORDER BY display_order ASC
    `, modIds);

    const lessonsMap = new Map();
    for (const l of lessonsRows) {
      if (!lessonsMap.has(l.module_id)) lessonsMap.set(l.module_id, []);
      const isPreview = Boolean(l.is_preview);
      lessonsMap.get(l.module_id).push({
        lesson_id: Number(l.id),
        title: l.title,
        lesson_type: l.lesson_type,
        duration_seconds: Number(l.duration_seconds || 0),
        is_preview: isPreview,
        content_url: (isPreview || isEnrolled) ? l.content_url : null,
      });
    }

    curriculum = modulesRows.map(m => ({
      module_id: Number(m.id),
      title: m.title,
      display_order: Number(m.display_order),
      lessons: lessonsMap.get(m.id) || [],
    }));
  }

  // 8. Fetch upcoming batches
  const [batchesRows] = await pool.query(`
    SELECT id, batch_name, start_date, class_days, class_timing, seats_available
    FROM course_batches
    WHERE course_id = ? AND start_date >= CURDATE() AND status = 'open'
    ORDER BY start_date ASC
  `, [courseId]);

  // 9. Fetch active offers & installment plans
  const [offerRows] = await pool.query(`
    SELECT id, offer_name, discount_type, discount_value, coupon_code, starts_at, ends_at, is_active
    FROM course_offers
    WHERE course_id = ? AND is_active = 1
      AND starts_at <= NOW() AND ends_at >= NOW()
      AND (usage_limit IS NULL OR usage_count < usage_limit)
    ORDER BY discount_value DESC
    LIMIT 1
  `, [courseId]);
  const activeOffer = offerRows.length > 0 ? offerRows[0] : null;

  const [installmentRows] = await pool.query(`
    SELECT id, plan_name, installment_count, installment_amount, interval_days
    FROM course_installment_plans
    WHERE course_id = ? AND is_active = 1
    ORDER BY installment_count ASC
  `, [courseId]);

  // 10. Normalized pricing calculation
  const normalizedPricing = normalizeCoursePricing({
    price: course.price,
    offer_price: course.offer_price,
    is_free: course.is_free,
    currency: course.currency,
    activeOffer,
    courseId: course.id,
  });

  // Resolve active WhatsApp contact
  let whatsappInfo = { available: false };
  if (Boolean(course.whatsapp_enabled)) {
    let contact = null;
    if (course.whatsapp_contact_id) {
      const [waRows] = await pool.query(
        'SELECT * FROM whatsapp_contacts WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1',
        [course.whatsapp_contact_id]
      );
      if (waRows.length > 0) {
        contact = waRows[0];
      }
    }

    if (!contact) {
      const [defRows] = await pool.query(
        'SELECT * FROM whatsapp_contacts WHERE is_default = 1 AND is_active = 1 AND deleted_at IS NULL LIMIT 1'
      );
      if (defRows.length > 0) {
        contact = defRows[0];
      }
    }

    if (contact) {
      const message = interpolateWhatsAppMessage(
        contact.custom_message_template || DEFAULT_MESSAGE_TEMPLATE,
        {
          courseName: course.course_name,
          courseCode: course.course_code,
          courseUrl: buildCourseUrl(course.slug),
        }
      );
      const clickToChatUrl = buildClickToChatUrl(contact.normalized_phone, message);
      whatsappInfo = {
        available: true,
        display_name: contact.display_name,
        department: contact.department,
        click_to_chat_url: clickToChatUrl,
        prefilled_message: message,
      };
    }
  }

  // Format full response adhering to Section 9.2
  return {
    basic: {
      id: Number(course.id),
      course_code: course.course_code,
      course_name: course.course_name,
      slug: course.slug,
      short_description: course.short_description,
      description: course.description,
      category: {
        id: Number(course.cat_id),
        name: course.cat_name,
        slug: course.cat_slug,
      },
      subcategory: {
        id: Number(course.sub_id),
        name: course.sub_name,
        slug: course.sub_slug,
      },
      tags,
      course_level: course.course_level,
      language: course.language,
      mode: course.mode,
      duration_hours: Number(course.duration_hours),
      duration_days: normalizeDurationDays(course.duration_days),
      total_modules: Number(course.total_modules),
      total_lessons: Number(course.total_lessons),
      status: course.status,
      badges: {
        is_featured: Boolean(course.is_featured),
        is_new: Boolean(course.is_new),
        is_trending: Boolean(course.is_trending),
      },
    },
    url: `/courses/${course.cat_slug}/${course.sub_slug}/${course.slug}`,
    breadcrumbs: [
      { label: 'Home', url: '/' },
      { label: course.cat_name, url: `/courses/${course.cat_slug}` },
      { label: course.sub_name, url: `/courses/${course.cat_slug}/${course.sub_slug}` },
      { label: course.course_name, url: `/courses/${course.cat_slug}/${course.sub_slug}/${course.slug}` },
    ],
    media: {
      thumbnail_url: course.thumbnail_url,
      banner_url: course.banner_url,
      gallery_images: typeof course.gallery_images === 'string' ? JSON.parse(course.gallery_images) : (course.gallery_images || []),
      intro_video_url: course.intro_video_url,
      demo_video_url: course.demo_video_url,
      alt_text: course.alt_text,
    },
    instructor: course.ins_id ? {
      id: Number(course.ins_id),
      name: course.ins_name,
      designation: course.ins_designation,
      experience_years: course.ins_experience_years !== null ? Number(course.ins_experience_years) : null,
      bio: course.ins_bio,
      photo_url: course.ins_photo_url,
    } : null,
    pricing: {
      price: normalizedPricing.price,
      offer_price: normalizedPricing.offer_price,
      selling_price: normalizedPricing.selling_price,
      discount_percentage: normalizedPricing.discount_percentage,
      offer_active: normalizedPricing.offer_active,
      currency: normalizedPricing.currency,
      pricing_status: normalizedPricing.pricing_status,
      tax_inclusive: Boolean(course.tax_inclusive),
      gst_percentage: Number(course.gst_percentage),
      is_free: normalizedPricing.is_free,
      offer: activeOffer ? {
        offer_name: activeOffer.offer_name,
        discount_type: activeOffer.discount_type,
        discount_value: Number(activeOffer.discount_value),
        coupon_code: activeOffer.coupon_code,
        starts_at: activeOffer.starts_at,
        ends_at: activeOffer.ends_at,
        is_active: Boolean(activeOffer.is_active),
      } : null,
      installment: {
        enabled: installmentRows.length > 0,
        plans: installmentRows.map(p => ({
          plan_name: p.plan_name,
          installment_count: Number(p.installment_count),
          installment_amount: Number(p.installment_amount),
          interval_days: Number(p.interval_days),
        })),
      },
      refund_policy: course.refund_policy,
      refund_days: Number(course.refund_days || 0),
    },
    demo: {
      demo_enabled: Boolean(course.demo_enabled),
      demo_request_enabled: Boolean(course.demo_request_enabled),
      demo_type: course.demo_type || 'live_interactive',
      demo_duration_minutes: Number(course.demo_duration_minutes || 45),
      booking: {
        accepting_requests: Boolean(course.accepting_requests ?? true),
        meeting_platform: course.meeting_platform || 'Google Meet',
        requires_approval: Boolean(course.requires_approval),
      },
      stats: {
        demo_request_count: Number(course.demo_request_count || 0),
      },
    },
    eligibility: {
      eligibility_enabled: Boolean(course.eligibility_enabled),
      minimum_qualification: course.minimum_qualification,
      minimum_percentage: course.minimum_percentage !== null ? Number(course.minimum_percentage) : null,
      experience_required: Boolean(course.experience_required),
      disclaimer: course.disclaimer,
    },
    files: {
      brochure_url: course.brochure_url,
      syllabus_url: course.syllabus_url,
    },
    curriculum,
    learning: {
      what_you_will_learn: whatYouWillLearn,
      tools_covered: toolsCovered,
      prerequisites,
    },
    enrollment: {
      enrollment_limit: course.enrollment_limit ? Number(course.enrollment_limit) : null,
      access_duration_days: course.access_duration_days ? Number(course.access_duration_days) : null,
      lifetime_access: Boolean(course.lifetime_access),
    },
    batches: batchesRows.map(b => ({
      batch_id: Number(b.id),
      batch_name: b.batch_name,
      start_date: b.start_date,
      class_days: b.class_days,
      class_timing: b.class_timing,
      seats_available: Number(b.seats_available),
    })),
    benefits: {
      certificate_enabled: Boolean(course.certificate_enabled),
      certificate_type: course.certificate_type,
      career_support_enabled: Boolean(course.career_support_enabled),
      mock_interviews: Boolean(course.mock_interviews),
      resume_support: Boolean(course.resume_support),
      placement_assistance: Boolean(course.placement_assistance),
      internship_support: Boolean(course.internship_support),
      project_count: Number(course.project_count || 0),
    },
    social_proof: {
      reviews_summary: {
        average_rating: Number(course.rating_avg || 0),
        review_count: Number(course.rating_count || 0),
      },
      faqs: faqsRows.map(f => ({
        id: Number(f.id),
        question: f.question,
        answer: f.answer,
      })),
      testimonials: testimonialsRows.map(t => ({
        id: Number(t.id),
        name: t.name,
        text: t.text,
        video_url: t.video_url,
        photo_url: t.photo_url,
      })),
    },
    stats: {
      total_views: Number(course.total_views || 0),
      unique_visitors: Number(course.unique_visitors || 0),
      enquiry_count: Number(course.enquiry_count || 0),
      demo_request_count: Number(course.demo_request_count || 0),
      wishlist_count: Number(course.wishlist_count || 0),
      share_count: Number(course.share_count || 0),
      enrollment_count: Number(course.enrollment_count || 0),
    },
    seo: {
      seo_title: course.seo_title,
      seo_description: course.seo_description,
      focus_keyword: course.focus_keyword,
      canonical_url: course.canonical_url || `/courses/${course.cat_slug}/${course.sub_slug}/${course.slug}`,
      og_title: course.og_title || course.course_name,
      og_description: course.og_description || course.short_description,
      og_image_url: course.og_image_url || course.thumbnail_url,
      robots_directive: course.robots_directive || 'index, follow',
      schema_type: course.schema_type || 'Course',
    },
    whatsapp: whatsappInfo,
    user_state: {
      wishlisted: Boolean(course.is_wishlisted),
      is_wishlisted: Boolean(course.is_wishlisted),
      enrolled: Boolean(course.is_enrolled),
      is_enrolled: Boolean(course.is_enrolled),
      demo_requested: Boolean(course.has_demo_request),
      has_demo_request: Boolean(course.has_demo_request),
    },
    times: {
      published_at: course.published_at,
      updated_at: course.updated_at,
    },
  };
}

export async function findCourseReviews(courseId, { page = 1, limit = 10, sort = 'newest' }) {
  const pool = getPool();
  const offset = (page - 1) * limit;

  let orderBy = 'ORDER BY cr.created_at DESC';
  if (sort === 'rating_high') orderBy = 'ORDER BY cr.rating DESC, cr.created_at DESC';
  if (sort === 'rating_low') orderBy = 'ORDER BY cr.rating ASC, cr.created_at DESC';

  const [countRows] = await pool.query(`
    SELECT COUNT(*) AS total 
    FROM course_reviews cr
    WHERE cr.course_id = ? AND cr.moderation_status = 'approved'
  `, [courseId]);
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await pool.query(`
    SELECT 
      cr.id, cr.rating, cr.title, cr.text, cr.created_at,
      u.name AS user_name, u.avatar_url
    FROM course_reviews cr
    JOIN users u ON u.id = cr.user_id
    WHERE cr.course_id = ? AND cr.moderation_status = 'approved'
    ${orderBy}
    LIMIT ? OFFSET ?
  `, [courseId, limit, offset]);

  return {
    reviews: rows.map(r => ({
      id: Number(r.id),
      user_name: r.user_name,
      avatar_url: r.avatar_url,
      rating: Number(r.rating),
      title: r.title,
      text: r.text,
      created_at: r.created_at,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export function buildCourseSearchQuery({ q, limit = 10, userId = null }) {
  const norm = normalizeSearchQuery(q);
  const searchLimit = Number.isInteger(Number(limit)) && Number(limit) > 0 ? Number(limit) : 10;

  if (!norm.normalizedQuery) {
    return {
      sql: '',
      params: [],
      searchLimit,
      tokens: [],
      cleanQ: '',
      normalized: norm,
    };
  }

  const ranking = buildSearchRankingExpressions(norm);
  const hasUser = Number.isInteger(Number(userId)) && Number(userId) > 0;
  const uid = hasUser ? Number(userId) : null;

  const sql = `
      SELECT 
        co.id, co.course_name, co.slug, co.short_description, co.thumbnail_url, co.alt_text,
        co.course_level, co.language, co.mode, co.duration_hours, co.duration_days, co.total_lessons,
        co.price, co.offer_price, co.is_free, co.currency,
        co.rating_avg, co.rating_count, co.is_featured, co.is_new, co.is_trending,
        c.name AS category_name, c.slug AS category_slug,
        sc.name AS subcategory_name, sc.slug AS subcategory_slug,
        ins.id AS instructor_id, ins.name AS instructor_name, ins.photo_url AS instructor_photo_url,
        ${hasUser ? 'EXISTS(SELECT 1 FROM wishlists w WHERE w.course_id = co.id AND w.user_id = ?)' : '0'} AS is_wishlisted,
        ${hasUser ? "EXISTS(SELECT 1 FROM course_enrollments ce WHERE ce.course_id = co.id AND ce.user_id = ? AND ce.enrollment_status IN ('active', 'completed'))" : '0'} AS is_enrolled,
        ${ranking.caseSql} AS relevance_score
      FROM courses co
      JOIN categories c ON c.id = co.category_id
      JOIN subcategories sc ON sc.id = co.subcategory_id
      LEFT JOIN instructors ins ON ins.id = co.instructor_id
      WHERE ${ranking.whereSql}
        AND co.status = 'published' AND co.deleted_at IS NULL
        AND c.status = 'active' AND c.deleted_at IS NULL
        AND sc.status = 'active' AND sc.deleted_at IS NULL
      ORDER BY 
        relevance_score DESC,
        co.enrollment_count DESC,
        co.published_at DESC,
        co.id DESC
      LIMIT ?
  `.trim();

  const params = [...(hasUser ? [uid, uid] : []), ...ranking.caseParams, ...ranking.whereParams, searchLimit];

  return {
    sql,
    params,
    searchLimit,
    tokens: ranking.tokens,
    cleanQ: norm.normalizedQuery,
    normalized: norm,
  };
}

export async function searchCatalog({ q, type = 'all', limit = 10 }, userId = null) {
  const pool = getPool();
  const norm = normalizeSearchQuery(q);
  const searchLimit = Number.isInteger(Number(limit)) && Number(limit) > 0 ? Number(limit) : 10;
  const result = {
    courses: [],
    categories: [],
    subcategories: [],
  };

  if (!norm.normalizedQuery) {
    return result;
  }

  // Search courses
  if (type === 'all' || type === 'course') {
    const queryData = buildCourseSearchQuery({ q: norm.normalizedQuery, limit: searchLimit, userId });
    const [courses] = await pool.query(queryData.sql, queryData.params);
    const activeOffersMap = await fetchActiveOffersByCourseIds(courses.map(c => c.id), pool);

    result.courses = courses.map(c => {
      const normalizedPricing = normalizeCoursePricing({
        price: c.price,
        offer_price: c.offer_price,
        is_free: c.is_free,
        currency: c.currency,
        activeOffer: activeOffersMap.get(Number(c.id)) || null,
        courseId: c.id,
      });
      const ratingAvg = Number(c.rating_avg || 0);
      const ratingCount = Number(c.rating_count || 0);
      const isWishlisted = Boolean(c.is_wishlisted);
      const isEnrolled = Boolean(c.is_enrolled);

      return {
        id: Number(c.id),
        name: c.course_name,
        course_name: c.course_name,
        slug: c.slug,
        url: `/courses/${c.category_slug}/${c.subcategory_slug}/${c.slug}`,
        short_description: c.short_description,
        thumbnail_url: c.thumbnail_url,
        alt_text: c.alt_text,
        category: {
          name: c.category_name,
          slug: c.category_slug,
        },
        subcategory: {
          name: c.subcategory_name,
          slug: c.subcategory_slug,
        },
        category_name: c.category_name,
        category_slug: c.category_slug,
        subcategory_name: c.subcategory_name,
        subcategory_slug: c.subcategory_slug,
        instructor: c.instructor_id ? {
          id: Number(c.instructor_id),
          name: c.instructor_name,
          photo_url: c.instructor_photo_url,
        } : null,
        course_level: c.course_level,
        language: c.language,
        mode: c.mode,
        duration_hours: Number(c.duration_hours || 0),
        duration_days: normalizeDurationDays(c.duration_days),
        total_lessons: Number(c.total_lessons || 0),
        price: normalizedPricing.price,
        offer_price: normalizedPricing.offer_price,
        is_free: normalizedPricing.is_free,
        has_offer: normalizedPricing.offer_active,
        discount_percentage: normalizedPricing.discount_percentage,
        currency: normalizedPricing.currency,
        pricing_status: normalizedPricing.pricing_status,
        pricing: {
          price: normalizedPricing.price,
          offer_price: normalizedPricing.offer_price,
          selling_price: normalizedPricing.selling_price,
          discount_percentage: normalizedPricing.discount_percentage,
          offer_active: normalizedPricing.offer_active,
          is_free: normalizedPricing.is_free,
          currency: normalizedPricing.currency,
          pricing_status: normalizedPricing.pricing_status,
        },
        rating_avg: ratingAvg,
        rating_count: ratingCount,
        rating: {
          average: ratingAvg,
          count: ratingCount,
        },
        is_featured: Boolean(c.is_featured),
        is_new: Boolean(c.is_new),
        is_trending: Boolean(c.is_trending),
        is_wishlisted: isWishlisted,
        is_enrolled: isEnrolled,
        user_state: {
          wishlisted: isWishlisted,
          enrolled: isEnrolled,
        },
      };
    });
  }

  // Search categories
  if (type === 'all' || type === 'category') {
    let catSql;
    let catParams;
    if (norm.isSingleChar) {
      catSql = `
        SELECT id, name, slug, icon_url
        FROM categories
        WHERE (LOWER(name) = ? OR LOWER(slug) = ?)
          AND status = 'active' AND deleted_at IS NULL
        ORDER BY id ASC
        LIMIT ?
      `;
      catParams = [norm.normalizedQuery, norm.normalizedQuery, searchLimit];
    } else {
      const searchTerm = `%${norm.normalizedQuery}%`;
      catSql = `
        SELECT id, name, slug, icon_url
        FROM categories
        WHERE (LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(slug) LIKE ?)
          AND status = 'active' AND deleted_at IS NULL
        ORDER BY id ASC
        LIMIT ?
      `;
      catParams = [searchTerm, searchTerm, searchTerm, searchLimit];
    }
    const [categories] = await pool.query(catSql, catParams);

    result.categories = categories.map(c => ({
      id: Number(c.id),
      name: c.name,
      slug: c.slug,
      url: `/courses/${c.slug}`,
      icon_url: c.icon_url,
    }));
  }

  // Search subcategories
  if (type === 'all' || type === 'subcategory') {
    let subSql;
    let subParams;
    if (norm.isSingleChar) {
      subSql = `
        SELECT sc.id, sc.name, sc.slug, sc.image_url, c.slug AS category_slug
        FROM subcategories sc
        JOIN categories c ON c.id = sc.category_id
        WHERE (LOWER(sc.name) = ? OR LOWER(sc.slug) = ?)
          AND sc.status = 'active' AND sc.deleted_at IS NULL
          AND c.status = 'active' AND c.deleted_at IS NULL
        ORDER BY sc.id ASC
        LIMIT ?
      `;
      subParams = [norm.normalizedQuery, norm.normalizedQuery, searchLimit];
    } else {
      const searchTerm = `%${norm.normalizedQuery}%`;
      subSql = `
        SELECT sc.id, sc.name, sc.slug, sc.image_url, c.slug AS category_slug
        FROM subcategories sc
        JOIN categories c ON c.id = sc.category_id
        WHERE (LOWER(sc.name) LIKE ? OR LOWER(sc.description) LIKE ? OR LOWER(sc.slug) LIKE ?)
          AND sc.status = 'active' AND sc.deleted_at IS NULL
          AND c.status = 'active' AND c.deleted_at IS NULL
        ORDER BY sc.id ASC
        LIMIT ?
      `;
      subParams = [searchTerm, searchTerm, searchTerm, searchLimit];
    }
    const [subcategories] = await pool.query(subSql, subParams);

    result.subcategories = subcategories.map(sc => ({
      id: Number(sc.id),
      name: sc.name,
      slug: sc.slug,
      url: `/courses/${sc.category_slug}/${sc.slug}`,
      image_url: sc.image_url,
    }));
  }

  return result;
}

export async function findCoursesAdmin(filters = {}) {
  const pool = getPool();
  const conditions = ['co.deleted_at IS NULL'];
  const params = [];

  if (filters.status) {
    conditions.push('co.status = ?');
    params.push(filters.status);
  }

  if (filters.category_id) {
    conditions.push('co.category_id = ?');
    params.push(Number(filters.category_id));
  }

  if (filters.subcategory_id) {
    conditions.push('co.subcategory_id = ?');
    params.push(Number(filters.subcategory_id));
  }

  if (filters.instructor_id) {
    conditions.push('co.instructor_id = ?');
    params.push(Number(filters.instructor_id));
  }

  if (filters.is_featured !== undefined) {
    conditions.push('co.is_featured = ?');
    params.push(filters.is_featured === 'true' || filters.is_featured === true ? 1 : 0);
  }

  if (filters.created_from) {
    conditions.push('co.created_at >= ?');
    params.push(filters.created_from);
  }

  if (filters.created_to) {
    conditions.push('co.created_at <= ?');
    params.push(filters.created_to);
  }

  if (filters.search) {
    conditions.push('(co.course_name LIKE ? OR co.course_code LIKE ? OR co.slug LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term);
  }

  const whereClause = conditions.join(' AND ');

  let orderBy = 'ORDER BY co.created_at DESC';
  if (filters.sort === 'name') orderBy = 'ORDER BY co.course_name ASC';
  if (filters.sort === 'popular') orderBy = 'ORDER BY co.total_views DESC';
  if (filters.sort === 'price_asc') orderBy = 'ORDER BY co.price ASC';
  if (filters.sort === 'price_desc') orderBy = 'ORDER BY co.price DESC';

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM courses co WHERE ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const limit = filters.limit ? Math.min(Math.max(Number(filters.limit), 1), 100) : 20;
  const page = filters.page ? Math.max(Number(filters.page), 1) : 1;
  const offset = (page - 1) * limit;

  const [rows] = await pool.query(`
    SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.status,
      co.duration_hours, co.duration_days, co.instructor_id,
      COALESCE(
        ins.name,
        (SELECT i1.name
         FROM course_instructors ci1
         JOIN instructors i1 ON i1.id = ci1.instructor_id
         WHERE ci1.course_id = co.id AND ci1.is_primary = 1
         LIMIT 1)
      ) AS instructor_name,
      co.price, co.offer_price, co.total_views, co.demo_request_count,
      co.enrollment_count, co.rating_avg, co.updated_at,
      c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
      sc.id AS subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug
    FROM courses co
    LEFT JOIN categories c ON c.id = co.category_id
    LEFT JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    WHERE ${whereClause}
    ${orderBy}
    LIMIT ? OFFSET ?
  `, [...params, limit, offset]);

  return {
    courses: rows.map(r => ({
      id: Number(r.id),
      course_code: r.course_code,
      course_name: r.course_name,
      slug: r.slug,
      status: r.status,
      duration_hours: Number(r.duration_hours || 0),
      duration_days: normalizeDurationDays(r.duration_days),
      instructor_id: r.instructor_id !== null && r.instructor_id !== undefined ? Number(r.instructor_id) : null,
      instructor_name: r.instructor_name || null,
      category: r.category_id ? {
        id: Number(r.category_id),
        name: r.category_name,
        slug: r.category_slug,
      } : null,
      subcategory: r.subcategory_id ? {
        id: Number(r.subcategory_id),
        name: r.subcategory_name,
        slug: r.subcategory_slug,
      } : null,
      price: Number(r.price),
      offer_price: r.offer_price !== null ? Number(r.offer_price) : null,
      total_views: Number(r.total_views || 0),
      demo_request_count: Number(r.demo_request_count || 0),
      enrollment_count: Number(r.enrollment_count || 0),
      rating_avg: Number(r.rating_avg || 0),
      updated_at: r.updated_at,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function findCourseByIdAdmin(id) {
  const pool = getPool();
  const [rows] = await pool.query(`
    SELECT 
      co.*,
      c.name AS category_name, sc.name AS subcategory_name,
      ins.name AS instructor_name
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    WHERE co.id = ? AND co.deleted_at IS NULL
  `, [id]);

  if (rows.length === 0) return null;
  const course = rows[0];

  // Fetch tags
  const [tagsRows] = await pool.query('SELECT tag FROM course_tags WHERE course_id = ?', [id]);
  const tags = tagsRows.map(t => t.tag);

  // Fetch points
  const [pointsRows] = await pool.query('SELECT point_type, text FROM course_points WHERE course_id = ?', [id]);
  const whatYouWillLearn = pointsRows.filter(p => p.point_type === 'learn').map(p => p.text);
  const toolsCovered = pointsRows.filter(p => p.point_type === 'tool').map(p => p.text);
  const prerequisites = pointsRows.filter(p => p.point_type === 'prerequisite').map(p => p.text);

  return {
    ...course,
    id: Number(course.id),
    category_id: Number(course.category_id),
    subcategory_id: Number(course.subcategory_id),
    instructor_id: course.instructor_id ? Number(course.instructor_id) : null,
    price: Number(course.price),
    offer_price: course.offer_price !== null ? Number(course.offer_price) : null,
    duration_hours: Number(course.duration_hours),
    duration_days: normalizeDurationDays(course.duration_days),
    total_modules: Number(course.total_modules),
    total_lessons: Number(course.total_lessons),
    total_views: Number(course.total_views),
    enrollment_count: Number(course.enrollment_count),
    rating_avg: Number(course.rating_avg),
    rating_count: Number(course.rating_count),
    gallery_images: typeof course.gallery_images === 'string' ? JSON.parse(course.gallery_images) : (course.gallery_images || []),
    whatsapp_contact_id: course.whatsapp_contact_id ? Number(course.whatsapp_contact_id) : null,
    whatsapp_enabled: Boolean(course.whatsapp_enabled),
    tags,
    what_you_will_learn: whatYouWillLearn,
    tools_covered: toolsCovered,
    prerequisites,
  };
}

export async function findCourseByCode(courseCode, excludeId = null) {
  const pool = getPool();
  let query = 'SELECT id, course_code FROM courses WHERE course_code = ? AND deleted_at IS NULL';
  const params = [courseCode];
  if (excludeId) {
    query += ' AND id != ?';
    params.push(excludeId);
  }
  const [rows] = await pool.query(query, params);
  return rows[0] || null;
}

export async function findCourseBySlugAny(slug, excludeId = null) {
  const pool = getPool();
  let query = 'SELECT id, slug FROM courses WHERE slug = ? AND deleted_at IS NULL';
  const params = [slug];
  if (excludeId) {
    query += ' AND id != ?';
    params.push(excludeId);
  }
  const [rows] = await pool.query(query, params);
  return rows[0] || null;
}

export async function createCourse(data) {
  const pool = getPool();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const galleryJson = data.gallery_images ? JSON.stringify(data.gallery_images) : null;

    const [result] = await connection.query(`
      INSERT INTO courses (
        course_code, course_name, slug, short_description, description,
        category_id, subcategory_id, instructor_id, course_level, language,
        mode, duration_hours, duration_days, thumbnail_url, banner_url,
        intro_video_url, demo_video_url, alt_text, brochure_url, syllabus_url,
        gallery_images, price, offer_price, currency, tax_inclusive,
        gst_percentage, is_free, refund_policy, refund_days,
        is_featured, is_new, is_trending, display_order, status,
        whatsapp_contact_id, whatsapp_enabled,
        created_by, updated_by
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, 'draft',
        ?, ?,
        ?, ?
      )
    `, [
      data.course_code,
      data.course_name,
      data.slug,
      data.short_description,
      data.description,
      data.category_id,
      data.subcategory_id,
      data.instructor_id || null,
      data.course_level,
      data.language,
      data.mode,
      data.duration_hours,
      normalizeDurationDays(data.duration_days),
      data.thumbnail_url || null,
      data.banner_url || null,
      data.intro_video_url || null,
      data.demo_video_url || null,
      data.alt_text || null,
      data.brochure_url || null,
      data.syllabus_url || null,
      galleryJson,
      data.price,
      data.offer_price !== undefined ? data.offer_price : null,
      data.currency || 'INR',
      data.tax_inclusive ? 1 : 0,
      data.gst_percentage || 0,
      data.is_free ? 1 : 0,
      data.refund_policy || null,
      data.refund_days || 0,
      data.is_featured ? 1 : 0,
      data.is_new ? 1 : 0,
      data.is_trending ? 1 : 0,
      data.display_order || 0,
      data.whatsapp_contact_id || null,
      data.whatsapp_enabled !== undefined ? (data.whatsapp_enabled ? 1 : 0) : 1,
      data.created_by || null,
      data.created_by || null,
    ]);

    const courseId = result.insertId;

    // Insert tags
    if (Array.isArray(data.tags) && data.tags.length > 0) {
      for (const tag of data.tags) {
        await connection.query('INSERT INTO course_tags (course_id, tag) VALUES (?, ?)', [courseId, tag.trim()]);
      }
    }

    // Insert points
    if (Array.isArray(data.what_you_will_learn)) {
      for (let i = 0; i < data.what_you_will_learn.length; i++) {
        await connection.query('INSERT INTO course_points (course_id, point_type, text, display_order) VALUES (?, "learn", ?, ?)', [courseId, data.what_you_will_learn[i], i]);
      }
    }

    if (Array.isArray(data.tools_covered)) {
      for (let i = 0; i < data.tools_covered.length; i++) {
        await connection.query('INSERT INTO course_points (course_id, point_type, text, display_order) VALUES (?, "tool", ?, ?)', [courseId, data.tools_covered[i], i]);
      }
    }

    if (Array.isArray(data.prerequisites)) {
      for (let i = 0; i < data.prerequisites.length; i++) {
        await connection.query('INSERT INTO course_points (course_id, point_type, text, display_order) VALUES (?, "prerequisite", ?, ?)', [courseId, data.prerequisites[i], i]);
      }
    }

    await connection.commit();
    return courseId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateCourse(id, data) {
  const pool = getPool();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const fields = [];
    const params = [];

    const allowedCols = [
      'course_code', 'course_name', 'slug', 'short_description', 'description',
      'category_id', 'subcategory_id', 'instructor_id', 'course_level', 'language',
      'mode', 'duration_hours', 'duration_days', 'thumbnail_url', 'banner_url',
      'intro_video_url', 'demo_video_url', 'alt_text', 'brochure_url', 'syllabus_url',
      'price', 'offer_price', 'currency', 'tax_inclusive', 'gst_percentage',
      'is_free', 'refund_policy', 'refund_days', 'is_featured', 'is_new',
      'is_trending', 'display_order', 'whatsapp_contact_id', 'whatsapp_enabled', 'updated_by'
    ];

    for (const col of allowedCols) {
      if (data[col] !== undefined) {
        fields.push(`${col} = ?`);
        if (col === 'whatsapp_enabled') {
          params.push(data[col] ? 1 : 0);
        } else if (col === 'whatsapp_contact_id') {
          params.push(data[col] ? Number(data[col]) : null);
        } else {
          params.push(data[col]);
        }
      }
    }

    if (data.gallery_images !== undefined) {
      fields.push('gallery_images = ?');
      params.push(data.gallery_images ? JSON.stringify(data.gallery_images) : null);
    }

    if (fields.length > 0) {
      params.push(id);
      await connection.query(
        `UPDATE courses SET ${fields.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
        params
      );
    }

    // Update tags if provided
    if (data.tags !== undefined) {
      await connection.query('DELETE FROM course_tags WHERE course_id = ?', [id]);
      if (Array.isArray(data.tags)) {
        for (const tag of data.tags) {
          await connection.query('INSERT INTO course_tags (course_id, tag) VALUES (?, ?)', [id, tag.trim()]);
        }
      }
    }

    // Update points if provided
    if (data.what_you_will_learn !== undefined || data.tools_covered !== undefined || data.prerequisites !== undefined) {
      if (data.what_you_will_learn !== undefined) {
        await connection.query('DELETE FROM course_points WHERE course_id = ? AND point_type = "learn"', [id]);
        for (let i = 0; i < data.what_you_will_learn.length; i++) {
          await connection.query('INSERT INTO course_points (course_id, point_type, text, display_order) VALUES (?, "learn", ?, ?)', [id, data.what_you_will_learn[i], i]);
        }
      }
      if (data.tools_covered !== undefined) {
        await connection.query('DELETE FROM course_points WHERE course_id = ? AND point_type = "tool"', [id]);
        for (let i = 0; i < data.tools_covered.length; i++) {
          await connection.query('INSERT INTO course_points (course_id, point_type, text, display_order) VALUES (?, "tool", ?, ?)', [id, data.tools_covered[i], i]);
        }
      }
      if (data.prerequisites !== undefined) {
        await connection.query('DELETE FROM course_points WHERE course_id = ? AND point_type = "prerequisite"', [id]);
        for (let i = 0; i < data.prerequisites.length; i++) {
          await connection.query('INSERT INTO course_points (course_id, point_type, text, display_order) VALUES (?, "prerequisite", ?, ?)', [id, data.prerequisites[i], i]);
        }
      }
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function recordSlugChange(courseId, oldSlug, newSlug) {
  const pool = getPool();
  await pool.query(
    'INSERT INTO course_slug_history (course_id, old_slug, new_slug) VALUES (?, ?, ?)',
    [courseId, oldSlug, newSlug]
  );
}

export async function updateCourseStatus(id, status, updatedBy = null) {
  const pool = getPool();
  if (status === 'published') {
    await pool.query(
      `UPDATE courses 
       SET status = ?, 
           published_at = COALESCE(published_at, NOW()), 
           updated_by = ? 
       WHERE id = ? AND deleted_at IS NULL`,
      [status, updatedBy, id]
    );
  } else {
    await pool.query(
      `UPDATE courses SET status = ?, updated_by = ? WHERE id = ? AND deleted_at IS NULL`,
      [status, updatedBy, id]
    );
  }
}

export async function softDeleteCourse(id, updatedBy = null) {
  const pool = getPool();
  await pool.query(
    'UPDATE courses SET deleted_at = NOW(), updated_by = ? WHERE id = ? AND deleted_at IS NULL',
    [updatedBy, id]
  );
}

export default {
  findPublishedCourses,
  buildPublishedCoursesQuery,
  findCourseBySlug,
  findCourseReviews,
  searchCatalog,
  buildCourseSearchQuery,
  buildSearchRankingExpressions,
  findCoursesAdmin,
  findCourseByIdAdmin,
  findCourseByCode,
  findCourseBySlugAny,
  createCourse,
  updateCourse,
  recordSlugChange,
  updateCourseStatus,
  softDeleteCourse,
};
