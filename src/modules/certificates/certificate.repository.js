import { getPool } from '../../config/db.js';
import { BRAND_CONFIG } from '../../config/brand.js';

export async function findCertificateById(id, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      cc.*,
      u.full_name AS current_student_name,
      u.email AS student_email,
      c.course_name AS current_course_name,
      c.slug AS course_slug,
      ce.enrolled_at,
      ce.enrollment_status
    FROM course_certificates cc
    JOIN users u ON u.id = cc.user_id
    JOIN courses c ON c.id = cc.course_id
    JOIN course_enrollments ce ON ce.id = cc.enrollment_id
    WHERE cc.id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(id)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function findCertificateByIdentifier(identifier, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      cc.*,
      c.slug AS course_slug
    FROM course_certificates cc
    JOIN courses c ON c.id = cc.course_id
    WHERE cc.certificate_number = ? OR cc.verification_token = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [String(identifier).trim(), String(identifier).trim()]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function findCertificateByEnrollment(enrollmentId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT cc.*
    FROM course_certificates cc
    WHERE cc.enrollment_id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(enrollmentId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function createCertificate(data, connection = null) {
  const db = connection || getPool();
  const sql = `
    INSERT INTO course_certificates (
      certificate_number, verification_token, enrollment_id,
      user_id, course_id, student_name_snapshot, course_name_snapshot,
      organization_snapshot, instructor_name_snapshot,
      course_completed_at, issued_at, status, metadata
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const [result] = await db.query(sql, [
    data.certificate_number,
    data.verification_token,
    Number(data.enrollment_id),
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
  ]);

  return findCertificateById(result.insertId, connection);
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
  if (filters.status) {
    conditions.push('cc.status = ?');
    params.push(filters.status);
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

  const listSql = `
    SELECT 
      cc.*,
      u.email AS student_email,
      c.slug AS course_slug
    FROM course_certificates cc
    JOIN users u ON u.id = cc.user_id
    JOIN courses c ON c.id = cc.course_id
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

  const listSql = `
    SELECT 
      cc.*,
      c.slug AS course_slug
    FROM course_certificates cc
    JOIN courses c ON c.id = cc.course_id
    WHERE cc.user_id = ?
    ORDER BY cc.id DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(listSql, [Number(userId), limit, offset]);

  return { items: rows, total, page, limit };
}

export async function getEnrollmentWithCourseAndUser(enrollmentId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      ce.id AS enrollment_id, ce.user_id, ce.course_id, ce.enrollment_status,
      ce.enrolled_at, ce.access_expires_at, ce.completed_at,
      u.full_name AS user_name, u.email AS user_email,
      c.course_name, c.slug AS course_slug, c.status AS course_status,
      cb.certificate_enabled, cb.certificate_type,
      (SELECT u2.full_name FROM users u2 WHERE u2.id = c.instructor_id LIMIT 1) AS instructor_name
    FROM course_enrollments ce
    JOIN users u ON u.id = ce.user_id
    JOIN courses c ON c.id = ce.course_id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    WHERE ce.id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(enrollmentId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function getEnrollmentByUserAndCourse(userId, courseId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      ce.id AS enrollment_id, ce.user_id, ce.course_id, ce.enrollment_status,
      ce.enrolled_at, ce.access_expires_at, ce.completed_at,
      u.full_name AS user_name, u.email AS user_email,
      c.course_name, c.slug AS course_slug, c.status AS course_status,
      cb.certificate_enabled, cb.certificate_type,
      (SELECT u2.full_name FROM users u2 WHERE u2.id = c.instructor_id LIMIT 1) AS instructor_name
    FROM course_enrollments ce
    JOIN users u ON u.id = ce.user_id
    JOIN courses c ON c.id = ce.course_id
    LEFT JOIN course_benefits cb ON cb.course_id = c.id
    WHERE ce.user_id = ? AND ce.course_id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(courseId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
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
  } catch {
    // Non-blocking audit failure
  }
}
