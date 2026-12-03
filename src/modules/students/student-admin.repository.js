import { getPool } from '../../config/db.js';
import { formatAdminEnrollmentRow } from '../enrollments/enrollment.repository.js';

/**
 * Search and paginate student accounts (`role = 'user'`).
 * Matches name, email, phone, or user ID.
 */
export async function findAdminStudents({
  page = 1,
  limit = 10,
  search = '',
  status = 'all',
  course_id = undefined,
} = {}) {
  const pool = getPool();
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
  const offset = (safePage - 1) * safeLimit;

  const conditions = ["u.role = 'user'", 'u.deleted_at IS NULL'];
  const params = [];

  if (status && status !== 'all') {
    conditions.push('u.status = ?');
    params.push(status);
  }

  const trimmedSearch = search ? String(search).trim() : '';
  if (trimmedSearch) {
    conditions.push(
      '(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR CAST(u.id AS CHAR) LIKE ?)'
    );
    const term = `%${trimmedSearch}%`;
    params.push(term, term, term, term);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM users u ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const courseSelect = course_id
    ? `, EXISTS(SELECT 1 FROM course_enrollments ce2 WHERE ce2.user_id = u.id AND ce2.course_id = ?) AS is_enrolled_in_course`
    : `, 0 AS is_enrolled_in_course`;
  const selectParams = course_id ? [Number(course_id)] : [];

  const orderClause = trimmedSearch
    ? 'ORDER BY CASE WHEN CAST(u.id AS CHAR) = ? THEN 0 ELSE 1 END, u.created_at DESC, u.id DESC'
    : 'ORDER BY u.created_at DESC, u.id DESC';
  const orderParams = trimmedSearch ? [trimmedSearch] : [];

  const [rows] = await pool.query(
    `SELECT
      u.id,
      u.name,
      u.email,
      u.phone,
      u.status,
      u.avatar_url,
      u.created_at,
      (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.user_id = u.id) AS enrollment_count
      ${courseSelect}
     FROM users u
     ${whereClause}
     ${orderClause}
     LIMIT ? OFFSET ?`,
    [...selectParams, ...params, ...orderParams, safeLimit, offset]
  );

  const items = rows.map((r) => ({
    id: Number(r.id),
    name: r.name || null,
    email: r.email || null,
    phone: r.phone || null,
    status: r.status,
    avatar_url: r.avatar_url || null,
    enrollment_count: Number(r.enrollment_count || 0),
    is_enrolled_in_course: Boolean(r.is_enrolled_in_course),
    created_at: r.created_at,
  }));

  return { items, total };
}

/**
 * Retrieve full student profile and enrollment history by user ID.
 */
export async function findAdminStudentProfileById(studentId) {
  const pool = getPool();
  const [userRows] = await pool.query(
    `SELECT id, name, email, phone, role, status, avatar_url, email_verified, last_login_at, created_at, updated_at
     FROM users
     WHERE id = ? AND role = 'user' AND deleted_at IS NULL`,
    [studentId]
  );
  if (userRows.length === 0) return null;

  const u = userRows[0];
  const [enrollmentRows] = await pool.query(
    `SELECT
      ce.id, ce.user_id, ce.course_id, ce.batch_id, ce.enrolled_by,
      ce.enrollment_source, ce.enrollment_status, ce.enrolled_at,
      ce.access_expires_at, ce.completed_at, ce.notes, ce.created_at, ce.updated_at,
      u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
      c.course_name, c.slug AS course_slug, c.course_code,
      cb.batch_name,
      au.name AS enrolled_by_name
     FROM course_enrollments ce
     JOIN users u ON u.id = ce.user_id
     JOIN courses c ON c.id = ce.course_id
     LEFT JOIN course_batches cb ON cb.id = ce.batch_id
     LEFT JOIN users au ON au.id = ce.enrolled_by
     WHERE ce.user_id = ?
     ORDER BY ce.enrolled_at DESC, ce.id DESC`,
    [studentId]
  );

  const enrollments = enrollmentRows.map(formatAdminEnrollmentRow);
  const activeCount = enrollments.filter((e) => e.enrollment_status === 'active').length;
  const completedCount = enrollments.filter((e) => e.enrollment_status === 'completed').length;

  return {
    student: {
      id: Number(u.id),
      name: u.name || null,
      email: u.email || null,
      phone: u.phone || null,
      role: u.role,
      status: u.status,
      avatar_url: u.avatar_url || null,
      email_verified: Boolean(u.email_verified),
      last_login_at: u.last_login_at || null,
      created_at: u.created_at,
      updated_at: u.updated_at,
    },
    enrollments,
    summary: {
      total_enrollments: enrollments.length,
      active_enrollments: activeCount,
      completed_enrollments: completedCount,
    },
  };
}

export default {
  findAdminStudents,
  findAdminStudentProfileById,
};
