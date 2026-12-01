import { getPool } from '../../config/db.js';

// ---------------------------------------------------------------------------
// 0. Authorization & Relationship Verification Queries
// ---------------------------------------------------------------------------

export async function isInstructorAuthorizedForCourse(userId, userRole, courseId, connection = null) {
  if (['admin', 'super_admin'].includes(userRole)) return true;
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT 1 FROM courses c
     LEFT JOIN course_instructors ci ON ci.course_id = c.id AND ci.instructor_id = ?
     WHERE c.id = ? AND (c.instructor_id = ? OR ci.instructor_id = ?)
     LIMIT 1`,
    [Number(userId), Number(courseId), Number(userId), Number(userId)]
  );
  return rows.length > 0;
}

export async function isStudentEnrolledInCourse(userId, courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, batch_id, enrollment_status, access_expires_at
     FROM course_enrollments
     WHERE user_id = ? AND course_id = ?
     LIMIT 1`,
    [Number(userId), Number(courseId)]
  );
  if (!rows || rows.length === 0) return { enrolled: false, reason: 'not_enrolled' };
  const r = rows[0];
  if (r.enrollment_status === 'cancelled') return { enrolled: false, reason: 'cancelled' };
  if (r.enrollment_status === 'expired' || (r.access_expires_at && new Date() > new Date(r.access_expires_at))) {
    return { enrolled: false, reason: 'expired' };
  }
  return { enrolled: true, status: r.enrollment_status, batch_id: r.batch_id ? Number(r.batch_id) : null };
}

export async function isBatchInCourse(batchId, courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, batch_name, status FROM course_batches WHERE id = ? AND course_id = ? LIMIT 1`,
    [Number(batchId), Number(courseId)]
  );
  return rows.length > 0;
}

export async function isModuleInCourse(moduleId, courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id FROM course_modules WHERE id = ? AND course_id = ? LIMIT 1`,
    [Number(moduleId), Number(courseId)]
  );
  return rows.length > 0;
}

export async function isLessonInCourse(lessonId, courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT cl.id, cl.title
     FROM course_lessons cl
     JOIN course_modules cm ON cl.module_id = cm.id
     WHERE cl.id = ? AND cm.course_id = ?
     LIMIT 1`,
    [Number(lessonId), Number(courseId)]
  );
  return rows.length > 0;
}

export async function getInstructorAssignedCourseIds(instructorId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT DISTINCT c.id
     FROM courses c
     LEFT JOIN course_instructors ci ON ci.course_id = c.id
     WHERE c.instructor_id = ? OR ci.instructor_id = ?`,
    [Number(instructorId), Number(instructorId)]
  );
  return rows.map((r) => Number(r.id));
}

export async function getStudentEnrolledCourseIds(studentId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT DISTINCT course_id
     FROM course_enrollments
     WHERE user_id = ? AND enrollment_status = 'active'`,
    [Number(studentId)]
  );
  return rows.map((r) => Number(r.course_id));
}

export async function getEnrolledStudentUserIds(courseId, batchId = null, connection = null) {
  const db = connection || getPool();
  const conditions = ["course_id = ?", "enrollment_status = 'active'"];
  const params = [Number(courseId)];

  if (batchId) {
    conditions.push('(batch_id = ? OR batch_id IS NULL)');
    params.push(Number(batchId));
  }

  const [rows] = await db.query(
    `SELECT DISTINCT user_id FROM course_enrollments WHERE ${conditions.join(' AND ')}`,
    params
  );
  return rows.map((r) => Number(r.user_id));
}

// ---------------------------------------------------------------------------
// 1. Session CRUD & Lifecycle Queries
// ---------------------------------------------------------------------------

export async function createSession(data, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO live_sessions (
       course_id, batch_id, module_id, lesson_id, instructor_id,
       title, description, scheduled_start_at, scheduled_end_at, duration_minutes,
       timezone, meeting_provider, meeting_url, meeting_id, meeting_passcode,
       max_participants, status, created_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, NOW(), NOW())`,
    [
      data.course_id,
      data.batch_id || null,
      data.module_id || null,
      data.lesson_id || null,
      data.instructor_id,
      data.title,
      data.description || null,
      data.scheduled_start_at,
      data.scheduled_end_at,
      data.duration_minutes,
      data.timezone || 'Asia/Kolkata',
      data.meeting_provider || 'custom',
      data.meeting_url,
      data.meeting_id || null,
      data.meeting_passcode || null,
      data.max_participants || null,
      data.created_by,
    ]
  );
  return res.insertId;
}

export async function getSessionById(sessionId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT s.*,
            c.title AS course_title,
            cb.batch_name,
            u.name AS instructor_name,
            u.email AS instructor_email,
            cl.title AS lesson_title
     FROM live_sessions s
     JOIN courses c ON s.course_id = c.id
     JOIN users u ON s.instructor_id = u.id
     LEFT JOIN course_batches cb ON s.batch_id = cb.id
     LEFT JOIN course_lessons cl ON s.lesson_id = cl.id
     WHERE s.id = ?
     LIMIT 1`,
    [Number(sessionId)]
  );
  return rows[0] || null;
}

export async function updateSession(sessionId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  const allowed = [
    'title',
    'description',
    'scheduled_start_at',
    'scheduled_end_at',
    'duration_minutes',
    'timezone',
    'meeting_provider',
    'meeting_url',
    'meeting_id',
    'meeting_passcode',
    'recording_url',
    'recording_duration_minutes',
    'recording_available_at',
    'status',
    'cancellation_reason',
    'max_participants',
    'actual_start_at',
    'actual_end_at',
  ];

  for (const key of allowed) {
    if (updates[key] !== undefined) {
      fields.push(`${key} = ?`);
      params.push(updates[key]);
    }
  }

  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(sessionId));

  const [res] = await db.query(
    `UPDATE live_sessions SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
  return res.affectedRows > 0;
}

export async function listSessions(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.course_id) {
    conditions.push('s.course_id = ?');
    params.push(Number(filters.course_id));
  } else if (filters.course_ids && filters.course_ids.length > 0) {
    conditions.push(`s.course_id IN (${filters.course_ids.map(() => '?').join(', ')})`);
    params.push(...filters.course_ids.map(Number));
  }

  if (filters.batch_id) {
    conditions.push('(s.batch_id = ? OR s.batch_id IS NULL)');
    params.push(Number(filters.batch_id));
  }

  if (filters.instructor_id) {
    conditions.push('s.instructor_id = ?');
    params.push(Number(filters.instructor_id));
  }

  if (filters.status && filters.status !== 'all') {
    conditions.push('s.status = ?');
    params.push(filters.status);
  }

  if (filters.from_date) {
    conditions.push('s.scheduled_start_at >= ?');
    params.push(filters.from_date);
  }

  if (filters.to_date) {
    conditions.push('s.scheduled_start_at <= ?');
    params.push(filters.to_date);
  }

  if (filters.upcoming_only) {
    conditions.push("s.status IN ('scheduled', 'live') AND s.scheduled_end_at >= NOW()");
  }

  if (filters.past_only) {
    conditions.push("s.status = 'completed' OR s.scheduled_end_at < NOW()");
  }

  let orderBy = 's.scheduled_start_at ASC';
  if (filters.sort === 'start_desc') {
    orderBy = 's.scheduled_start_at DESC';
  } else if (filters.sort === 'created_desc') {
    orderBy = 's.created_at DESC';
  }

  const limit = Math.max(1, Math.min(50, Number(filters.limit || 20)));
  const offset = Math.max(0, (Number(filters.page || 1) - 1) * limit);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await db.query(
    `SELECT s.id, s.course_id, s.batch_id, s.module_id, s.lesson_id, s.instructor_id,
            s.title, s.description, s.scheduled_start_at, s.scheduled_end_at, s.duration_minutes,
            s.timezone, s.meeting_provider, s.status, s.max_participants,
            s.actual_start_at, s.actual_end_at, s.recording_duration_minutes,
            CASE WHEN s.recording_url IS NOT NULL THEN 1 ELSE 0 END AS has_recording,
            c.title AS course_title,
            cb.batch_name,
            u.name AS instructor_name
     FROM live_sessions s
     JOIN courses c ON s.course_id = c.id
     JOIN users u ON s.instructor_id = u.id
     LEFT JOIN course_batches cb ON s.batch_id = cb.id
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return rows;
}

export async function countSessions(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.course_id) {
    conditions.push('s.course_id = ?');
    params.push(Number(filters.course_id));
  } else if (filters.course_ids && filters.course_ids.length > 0) {
    conditions.push(`s.course_id IN (${filters.course_ids.map(() => '?').join(', ')})`);
    params.push(...filters.course_ids.map(Number));
  }

  if (filters.batch_id) {
    conditions.push('(s.batch_id = ? OR s.batch_id IS NULL)');
    params.push(Number(filters.batch_id));
  }

  if (filters.instructor_id) {
    conditions.push('s.instructor_id = ?');
    params.push(Number(filters.instructor_id));
  }

  if (filters.status && filters.status !== 'all') {
    conditions.push('s.status = ?');
    params.push(filters.status);
  }

  if (filters.from_date) {
    conditions.push('s.scheduled_start_at >= ?');
    params.push(filters.from_date);
  }

  if (filters.to_date) {
    conditions.push('s.scheduled_start_at <= ?');
    params.push(filters.to_date);
  }

  if (filters.upcoming_only) {
    conditions.push("s.status IN ('scheduled', 'live') AND s.scheduled_end_at >= NOW()");
  }

  if (filters.past_only) {
    conditions.push("s.status = 'completed' OR s.scheduled_end_at < NOW()");
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await db.query(
    `SELECT COUNT(*) AS total FROM live_sessions s ${whereClause}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

// ---------------------------------------------------------------------------
// 2. Attendance Tracking Queries
// ---------------------------------------------------------------------------

export async function recordAttendanceEvent(eventData, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO live_session_attendance_events (
       session_id, user_id, event_type, event_timestamp, ip_address, user_agent, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, NOW())`,
    [
      eventData.session_id,
      eventData.user_id,
      eventData.event_type,
      eventData.event_timestamp || new Date(),
      eventData.ip_address || null,
      eventData.user_agent || null,
    ]
  );
  return res.insertId;
}

export async function getAttendanceRecord(sessionId, userId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT * FROM live_session_attendance WHERE session_id = ? AND user_id = ? LIMIT 1`,
    [Number(sessionId), Number(userId)]
  );
  return rows[0] || null;
}

export async function upsertAttendanceOnJoin(sessionId, userId, joinTime = new Date(), connection = null) {
  const db = connection || getPool();
  await db.query(
    `INSERT INTO live_session_attendance (
       session_id, user_id, first_joined_at, last_joined_at, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 'partial', NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       last_joined_at = VALUES(last_joined_at),
       updated_at = NOW()`,
    [Number(sessionId), Number(userId), joinTime, joinTime]
  );
}

export async function updateAttendanceOnLeave(
  sessionId,
  userId,
  leaveTime = new Date(),
  durationIncrementSeconds = 0,
  percentage = 0,
  status = 'partial',
  connection = null
) {
  const db = connection || getPool();
  await db.query(
    `UPDATE live_session_attendance
     SET last_left_at = ?,
         total_duration_seconds = total_duration_seconds + ?,
         attendance_percentage = ?,
         status = CASE WHEN is_manually_corrected = 1 THEN status ELSE ? END,
         updated_at = NOW()
     WHERE session_id = ? AND user_id = ?`,
    [
      leaveTime,
      Number(durationIncrementSeconds),
      Number(percentage),
      status,
      Number(sessionId),
      Number(userId),
    ]
  );
}

export async function listAttendanceForSession(sessionId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT a.*,
            u.name AS student_name,
            u.email AS student_email
     FROM live_session_attendance a
     JOIN users u ON a.user_id = u.id
     WHERE a.session_id = ?
     ORDER BY a.total_duration_seconds DESC, a.first_joined_at ASC`,
    [Number(sessionId)]
  );
  return rows;
}

export async function listStudentAttendanceHistory(studentId, filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['a.user_id = ?'];
  const params = [Number(studentId)];

  if (filters.course_id) {
    conditions.push('s.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (filters.status) {
    conditions.push('a.status = ?');
    params.push(filters.status);
  }

  const limit = Math.max(1, Math.min(50, Number(filters.limit || 20)));
  const offset = Math.max(0, (Number(filters.page || 1) - 1) * limit);

  const [rows] = await db.query(
    `SELECT a.*,
            s.title AS session_title,
            s.scheduled_start_at,
            s.scheduled_end_at,
            s.duration_minutes,
            s.status AS session_status,
            s.recording_url,
            c.title AS course_title
     FROM live_session_attendance a
     JOIN live_sessions s ON a.session_id = s.id
     JOIN courses c ON s.course_id = c.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.scheduled_start_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return rows;
}

export async function countStudentAttendanceHistory(studentId, filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['a.user_id = ?'];
  const params = [Number(studentId)];

  if (filters.course_id) {
    conditions.push('s.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (filters.status) {
    conditions.push('a.status = ?');
    params.push(filters.status);
  }

  const [rows] = await db.query(
    `SELECT COUNT(*) AS total
     FROM live_session_attendance a
     JOIN live_sessions s ON a.session_id = s.id
     WHERE ${conditions.join(' AND ')}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

export async function correctAttendance(sessionId, userId, status, correctedBy, reason, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `UPDATE live_session_attendance
     SET status = ?,
         is_manually_corrected = 1,
         corrected_by = ?,
         correction_reason = ?,
         updated_at = NOW()
     WHERE session_id = ? AND user_id = ?`,
    [status, Number(correctedBy), reason, Number(sessionId), Number(userId)]
  );
  return res.affectedRows > 0;
}

export async function countActiveParticipantsInSession(sessionId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT COUNT(DISTINCT user_id) AS total FROM live_session_attendance WHERE session_id = ?`,
    [Number(sessionId)]
  );
  return Number(rows[0]?.total || 0);
}

// ---------------------------------------------------------------------------
// 3. Analytics Queries
// ---------------------------------------------------------------------------

export async function getCourseSessionAnalytics(courseId, connection = null) {
  const db = connection || getPool();
  const [stats] = await db.query(
    `SELECT
       COUNT(*) AS total_sessions,
       SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled_sessions,
       SUM(CASE WHEN status = 'live' THEN 1 ELSE 0 END) AS live_sessions,
       SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_sessions,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_sessions,
       SUM(CASE WHEN recording_url IS NOT NULL THEN 1 ELSE 0 END) AS recorded_sessions
     FROM live_sessions
     WHERE course_id = ?`,
    [Number(courseId)]
  );

  const [attStats] = await db.query(
    `SELECT
       COUNT(DISTINCT a.user_id) AS unique_attendees,
       COUNT(a.id) AS total_attendances,
       SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present_count,
       AVG(a.attendance_percentage) AS avg_attendance_percentage,
       AVG(a.total_duration_seconds) AS avg_duration_seconds
     FROM live_session_attendance a
     JOIN live_sessions s ON a.session_id = s.id
     WHERE s.course_id = ?`,
    [Number(courseId)]
  );

  const s = stats[0] || {};
  const a = attStats[0] || {};

  return {
    course_id: Number(courseId),
    total_sessions: Number(s.total_sessions || 0),
    scheduled_sessions: Number(s.scheduled_sessions || 0),
    live_sessions: Number(s.live_sessions || 0),
    completed_sessions: Number(s.completed_sessions || 0),
    cancelled_sessions: Number(s.cancelled_sessions || 0),
    recorded_sessions: Number(s.recorded_sessions || 0),
    unique_attendees: Number(a.unique_attendees || 0),
    average_attendance_percentage: Number(Number(a.avg_attendance_percentage || 0).toFixed(2)),
    average_duration_minutes: Number(Number((a.avg_duration_seconds || 0) / 60).toFixed(1)),
  };
}

export async function getInstructorSessionAnalytics(instructorId, assignedCourseIds = [], connection = null) {
  const db = connection || getPool();
  const [stats] = await db.query(
    `SELECT
       COUNT(*) AS total_sessions_scheduled,
       SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS sessions_conducted,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS sessions_cancelled,
       SUM(duration_minutes) AS total_scheduled_minutes
     FROM live_sessions
     WHERE instructor_id = ?`,
    [Number(instructorId)]
  );

  const [attStats] = await db.query(
    `SELECT
       COUNT(DISTINCT a.user_id) AS total_students_taught,
       AVG(a.attendance_percentage) AS avg_student_attendance
     FROM live_session_attendance a
     JOIN live_sessions s ON a.session_id = s.id
     WHERE s.instructor_id = ?`,
    [Number(instructorId)]
  );

  const s = stats[0] || {};
  const a = attStats[0] || {};

  return {
    instructor_id: Number(instructorId),
    assigned_courses_count: assignedCourseIds.length,
    total_sessions_scheduled: Number(s.total_sessions_scheduled || 0),
    sessions_conducted: Number(s.sessions_conducted || 0),
    sessions_cancelled: Number(s.sessions_cancelled || 0),
    total_teaching_minutes: Number(s.total_scheduled_minutes || 0),
    total_unique_students_taught: Number(a.total_students_taught || 0),
    average_student_attendance_percentage: Number(Number(a.avg_student_attendance || 0).toFixed(2)),
  };
}

export async function getStudentSessionAnalytics(studentId, connection = null) {
  const db = connection || getPool();
  const [attStats] = await db.query(
    `SELECT
       COUNT(*) AS total_sessions_attended,
       SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present_count,
       SUM(CASE WHEN a.status = 'partial' THEN 1 ELSE 0 END) AS partial_count,
       SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent_count,
       SUM(a.total_duration_seconds) AS total_duration_seconds,
       AVG(a.attendance_percentage) AS overall_attendance_percentage
     FROM live_session_attendance a
     WHERE a.user_id = ?`,
    [Number(studentId)]
  );

  const a = attStats[0] || {};
  const totalAttended = Number(a.total_sessions_attended || 0);

  return {
    student_id: Number(studentId),
    total_sessions_attended: totalAttended,
    present_sessions: Number(a.present_count || 0),
    partial_sessions: Number(a.partial_count || 0),
    absent_sessions: Number(a.absent_count || 0),
    total_learning_minutes: Math.round(Number(a.total_duration_seconds || 0) / 60),
    average_attendance_percentage: Number(Number(a.overall_attendance_percentage || 0).toFixed(2)),
  };
}

export async function markLessonCompletedForStudent(lessonId, userId, connection = null) {
  const db = connection || getPool();
  await db.query(
    `INSERT INTO lesson_progress (user_id, lesson_id, completed, created_at, updated_at)
     VALUES (?, ?, 1, NOW(), NOW())
     ON DUPLICATE KEY UPDATE completed = 1, updated_at = NOW()`,
    [Number(userId), Number(lessonId)]
  );
}

export default {
  isInstructorAuthorizedForCourse,
  isStudentEnrolledInCourse,
  isBatchInCourse,
  isModuleInCourse,
  isLessonInCourse,
  getInstructorAssignedCourseIds,
  getStudentEnrolledCourseIds,
  getEnrolledStudentUserIds,
  createSession,
  getSessionById,
  updateSession,
  listSessions,
  countSessions,
  recordAttendanceEvent,
  getAttendanceRecord,
  upsertAttendanceOnJoin,
  updateAttendanceOnLeave,
  listAttendanceForSession,
  listStudentAttendanceHistory,
  countStudentAttendanceHistory,
  correctAttendance,
  countActiveParticipantsInSession,
  getCourseSessionAnalytics,
  getInstructorSessionAnalytics,
  getStudentSessionAnalytics,
  markLessonCompletedForStudent,
};
