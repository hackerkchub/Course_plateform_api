import { getPool } from '../../config/db.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { formatDiscoveryCourse } from '../discovery/discovery.repository.js';
import { fetchActiveOffersByCourseIds } from '../courses/course.pricing.js';
import {
  SINGLETON_HOMEPAGE_ID,
  DEFAULT_HOMEPAGE_SETTINGS,
  DEFAULT_HOMEPAGE_SECTIONS,
  DEFAULT_HOMEPAGE_FAQS,
} from './homepage.constants.js';

function parseJsonColumn(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed);
    } catch {
      return fallback;
    }
  }
  return value;
}

export function isMissingHomepageTableError(error) {
  const code = error?.code || '';
  return code === 'ER_NO_SUCH_TABLE' || error?.errno === 1146;
}

function mapSettingsRow(row) {
  if (!row) {
    return { ...DEFAULT_HOMEPAGE_SETTINGS, updated_at: null };
  }
  return {
    hero: {
      ...DEFAULT_HOMEPAGE_SETTINGS.hero,
      ...(parseJsonColumn(row.hero_json, null) || {}),
    },
    banners: parseJsonColumn(row.banners_json, DEFAULT_HOMEPAGE_SETTINGS.banners),
    benefits: parseJsonColumn(row.benefits_json, DEFAULT_HOMEPAGE_SETTINGS.benefits),
    why_choose: parseJsonColumn(row.why_choose_json, DEFAULT_HOMEPAGE_SETTINGS.why_choose),
    app_promo: {
      ...DEFAULT_HOMEPAGE_SETTINGS.app_promo,
      ...(parseJsonColumn(row.app_promo_json, null) || {}),
    },
    footer: {
      ...DEFAULT_HOMEPAGE_SETTINGS.footer,
      ...(parseJsonColumn(row.footer_json, null) || {}),
      social_links: {
        ...DEFAULT_HOMEPAGE_SETTINGS.footer.social_links,
        ...(parseJsonColumn(row.footer_json, null)?.social_links || {}),
      },
    },
    seo: {
      ...DEFAULT_HOMEPAGE_SETTINGS.seo,
      ...(parseJsonColumn(row.seo_json, null) || {}),
    },
    updated_at: row.updated_at || null,
  };
}

function mapSectionRow(row) {
  return {
    id: row.id !== undefined ? Number(row.id) : null,
    section_key: row.section_key,
    title: row.title,
    subtitle: row.subtitle ?? null,
    badge_text: row.badge_text ?? null,
    is_visible: Boolean(row.is_visible),
    display_order: Number(row.display_order || 0),
    config_json: parseJsonColumn(row.config_json, null),
  };
}

function mapTestimonialRow(row) {
  return {
    id: Number(row.id),
    student_name: row.student_name,
    student_role: row.student_role ?? null,
    course_name: row.course_name,
    profile_image_url: row.profile_image_url ?? null,
    rating: Number(row.rating || 5),
    review_text: row.review_text,
    video_url: row.video_url ?? null,
    is_published: Boolean(row.is_published),
    display_order: Number(row.display_order || 0),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

function mapSuccessStoryRow(row) {
  return {
    id: Number(row.id),
    student_name: row.student_name,
    achievement_title: row.achievement_title,
    course_name: row.course_name ?? null,
    score_or_outcome: row.score_or_outcome ?? null,
    story_text: row.story_text,
    avatar_url: row.avatar_url ?? null,
    is_published: Boolean(row.is_published),
    display_order: Number(row.display_order || 0),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

function mapFaqRow(row) {
  return {
    id: Number(row.id),
    question: row.question,
    answer: row.answer,
    category: row.category || 'General',
    is_active: Boolean(row.is_active),
    display_order: Number(row.display_order || 0),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

export async function getHomepageSettings(connection = null) {
  const db = connection || getPool();
  try {
    const [rows] = await db.query(
      `SELECT id, hero_json, banners_json, benefits_json, why_choose_json,
              app_promo_json, footer_json, seo_json, updated_by, updated_at
       FROM homepage_settings
       WHERE id = ?
       LIMIT 1`,
      [SINGLETON_HOMEPAGE_ID]
    );
    return mapSettingsRow(rows[0] || null);
  } catch (error) {
    if (isMissingHomepageTableError(error)) {
      return { ...DEFAULT_HOMEPAGE_SETTINGS, updated_at: null };
    }
    throw error;
  }
}

export async function upsertHomepageSettings(payload, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const existing = await getHomepageSettings(connection);

    const next = {
      hero: payload.hero ? { ...existing.hero, ...payload.hero } : existing.hero,
      banners: payload.banners !== undefined ? payload.banners : existing.banners,
      benefits: payload.benefits !== undefined ? payload.benefits : existing.benefits,
      why_choose: payload.why_choose !== undefined ? payload.why_choose : existing.why_choose,
      app_promo: payload.app_promo
        ? { ...existing.app_promo, ...payload.app_promo }
        : existing.app_promo,
      footer: payload.footer
        ? {
            ...existing.footer,
            ...payload.footer,
            social_links: {
              ...existing.footer.social_links,
              ...(payload.footer.social_links || {}),
            },
          }
        : existing.footer,
      seo: payload.seo ? { ...existing.seo, ...payload.seo } : existing.seo,
    };

    await connection.query(
      `INSERT INTO homepage_settings
        (id, hero_json, banners_json, benefits_json, why_choose_json, app_promo_json, footer_json, seo_json, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         hero_json = VALUES(hero_json),
         banners_json = VALUES(banners_json),
         benefits_json = VALUES(benefits_json),
         why_choose_json = VALUES(why_choose_json),
         app_promo_json = VALUES(app_promo_json),
         footer_json = VALUES(footer_json),
         seo_json = VALUES(seo_json),
         updated_by = VALUES(updated_by)`,
      [
        SINGLETON_HOMEPAGE_ID,
        JSON.stringify(next.hero),
        JSON.stringify(next.banners),
        JSON.stringify(next.benefits),
        JSON.stringify(next.why_choose),
        JSON.stringify(next.app_promo),
        JSON.stringify(next.footer),
        JSON.stringify(next.seo),
        actorId ? Number(actorId) : null,
      ]
    );

    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_SETTINGS_UPDATED',
      entity_type: 'homepage_settings',
      entity_id: SINGLETON_HOMEPAGE_ID,
      old_value: existing,
      new_value: next,
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
    return getHomepageSettings();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getHomepageSections({ onlyVisible = false } = {}, connection = null) {
  const db = connection || getPool();
  try {
    const whereClause = onlyVisible ? 'WHERE is_visible = 1' : '';
    const [rows] = await db.query(
      `SELECT id, section_key, title, subtitle, badge_text, is_visible, display_order, config_json
       FROM homepage_sections
       ${whereClause}
       ORDER BY display_order ASC, id ASC`
    );

    if (!rows || rows.length === 0) {
      return DEFAULT_HOMEPAGE_SECTIONS.filter((s) => (!onlyVisible ? true : s.is_visible));
    }
    return rows.map(mapSectionRow);
  } catch (error) {
    if (isMissingHomepageTableError(error)) {
      return DEFAULT_HOMEPAGE_SECTIONS.filter((s) => (!onlyVisible ? true : s.is_visible));
    }
    throw error;
  }
}

export async function upsertHomepageSections(sections, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const existing = await getHomepageSections({ onlyVisible: false }, connection);

    for (const item of sections) {
      await connection.query(
        `INSERT INTO homepage_sections
          (section_key, title, subtitle, badge_text, is_visible, display_order, config_json, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           title = VALUES(title),
           subtitle = VALUES(subtitle),
           badge_text = VALUES(badge_text),
           is_visible = VALUES(is_visible),
           display_order = VALUES(display_order),
           config_json = VALUES(config_json),
           updated_by = VALUES(updated_by)`,
        [
          item.section_key,
          item.title,
          item.subtitle ?? null,
          item.badge_text ?? null,
          item.is_visible ? 1 : 0,
          Number(item.display_order),
          item.config_json ? JSON.stringify(item.config_json) : null,
          actorId ? Number(actorId) : null,
        ]
      );
    }

    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_SECTIONS_UPDATED',
      entity_type: 'homepage_sections',
      entity_id: SINGLETON_HOMEPAGE_ID,
      old_value: existing,
      new_value: sections,
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
    return getHomepageSections({ onlyVisible: false });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function listTestimonials({ onlyPublished = true } = {}, connection = null) {
  const db = connection || getPool();
  try {
    const whereClause = onlyPublished ? 'WHERE is_published = 1' : '';
    const [rows] = await db.query(
      `SELECT id, student_name, student_role, course_name, profile_image_url, rating,
              review_text, video_url, is_published, display_order, created_at, updated_at
       FROM homepage_testimonials
       ${whereClause}
       ORDER BY display_order ASC, id DESC`
    );
    return rows.map(mapTestimonialRow);
  } catch (error) {
    if (isMissingHomepageTableError(error)) return [];
    throw error;
  }
}

export async function findTestimonialById(id, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, student_name, student_role, course_name, profile_image_url, rating,
            review_text, video_url, is_published, display_order, created_at, updated_at
     FROM homepage_testimonials
     WHERE id = ?
     LIMIT 1`,
    [Number(id)]
  );
  return rows[0] ? mapTestimonialRow(rows[0]) : null;
}

export async function createTestimonial(data, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query(
      `INSERT INTO homepage_testimonials
        (student_name, student_role, course_name, profile_image_url, rating, review_text, video_url, is_published, display_order, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.student_name,
        data.student_role ?? null,
        data.course_name,
        data.profile_image_url ?? null,
        Number(data.rating ?? 5),
        data.review_text,
        data.video_url ?? null,
        data.is_published !== false ? 1 : 0,
        Number(data.display_order ?? 0),
        actorId ? Number(actorId) : null,
      ]
    );
    const created = await findTestimonialById(result.insertId, connection);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_TESTIMONIAL_CREATED',
      entity_type: 'homepage_testimonial',
      entity_id: created.id,
      new_value: created,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
    return created;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateTestimonial(id, data, existing, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      `UPDATE homepage_testimonials
       SET student_name = ?,
           student_role = ?,
           course_name = ?,
           profile_image_url = ?,
           rating = ?,
           review_text = ?,
           video_url = ?,
           is_published = ?,
           display_order = ?
       WHERE id = ?`,
      [
        data.student_name ?? existing.student_name,
        data.student_role !== undefined ? data.student_role : existing.student_role,
        data.course_name ?? existing.course_name,
        data.profile_image_url !== undefined ? data.profile_image_url : existing.profile_image_url,
        Number(data.rating ?? existing.rating),
        data.review_text ?? existing.review_text,
        data.video_url !== undefined ? data.video_url : existing.video_url,
        data.is_published !== undefined ? (data.is_published ? 1 : 0) : existing.is_published ? 1 : 0,
        Number(data.display_order ?? existing.display_order),
        Number(id),
      ]
    );
    const updated = await findTestimonialById(id, connection);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_TESTIMONIAL_UPDATED',
      entity_type: 'homepage_testimonial',
      entity_id: Number(id),
      old_value: existing,
      new_value: updated,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
    return updated;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function deleteTestimonial(id, existing, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('DELETE FROM homepage_testimonials WHERE id = ?', [Number(id)]);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_TESTIMONIAL_DELETED',
      entity_type: 'homepage_testimonial',
      entity_id: Number(id),
      old_value: existing,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function listSuccessStories({ onlyPublished = true } = {}, connection = null) {
  const db = connection || getPool();
  try {
    const whereClause = onlyPublished ? 'WHERE is_published = 1' : '';
    const [rows] = await db.query(
      `SELECT id, student_name, achievement_title, course_name, score_or_outcome,
              story_text, avatar_url, is_published, display_order, created_at, updated_at
       FROM homepage_success_stories
       ${whereClause}
       ORDER BY display_order ASC, id DESC`
    );
    return rows.map(mapSuccessStoryRow);
  } catch (error) {
    if (isMissingHomepageTableError(error)) return [];
    throw error;
  }
}

export async function findSuccessStoryById(id, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, student_name, achievement_title, course_name, score_or_outcome,
            story_text, avatar_url, is_published, display_order, created_at, updated_at
     FROM homepage_success_stories
     WHERE id = ?
     LIMIT 1`,
    [Number(id)]
  );
  return rows[0] ? mapSuccessStoryRow(rows[0]) : null;
}

export async function createSuccessStory(data, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query(
      `INSERT INTO homepage_success_stories
        (student_name, achievement_title, course_name, score_or_outcome, story_text, avatar_url, is_published, display_order, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.student_name,
        data.achievement_title,
        data.course_name ?? null,
        data.score_or_outcome ?? null,
        data.story_text,
        data.avatar_url ?? null,
        data.is_published !== false ? 1 : 0,
        Number(data.display_order ?? 0),
        actorId ? Number(actorId) : null,
      ]
    );
    const created = await findSuccessStoryById(result.insertId, connection);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_SUCCESS_STORY_CREATED',
      entity_type: 'homepage_success_story',
      entity_id: created.id,
      new_value: created,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
    return created;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateSuccessStory(id, data, existing, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      `UPDATE homepage_success_stories
       SET student_name = ?,
           achievement_title = ?,
           course_name = ?,
           score_or_outcome = ?,
           story_text = ?,
           avatar_url = ?,
           is_published = ?,
           display_order = ?
       WHERE id = ?`,
      [
        data.student_name ?? existing.student_name,
        data.achievement_title ?? existing.achievement_title,
        data.course_name !== undefined ? data.course_name : existing.course_name,
        data.score_or_outcome !== undefined ? data.score_or_outcome : existing.score_or_outcome,
        data.story_text ?? existing.story_text,
        data.avatar_url !== undefined ? data.avatar_url : existing.avatar_url,
        data.is_published !== undefined ? (data.is_published ? 1 : 0) : existing.is_published ? 1 : 0,
        Number(data.display_order ?? existing.display_order),
        Number(id),
      ]
    );
    const updated = await findSuccessStoryById(id, connection);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_SUCCESS_STORY_UPDATED',
      entity_type: 'homepage_success_story',
      entity_id: Number(id),
      old_value: existing,
      new_value: updated,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
    return updated;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function deleteSuccessStory(id, existing, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('DELETE FROM homepage_success_stories WHERE id = ?', [Number(id)]);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_SUCCESS_STORY_DELETED',
      entity_type: 'homepage_success_story',
      entity_id: Number(id),
      old_value: existing,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function listFaqs({ onlyActive = true } = {}, connection = null) {
  const db = connection || getPool();
  try {
    const whereClause = onlyActive ? 'WHERE is_active = 1' : '';
    const [rows] = await db.query(
      `SELECT id, question, answer, category, is_active, display_order, created_at, updated_at
       FROM homepage_faqs
       ${whereClause}
       ORDER BY display_order ASC, id ASC`
    );
    if (!rows || rows.length === 0) {
      return onlyActive ? DEFAULT_HOMEPAGE_FAQS : [];
    }
    return rows.map(mapFaqRow);
  } catch (error) {
    if (isMissingHomepageTableError(error)) {
      return DEFAULT_HOMEPAGE_FAQS;
    }
    throw error;
  }
}

export async function findFaqById(id, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, question, answer, category, is_active, display_order, created_at, updated_at
     FROM homepage_faqs
     WHERE id = ?
     LIMIT 1`,
    [Number(id)]
  );
  return rows[0] ? mapFaqRow(rows[0]) : null;
}

export async function createFaq(data, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query(
      `INSERT INTO homepage_faqs
        (question, answer, category, is_active, display_order, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        data.question,
        data.answer,
        data.category || 'General',
        data.is_active !== false ? 1 : 0,
        Number(data.display_order ?? 0),
        actorId ? Number(actorId) : null,
      ]
    );
    const created = await findFaqById(result.insertId, connection);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_FAQ_CREATED',
      entity_type: 'homepage_faq',
      entity_id: created.id,
      new_value: created,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
    return created;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateFaq(id, data, existing, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      `UPDATE homepage_faqs
       SET question = ?,
           answer = ?,
           category = ?,
           is_active = ?,
           display_order = ?
       WHERE id = ?`,
      [
        data.question ?? existing.question,
        data.answer ?? existing.answer,
        data.category !== undefined ? data.category || 'General' : existing.category,
        data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active ? 1 : 0,
        Number(data.display_order ?? existing.display_order),
        Number(id),
      ]
    );
    const updated = await findFaqById(id, connection);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_FAQ_UPDATED',
      entity_type: 'homepage_faq',
      entity_id: Number(id),
      old_value: existing,
      new_value: updated,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
    return updated;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function deleteFaq(id, existing, actorId, ipAddress = null) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('DELETE FROM homepage_faqs WHERE id = ?', [Number(id)]);
    await createAuditLog({
      actor_id: actorId,
      action: 'HOMEPAGE_FAQ_DELETED',
      entity_type: 'homepage_faq',
      entity_id: Number(id),
      old_value: existing,
      ip_address: ipAddress,
      connection,
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function safeCount(pool, sql) {
  try {
    const [rows] = await pool.query(sql);
    return Number(rows?.[0]?.total || 0);
  } catch {
    return 0;
  }
}

export async function getVerifiedPlatformStats() {
  const pool = getPool();
  const [
    publishedCourses,
    activeCategories,
    activeInstructors,
    activeEnrollments,
    completedEnrollments,
    issuedCertificates,
  ] = await Promise.all([
    safeCount(
      pool,
      "SELECT COUNT(*) AS total FROM courses WHERE status = 'published' AND deleted_at IS NULL"
    ),
    safeCount(
      pool,
      "SELECT COUNT(*) AS total FROM categories WHERE status = 'active' AND deleted_at IS NULL"
    ),
    safeCount(pool, "SELECT COUNT(*) AS total FROM instructors WHERE status = 'active'"),
    safeCount(
      pool,
      "SELECT COUNT(*) AS total FROM course_enrollments WHERE enrollment_status IN ('active', 'completed')"
    ),
    safeCount(
      pool,
      "SELECT COUNT(*) AS total FROM course_enrollments WHERE enrollment_status = 'completed'"
    ),
    safeCount(
      pool,
      "SELECT COUNT(*) AS total FROM course_certificates WHERE status = 'active'"
    ),
  ]);

  return {
    published_courses: publishedCourses,
    active_categories: activeCategories,
    active_instructors: activeInstructors,
    active_enrollments: activeEnrollments,
    completed_enrollments: completedEnrollments,
    issued_certificates: issuedCertificates,
  };
}

export async function getHomepageCourses({ featuredCourseIds = [], limit = 12 } = {}) {
  const pool = getPool();
  const safeLimit = Math.min(Math.max(Number(limit) || 12, 1), 24);
  const validFeaturedIds = Array.isArray(featuredCourseIds)
    ? featuredCourseIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : [];

  let orderExpr =
    'co.is_featured DESC, co.is_trending DESC, co.rating_avg DESC, co.enrollment_count DESC, co.id DESC';
  const params = [];

  if (validFeaturedIds.length > 0) {
    const placeholders = validFeaturedIds.map(() => '?').join(',');
    orderExpr = `CASE WHEN co.id IN (${placeholders}) THEN 0 ELSE 1 END ASC, ${orderExpr}`;
    params.push(...validFeaturedIds);
  }

  params.push(safeLimit);

  const [rows] = await pool.query(
    `SELECT 
      co.id, co.course_code, co.course_name, co.slug, co.short_description,
      co.category_id, c.name AS category_name, c.slug AS category_slug,
      co.subcategory_id, sc.name AS subcategory_name, sc.slug AS subcategory_slug,
      co.instructor_id, ins.name AS instructor_name, ins.designation AS instructor_designation,
      ins.photo_url AS instructor_photo_url,
      co.course_level, co.language, co.mode, co.duration_hours, co.duration_days,
      co.thumbnail_url, co.banner_url, co.price, co.offer_price, co.is_free, co.currency,
      co.is_featured, co.is_new, co.is_trending,
      co.total_views, co.enrollment_count, co.rating_avg, co.rating_count,
      co.published_at,
      GROUP_CONCAT(DISTINCT ct.tag) AS tags
    FROM courses co
    JOIN categories c ON c.id = co.category_id
    JOIN subcategories sc ON sc.id = co.subcategory_id
    LEFT JOIN instructors ins ON ins.id = co.instructor_id
    LEFT JOIN course_tags ct ON ct.course_id = co.id
    WHERE co.status = 'published'
      AND co.deleted_at IS NULL
      AND c.status = 'active'
      AND c.deleted_at IS NULL
      AND sc.status = 'active'
      AND sc.deleted_at IS NULL
    GROUP BY co.id
    ORDER BY ${orderExpr}
    LIMIT ?`,
    params
  );

  if (!rows || rows.length === 0) return [];
  const courseIds = rows.map((r) => Number(r.id));
  const offersMap = await fetchActiveOffersByCourseIds(pool, courseIds);
  return rows.map((row) => formatDiscoveryCourse(row, offersMap.get(Number(row.id)) || null));
}

export default {
  isMissingHomepageTableError,
  getHomepageSettings,
  upsertHomepageSettings,
  getHomepageSections,
  upsertHomepageSections,
  listTestimonials,
  findTestimonialById,
  createTestimonial,
  updateTestimonial,
  deleteTestimonial,
  listSuccessStories,
  findSuccessStoryById,
  createSuccessStory,
  updateSuccessStory,
  deleteSuccessStory,
  listFaqs,
  findFaqById,
  createFaq,
  updateFaq,
  deleteFaq,
  getVerifiedPlatformStats,
  getHomepageCourses,
};
