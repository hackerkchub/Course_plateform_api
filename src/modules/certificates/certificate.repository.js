import { getPool } from '../../config/db.js';
import { BRAND_CONFIG } from '../../config/brand.js';

let cachedCertSchemaCaps = null;

/**
 * Inspects information_schema cleanly to detect Migration 026 storage/versioning columns
 * so pre-026 and post-026 databases both work safely without SQL errors.
 */
export async function getCertificateSchemaCapabilities({ forceRefresh = false, connection = null } = {}) {
  if (cachedCertSchemaCaps && !forceRefresh) {
    return cachedCertSchemaCaps;
  }

  try {
    const db = connection || getPool();
    const [cols] = await db.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'course_certificates'
         AND column_name IN ('pdf_storage_path', 'pdf_sha256', 'template_id', 'template_version_id', 'render_snapshot_json', 'issuance_mode', 'issued_by', 'manual_reason', 'reissue_count', 'last_reissued_at', 'last_reissued_by')`
    );
    const names = new Set((cols || []).map((c) => c.column_name || c.COLUMN_NAME));
    cachedCertSchemaCaps = {
      hasPdfStorageCols: names.has('pdf_storage_path') && names.has('pdf_sha256'),
      hasTemplateCols: names.has('template_id') && names.has('template_version_id'),
      hasSnapshotCol: names.has('render_snapshot_json'),
      hasIssuanceModeCol: names.has('issuance_mode'),
      hasManualCols: names.has('issued_by') && names.has('manual_reason'),
      hasReissueCols:
        names.has('reissue_count') &&
        names.has('last_reissued_at') &&
        names.has('last_reissued_by'),
    };
  } catch {
    return {
      hasPdfStorageCols: false,
      hasTemplateCols: false,
      hasSnapshotCol: false,
      hasIssuanceModeCol: false,
      hasManualCols: false,
      hasReissueCols: false,
    };
  }
  return cachedCertSchemaCaps;
}

/**
 * Executes repository work inside a MariaDB transaction with guaranteed rollback/release.
 * @param {(connection: import('mysql2/promise').PoolConnection) => Promise<T>} callback
 * @returns {Promise<T>}
 * @template T
 */
export async function withTransaction(callback) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

export async function isInstructorAssignedToCourse(actorUserId, courseId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 1 AS assigned
    FROM instructors i
    LEFT JOIN course_instructors ci ON ci.instructor_id = i.id AND ci.course_id = ?
    LEFT JOIN courses c ON c.id = ? AND c.instructor_id = i.id
    WHERE i.user_id = ? AND i.status = 'active' AND (ci.id IS NOT NULL OR c.id IS NOT NULL)
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(courseId), Number(courseId), Number(actorUserId)]);
  return Boolean(rows && rows.length > 0);
}

export async function getInstructorAssignedCourseIds(actorUserId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT DISTINCT course_id
    FROM (
      SELECT ci.course_id
      FROM course_instructors ci
      JOIN instructors i ON i.id = ci.instructor_id
      WHERE i.user_id = ? AND i.status = 'active'
      UNION
      SELECT c.id AS course_id
      FROM courses c
      JOIN instructors i ON i.id = c.instructor_id
      WHERE i.user_id = ? AND i.status = 'active' AND c.deleted_at IS NULL
    ) assigned
  `;
  const [rows] = await db.query(sql, [Number(actorUserId), Number(actorUserId)]);
  return (rows || []).map((r) => Number(r.course_id));
}

export async function findCertificateById(id, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const caps = await getCertificateSchemaCapabilities({ connection });
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const templateSelect = caps.hasTemplateCols
    ? ', ct.name AS template_name, ct.slug AS template_slug, ctv.version_number AS template_version_number'
    : '';
  const templateJoins = caps.hasTemplateCols
    ? 'LEFT JOIN certificate_templates ct ON ct.id = cc.template_id LEFT JOIN certificate_template_versions ctv ON ctv.id = cc.template_version_id'
    : '';
  const manualSelect = caps.hasManualCols
    ? ', ib.name AS issued_by_name, ib.email AS issued_by_email'
    : '';
  const manualJoins = caps.hasManualCols
    ? 'LEFT JOIN users ib ON ib.id = cc.issued_by'
    : '';
  const sql = `
    SELECT 
      cc.*,
      u.name AS current_student_name,
      u.email AS student_email,
      c.course_name AS current_course_name,
      c.slug AS course_slug,
      c.duration_hours,
      (
        SELECT MAX(att.percentage)
        FROM assessment_attempts att
        JOIN assessments a ON a.id = att.assessment_id
        WHERE a.course_id = cc.course_id AND att.user_id = cc.user_id
          AND att.status = 'evaluated' AND att.is_passed = 1
      ) AS best_assessment_percentage,
      ce.enrolled_at,
      ce.enrollment_status
      ${templateSelect}
      ${manualSelect}
    FROM course_certificates cc
    JOIN users u ON u.id = cc.user_id
    JOIN courses c ON c.id = cc.course_id
    LEFT JOIN course_enrollments ce ON ce.id = cc.enrollment_id
    ${templateJoins}
    ${manualJoins}
    WHERE cc.id = ?
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(id)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function findCertificateByIdentifier(identifier, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const sql = `
    SELECT 
      cc.*,
      c.slug AS course_slug
    FROM course_certificates cc
    JOIN courses c ON c.id = cc.course_id
    WHERE cc.certificate_number = ? OR cc.verification_token = ?
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [String(identifier).trim(), String(identifier).trim()]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function findCertificateByEnrollment(enrollmentId, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const sql = `
    SELECT cc.*
    FROM course_certificates cc
    WHERE cc.enrollment_id = ?
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(enrollmentId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function findCertificateByUserAndCourse(
  userId,
  courseId,
  connection = null,
  { forUpdate = false, activeOnly = false } = {}
) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const activeClause = activeOnly ? "AND cc.status = 'active'" : '';
  const sql = `
    SELECT cc.*
    FROM course_certificates cc
    WHERE cc.user_id = ? AND cc.course_id = ?
      ${activeClause}
    ORDER BY CASE WHEN cc.status = 'active' THEN 0 ELSE 1 END, cc.id DESC
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(courseId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function getStudentAndCourseForManualIssuance(
  userId,
  courseId,
  connection = null,
  { forUpdate = false } = {}
) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const sql = `
    SELECT
      u.id AS user_id,
      u.name AS user_name,
      u.email AS user_email,
      u.phone AS user_phone,
      u.role AS user_role,
      u.status AS user_status,
      c.id AS course_id,
      c.course_name,
      c.slug AS course_slug,
      c.status AS course_status,
      c.duration_hours,
      ce.id AS enrollment_id,
      ce.enrollment_status,
      ce.enrolled_at,
      ce.completed_at,
      (
        SELECT MAX(att.percentage)
        FROM assessment_attempts att
        JOIN assessments a ON a.id = att.assessment_id
        WHERE a.course_id = c.id AND att.user_id = u.id
          AND att.status = 'evaluated' AND att.is_passed = 1
      ) AS best_assessment_percentage,
      cb.certificate_enabled,
      cb.certificate_type,
      COALESCE(
        (SELECT i1.name
         FROM course_instructors ci1
         JOIN instructors i1 ON i1.id = ci1.instructor_id
         WHERE ci1.course_id = c.id AND ci1.is_primary = 1
         LIMIT 1),
        (SELECT i2.name
         FROM instructors i2
         WHERE i2.id = c.instructor_id
         LIMIT 1)
      ) AS instructor_name
    FROM users u
    JOIN courses c ON c.id = ? AND c.deleted_at IS NULL
    LEFT JOIN course_enrollments ce ON ce.user_id = u.id AND ce.course_id = c.id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    WHERE u.id = ? AND u.deleted_at IS NULL
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(courseId), Number(userId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function createCertificate(data, connection = null) {
  const db = connection || getPool();
  const caps = await getCertificateSchemaCapabilities({ connection });

  const columns = [
    'certificate_number',
    'verification_token',
    'enrollment_id',
    'user_id',
    'course_id',
    'student_name_snapshot',
    'course_name_snapshot',
    'organization_snapshot',
    'instructor_name_snapshot',
    'course_completed_at',
    'issued_at',
    'status',
    'metadata',
  ];
  const values = [
    data.certificate_number,
    data.verification_token,
    data.enrollment_id !== null && data.enrollment_id !== undefined
      ? Number(data.enrollment_id)
      : null,
    Number(data.user_id),
    Number(data.course_id),
    data.student_name_snapshot,
    data.course_name_snapshot,
    data.organization_snapshot || BRAND_CONFIG.organizationSnapshot,
    data.instructor_name_snapshot || null,
    data.course_completed_at,
    data.issued_at,
    data.status || 'active',
    data.metadata ? JSON.stringify(data.metadata) : null,
  ];

  if (caps.hasPdfStorageCols) {
    columns.push('pdf_storage_path', 'pdf_sha256');
    values.push(data.pdf_storage_path || null, data.pdf_sha256 || null);
  }
  if (caps.hasTemplateCols) {
    columns.push('template_id', 'template_version_id');
    values.push(
      data.template_id ? Number(data.template_id) : null,
      data.template_version_id ? Number(data.template_version_id) : null
    );
  }
  if (caps.hasSnapshotCol) {
    columns.push('render_snapshot_json');
    values.push(data.render_snapshot_json ? JSON.stringify(data.render_snapshot_json) : null);
  }
  if (caps.hasIssuanceModeCol && data.issuance_mode) {
    columns.push('issuance_mode');
    values.push(data.issuance_mode);
  }
  if (caps.hasManualCols) {
    columns.push('issued_by', 'manual_reason');
    values.push(
      data.issued_by ? Number(data.issued_by) : null,
      data.manual_reason ? String(data.manual_reason) : null
    );
  }

  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO course_certificates (${columns.join(', ')}) VALUES (${placeholders})`;
  const [result] = await db.query(sql, values);

  return findCertificateById(result.insertId, connection);
}

/**
 * Persists private PDF storage path and SHA-256 digest cleanly on a certificate record
 * only when no PDF artifact is currently stored (preserving immutability).
 */
export async function updateCertificatePdfArtifact(
  certificateId,
  { pdf_storage_path, pdf_sha256 },
  connection = null
) {
  const caps = await getCertificateSchemaCapabilities({ connection });
  if (!caps.hasPdfStorageCols) {
    return null;
  }

  const db = connection || getPool();
  await db.query(
    `UPDATE course_certificates
     SET pdf_storage_path = ?, pdf_sha256 = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND (pdf_storage_path IS NULL OR pdf_storage_path = '')`,
    [pdf_storage_path, pdf_sha256, Number(certificateId)]
  );
  return findCertificateById(certificateId, connection);
}

export async function updateCertificateStatus(id, updateData, connection = null) {
  const db = connection || getPool();
  const sql = `
    UPDATE course_certificates
    SET 
      status = ?,
      revoked_at = ?,
      revoked_by = ?,
      revocation_reason = ?
    WHERE id = ?
  `;
  await db.query(sql, [
    updateData.status,
    updateData.revoked_at || null,
    updateData.revoked_by ? Number(updateData.revoked_by) : null,
    updateData.revocation_reason || null,
    Number(id),
  ]);

  return findCertificateById(id, connection);
}

export async function findCertificates(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.user_id) {
    conditions.push('cc.user_id = ?');
    params.push(Number(filters.user_id));
  }
  if (filters.course_id) {
    conditions.push('cc.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (Array.isArray(filters.instructor_course_ids)) {
    if (filters.instructor_course_ids.length === 0) {
      return {
        items: [],
        total: 0,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 20,
      };
    }
    const placeholders = filters.instructor_course_ids.map(() => '?').join(', ');
    conditions.push(`cc.course_id IN (${placeholders})`);
    params.push(...filters.instructor_course_ids.map((id) => Number(id)));
  }
  if (filters.status) {
    conditions.push('cc.status = ?');
    params.push(filters.status);
  }
  if (filters.template_id) {
    conditions.push('cc.template_id = ?');
    params.push(Number(filters.template_id));
  }
  if (filters.issuance_mode) {
    const rawMode = String(filters.issuance_mode).trim().toLowerCase();
    const normalizedMode = rawMode === 'automatic' ? 'auto' : rawMode;
    conditions.push('cc.issuance_mode = ?');
    params.push(normalizedMode);
  }
  if (filters.issued_by) {
    conditions.push('cc.issued_by = ?');
    params.push(Number(filters.issued_by));
  }
  if (filters.certificate_number) {
    conditions.push('cc.certificate_number = ?');
    params.push(String(filters.certificate_number).trim());
  }
  if (filters.issued_from) {
    conditions.push('cc.issued_at >= ?');
    params.push(`${String(filters.issued_from).trim()} 00:00:00`);
  }
  if (filters.issued_to) {
    conditions.push('cc.issued_at <= ?');
    params.push(`${String(filters.issued_to).trim()} 23:59:59`);
  }
  if (filters.search) {
    conditions.push('(cc.certificate_number LIKE ? OR cc.student_name_snapshot LIKE ? OR cc.course_name_snapshot LIKE ?)');
    const term = `%${filters.search.trim()}%`;
    params.push(term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countSql = `SELECT COUNT(*) AS total FROM course_certificates cc ${whereClause}`;
  const [countRows] = await db.query(countSql, params);
  const total = countRows[0]?.total || 0;

  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const caps = await getCertificateSchemaCapabilities({ connection });
  const templateSelect = caps.hasTemplateCols
    ? ', ct.name AS template_name, ct.slug AS template_slug, ctv.version_number AS template_version_number'
    : '';
  const templateJoins = caps.hasTemplateCols
    ? 'LEFT JOIN certificate_templates ct ON ct.id = cc.template_id LEFT JOIN certificate_template_versions ctv ON ctv.id = cc.template_version_id'
    : '';
  const manualSelect = caps.hasManualCols
    ? ', ib.name AS issued_by_name, ib.email AS issued_by_email'
    : '';
  const manualJoins = caps.hasManualCols
    ? 'LEFT JOIN users ib ON ib.id = cc.issued_by'
    : '';

  const listSql = `
    SELECT 
      cc.*,
      u.email AS student_email,
      c.slug AS course_slug
      ${templateSelect}
      ${manualSelect}
    FROM course_certificates cc
    JOIN users u ON u.id = cc.user_id
    JOIN courses c ON c.id = cc.course_id
    ${templateJoins}
    ${manualJoins}
    ${whereClause}
    ORDER BY cc.id DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(listSql, [...params, limit, offset]);

  return { items: rows, total, page, limit };
}

export async function findStudentCertificates(userId, filters = {}, connection = null) {
  const db = connection || getPool();
  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const countSql = `SELECT COUNT(*) AS total FROM course_certificates WHERE user_id = ?`;
  const [countRows] = await db.query(countSql, [Number(userId)]);
  const total = countRows[0]?.total || 0;

  const caps = await getCertificateSchemaCapabilities({ connection });
  const templateSelect = caps.hasTemplateCols
    ? ', ct.name AS template_name, ct.slug AS template_slug, ctv.version_number AS template_version_number'
    : '';
  const templateJoins = caps.hasTemplateCols
    ? 'LEFT JOIN certificate_templates ct ON ct.id = cc.template_id LEFT JOIN certificate_template_versions ctv ON ctv.id = cc.template_version_id'
    : '';

  const listSql = `
    SELECT 
      cc.*,
      c.slug AS course_slug,
      cb.certificate_type
      ${templateSelect}
    FROM course_certificates cc
    JOIN courses c ON c.id = cc.course_id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    ${templateJoins}
    WHERE cc.user_id = ?
    ORDER BY cc.id DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(listSql, [Number(userId), limit, offset]);

  return { items: rows, total, page, limit };
}

export async function getEnrollmentWithCourseAndUser(enrollmentId, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const sql = `
    SELECT 
      ce.id AS enrollment_id, ce.user_id, ce.course_id, ce.enrollment_status,
      ce.enrolled_at, ce.access_expires_at, ce.completed_at,
      u.name AS user_name, u.email AS user_email,
      c.course_name, c.slug AS course_slug, c.status AS course_status, c.duration_hours,
      (
        SELECT MAX(att.percentage)
        FROM assessment_attempts att
        JOIN assessments a ON a.id = att.assessment_id
        WHERE a.course_id = c.id AND att.user_id = ce.user_id
          AND att.status = 'evaluated' AND att.is_passed = 1
      ) AS best_assessment_percentage,
      cb.certificate_enabled, cb.certificate_type,
      COALESCE(
        (SELECT i1.name
         FROM course_instructors ci1
         JOIN instructors i1 ON i1.id = ci1.instructor_id
         WHERE ci1.course_id = c.id AND ci1.is_primary = 1
         LIMIT 1),
        (SELECT i2.name
         FROM instructors i2
         WHERE i2.id = c.instructor_id
         LIMIT 1)
      ) AS instructor_name
    FROM course_enrollments ce
    JOIN users u ON u.id = ce.user_id
    JOIN courses c ON c.id = ce.course_id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    WHERE ce.id = ?
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(enrollmentId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function getEnrollmentByUserAndCourse(userId, courseId, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const sql = `
    SELECT 
      ce.id AS enrollment_id, ce.user_id, ce.course_id, ce.enrollment_status,
      ce.enrolled_at, ce.access_expires_at, ce.completed_at,
      u.name AS user_name, u.email AS user_email,
      c.course_name, c.slug AS course_slug, c.status AS course_status, c.duration_hours,
      (
        SELECT MAX(att.percentage)
        FROM assessment_attempts att
        JOIN assessments a ON a.id = att.assessment_id
        WHERE a.course_id = c.id AND att.user_id = ce.user_id
          AND att.status = 'evaluated' AND att.is_passed = 1
      ) AS best_assessment_percentage,
      cb.certificate_enabled, cb.certificate_type,
      COALESCE(
        (SELECT i1.name
         FROM course_instructors ci1
         JOIN instructors i1 ON i1.id = ci1.instructor_id
         WHERE ci1.course_id = c.id AND ci1.is_primary = 1
         LIMIT 1),
        (SELECT i2.name
         FROM instructors i2
         WHERE i2.id = c.instructor_id
         LIMIT 1)
      ) AS instructor_name
    FROM course_enrollments ce
    JOIN users u ON u.id = ce.user_id
    JOIN courses c ON c.id = ce.course_id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    WHERE ce.user_id = ? AND ce.course_id = ?
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(courseId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

/**
 * Retrieves student enrollments eligible for certificate evaluation in a single aggregate query
 * (excludes existing active/revoked certificates and returns real lesson/assessment counts).
 */
export async function findStudentEligibleCoursesData(userId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT
      ce.id AS enrollment_id,
      ce.user_id,
      ce.course_id,
      ce.enrollment_status,
      ce.enrolled_at,
      ce.completed_at,
      c.course_name,
      c.slug AS course_slug,
      COALESCE(cb.certificate_enabled, 0) AS certificate_enabled,
      cb.certificate_type,
      COALESCE(
        (SELECT i1.name
         FROM course_instructors ci1
         JOIN instructors i1 ON i1.id = ci1.instructor_id
         WHERE ci1.course_id = c.id AND ci1.is_primary = 1
         LIMIT 1),
        (SELECT i2.name
         FROM instructors i2
         WHERE i2.id = c.instructor_id
         LIMIT 1)
      ) AS instructor_name,
      cc.id AS existing_certificate_id,
      cc.status AS existing_certificate_status,
      (
        SELECT COUNT(*)
        FROM course_lessons cl
        JOIN course_modules cm ON cm.id = cl.module_id
        WHERE cm.course_id = c.id AND cl.is_published = 1 AND cm.is_published = 1
      ) AS total_lessons,
      (
        SELECT COUNT(*)
        FROM lesson_progress lp
        JOIN course_lessons cl ON cl.id = lp.lesson_id
        JOIN course_modules cm ON cm.id = cl.module_id
        WHERE cm.course_id = c.id AND lp.user_id = ce.user_id AND lp.completed = 1
          AND cl.is_published = 1 AND cm.is_published = 1
      ) AS completed_lessons,
      (
        SELECT COUNT(*)
        FROM assessments a
        WHERE a.course_id = c.id AND a.status = 'published'
          AND a.assessment_type IN ('final_assessment', 'module_test')
      ) AS required_typed_assessments_count,
      (
        SELECT COUNT(*)
        FROM assessments a
        WHERE a.course_id = c.id AND a.status = 'published'
          AND a.assessment_type IN ('final_assessment', 'module_test')
          AND EXISTS (
            SELECT 1 FROM assessment_attempts att
            WHERE att.assessment_id = a.id AND att.user_id = ce.user_id
              AND att.status = 'evaluated' AND att.is_passed = 1
          )
      ) AS passed_typed_assessments_count,
      (
        SELECT COUNT(*)
        FROM assessments a
        WHERE a.course_id = c.id AND a.status = 'published'
      ) AS total_published_assessments_count,
      (
        SELECT COUNT(*)
        FROM assessments a
        WHERE a.course_id = c.id AND a.status = 'published'
          AND EXISTS (
            SELECT 1 FROM assessment_attempts att
            WHERE att.assessment_id = a.id AND att.user_id = ce.user_id
              AND att.status = 'evaluated' AND att.is_passed = 1
          )
      ) AS passed_published_assessments_count
    FROM course_enrollments ce
    JOIN courses c ON c.id = ce.course_id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    LEFT JOIN course_certificates cc ON cc.enrollment_id = ce.id
    WHERE ce.user_id = ?
      AND (
        ce.enrollment_status = 'completed'
        OR (
          ce.enrollment_status = 'active'
          AND (ce.access_expires_at IS NULL OR ce.access_expires_at >= CURRENT_TIMESTAMP)
        )
      )
      AND COALESCE(cb.certificate_enabled, 0) = 1
      AND cc.id IS NULL
    ORDER BY ce.updated_at DESC, ce.id DESC
  `;
  const [rows] = await db.query(sql, [Number(userId)]);
  return rows || [];
}

export async function countCourseLessonsAndProgress(userId, courseId, connection = null) {
  const db = connection || getPool();

  const [totalRows] = await db.query(
    `SELECT COUNT(*) AS total 
     FROM course_lessons cl 
     JOIN course_modules cm ON cm.id = cl.module_id 
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1`,
    [Number(courseId)]
  );
  const totalLessons = Number(totalRows[0]?.total || 0);

  const [completedRows] = await db.query(
    `SELECT COUNT(*) AS completed 
     FROM lesson_progress lp 
     JOIN course_lessons cl ON cl.id = lp.lesson_id 
     JOIN course_modules cm ON cm.id = cl.module_id 
     WHERE cm.course_id = ? AND lp.user_id = ? AND lp.completed = 1 AND cl.is_published = 1 AND cm.is_published = 1`,
    [Number(courseId), Number(userId)]
  );
  const completedLessons = Number(completedRows[0]?.completed || 0);

  return { totalLessons, completedLessons };
}

export async function getCourseAssessmentsAndResults(userId, courseId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      a.id AS assessment_id, a.title, a.assessment_type, a.passing_percentage,
      (
        SELECT MAX(att.is_passed)
        FROM assessment_attempts att
        WHERE att.assessment_id = a.id AND att.user_id = ? AND att.status = 'evaluated'
      ) AS has_passed
    FROM assessments a
    WHERE a.course_id = ? AND a.status = 'published'
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(courseId)]);
  return rows.map(r => ({
    assessment_id: r.assessment_id,
    title: r.title,
    assessment_type: r.assessment_type,
    passing_percentage: Number(r.passing_percentage),
    has_passed: Boolean(r.has_passed),
  }));
}

export async function markEnrollmentCompleted(enrollmentId, completedAt = new Date(), connection = null) {
  const db = connection || getPool();
  const sql = `
    UPDATE course_enrollments
    SET 
      enrollment_status = 'completed',
      completed_at = COALESCE(completed_at, ?),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND enrollment_status = 'active'
  `;
  await db.query(sql, [completedAt, Number(enrollmentId)]);
  return true;
}

export async function recordCertificateAudit(actorId, action, certificateId, details = {}, ipAddress = null, connection = null) {
  const db = connection || getPool();
  try {
    const sql = `
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value, ip_address)
      VALUES (?, ?, 'certificate', ?, NULL, ?, ?)
    `;
    await db.query(sql, [
      actorId ? Number(actorId) : null,
      `certificate.${action}`,
      Number(certificateId),
      JSON.stringify(details),
      ipAddress || null,
    ]);
  } catch (err) {
    if (connection) {
      throw err;
    }
    // Non-blocking audit failure for non-transactional reads (e.g., public verification logs)
  }
}

export async function updateCertificateForReissue(certificateId, updateData, connection = null) {
  const db = connection || getPool();
  const caps = await getCertificateSchemaCapabilities({ connection });
  const assignments = ['verification_token = ?', 'updated_at = CURRENT_TIMESTAMP'];
  const params = [updateData.verification_token];

  if (caps.hasPdfStorageCols) {
    assignments.push('pdf_storage_path = ?', 'pdf_sha256 = ?');
    params.push(updateData.pdf_storage_path || null, updateData.pdf_sha256 || null);
  }
  if (caps.hasTemplateCols) {
    assignments.push('template_id = ?', 'template_version_id = ?');
    params.push(
      updateData.template_id ? Number(updateData.template_id) : null,
      updateData.template_version_id ? Number(updateData.template_version_id) : null
    );
  }
  if (caps.hasSnapshotCol) {
    assignments.push('render_snapshot_json = ?');
    params.push(
      updateData.render_snapshot_json ? JSON.stringify(updateData.render_snapshot_json) : null
    );
  }
  if (caps.hasIssuanceModeCol) {
    assignments.push('issuance_mode = ?');
    params.push('reissue');
  }
  if (caps.hasReissueCols) {
    assignments.push('reissue_count = ?', 'last_reissued_at = ?', 'last_reissued_by = ?');
    params.push(
      Number(updateData.reissue_count || 1),
      updateData.last_reissued_at || new Date(),
      updateData.last_reissued_by ? Number(updateData.last_reissued_by) : null
    );
  }
  if (updateData.student_name_snapshot) {
    assignments.push('student_name_snapshot = ?');
    params.push(updateData.student_name_snapshot);
  }
  if (updateData.course_name_snapshot) {
    assignments.push('course_name_snapshot = ?');
    params.push(updateData.course_name_snapshot);
  }
  if (updateData.instructor_name_snapshot) {
    assignments.push('instructor_name_snapshot = ?');
    params.push(updateData.instructor_name_snapshot);
  }
  if (updateData.organization_snapshot) {
    assignments.push('organization_snapshot = ?');
    params.push(updateData.organization_snapshot);
  }

  params.push(Number(certificateId));
  await db.query(
    `UPDATE course_certificates SET ${assignments.join(', ')} WHERE id = ?`,
    params
  );

  return findCertificateById(certificateId, connection);
}

export async function createReissueHistory(entry, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO certificate_reissue_history (
      certificate_id,
      previous_certificate_number,
      previous_verification_token,
      previous_template_version_id,
      new_template_version_id,
      previous_pdf_storage_path,
      previous_pdf_sha256,
      previous_snapshot_json,
      reissue_reason,
      reissued_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      Number(entry.certificate_id),
      String(entry.previous_certificate_number),
      String(entry.previous_verification_token),
      entry.previous_template_version_id ? Number(entry.previous_template_version_id) : null,
      entry.new_template_version_id ? Number(entry.new_template_version_id) : null,
      entry.previous_pdf_storage_path || null,
      entry.previous_pdf_sha256 || null,
      entry.previous_snapshot_json ? JSON.stringify(entry.previous_snapshot_json) : null,
      String(entry.reissue_reason),
      entry.reissued_by ? Number(entry.reissued_by) : null,
    ]
  );

  const [rows] = await db.query(
    `SELECT
      h.id,
      h.certificate_id,
      h.previous_certificate_number,
      h.previous_verification_token,
      h.previous_template_version_id,
      h.new_template_version_id,
      h.previous_pdf_sha256,
      h.previous_snapshot_json,
      h.reissue_reason,
      h.reissued_by,
      h.created_at
    FROM certificate_reissue_history h
    WHERE h.id = ?
    LIMIT 1`,
    [result.insertId]
  );
  return rows && rows.length > 0 ? rows[0] : null;
}

export async function findReissueHistoryByCertificateId(certificateId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT
      h.id,
      h.certificate_id,
      h.previous_certificate_number,
      h.previous_verification_token,
      h.previous_template_version_id,
      prev_v.version_number AS previous_template_version_number,
      h.new_template_version_id,
      new_v.version_number AS new_template_version_number,
      h.previous_pdf_sha256,
      h.previous_snapshot_json,
      h.reissue_reason,
      h.reissued_by,
      u.name AS reissued_by_name,
      u.email AS reissued_by_email,
      h.created_at
    FROM certificate_reissue_history h
    LEFT JOIN certificate_template_versions prev_v ON prev_v.id = h.previous_template_version_id
    LEFT JOIN certificate_template_versions new_v ON new_v.id = h.new_template_version_id
    LEFT JOIN users u ON u.id = h.reissued_by
    WHERE h.certificate_id = ?
    ORDER BY h.created_at DESC, h.id DESC`,
    [Number(certificateId)]
  );
  return rows || [];
}

export async function findReissueHistoryByPreviousToken(token, connection = null) {
  if (!token) return null;
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT
      h.id,
      h.certificate_id,
      h.created_at,
      cc.certificate_number AS current_certificate_number,
      cc.course_name_snapshot,
      cc.status AS current_status
    FROM certificate_reissue_history h
    JOIN course_certificates cc ON cc.id = h.certificate_id
    WHERE h.previous_verification_token = ?
    ORDER BY h.id DESC
    LIMIT 1`,
    [String(token).trim()]
  );
  return rows && rows.length > 0 ? rows[0] : null;
}

export async function findCertificateAuditLogs(
  certificateId,
  { page = 1, limit = 25 } = {},
  connection = null
) {
  const db = connection || getPool();
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const offset = (safePage - 1) * safeLimit;

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM audit_logs WHERE entity_type = 'certificate' AND entity_id = ?`,
    [Number(certificateId)]
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT
      al.id,
      al.actor_id,
      al.action,
      al.entity_type,
      al.entity_id,
      al.old_value,
      al.new_value,
      al.ip_address,
      al.created_at,
      u.name AS actor_name,
      u.role AS actor_role
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.actor_id
    WHERE al.entity_type = 'certificate' AND al.entity_id = ?
    ORDER BY al.id DESC
    LIMIT ? OFFSET ?`,
    [Number(certificateId), safeLimit, offset]
  );

  return { items: rows || [], total, page: safePage, limit: safeLimit };
}
