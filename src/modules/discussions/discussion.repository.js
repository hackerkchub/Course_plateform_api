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
    `SELECT id, enrollment_status, access_expires_at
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
  return { enrolled: true, status: r.enrollment_status };
}

export async function isCoursePublished(courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, title, is_published, status FROM courses WHERE id = ? LIMIT 1`,
    [Number(courseId)]
  );
  if (!rows || rows.length === 0) return { exists: false, published: false };
  const c = rows[0];
  const isPub = c.is_published === 1 || c.status === 'published';
  return { exists: true, published: isPub, title: c.title };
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

export async function isAssignmentInCourse(assignmentId, courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, title FROM course_assignments WHERE id = ? AND course_id = ? LIMIT 1`,
    [Number(assignmentId), Number(courseId)]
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
     WHERE user_id = ? AND enrollment_status NOT IN ('cancelled', 'expired')`,
    [Number(studentId)]
  );
  return rows.map((r) => Number(r.course_id));
}

// ---------------------------------------------------------------------------
// 1. Thread CRUD & Query Operations
// ---------------------------------------------------------------------------

export async function createThread(threadData, connection = null) {
  const db = connection || getPool();
  const tagsJson = threadData.tags ? JSON.stringify(threadData.tags) : null;
  const [result] = await db.query(
    `INSERT INTO discussion_threads (
       course_id, module_id, lesson_id, assignment_id, user_id,
       thread_type, title, body, tags, status, is_pinned, is_locked,
       view_count, reply_count, upvote_count, moderation_status,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 'approved', NOW(), NOW())`,
    [
      threadData.course_id,
      threadData.module_id || null,
      threadData.lesson_id || null,
      threadData.assignment_id || null,
      threadData.user_id,
      threadData.thread_type || 'doubt',
      threadData.title,
      threadData.body,
      tagsJson,
      threadData.status || 'open',
      threadData.is_pinned ? 1 : 0,
      threadData.is_locked ? 1 : 0,
    ]
  );
  return result.insertId;
}

export async function getThreadById(threadId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT t.*,
            u.name AS creator_name,
            u.email AS creator_email,
            u.role AS creator_role,
            c.title AS course_title,
            cl.title AS lesson_title,
            ca.title AS assignment_title
     FROM discussion_threads t
     JOIN users u ON t.user_id = u.id
     JOIN courses c ON t.course_id = c.id
     LEFT JOIN course_lessons cl ON t.lesson_id = cl.id
     LEFT JOIN course_assignments ca ON t.assignment_id = ca.id
     WHERE t.id = ? AND t.deleted_at IS NULL
     LIMIT 1`,
    [Number(threadId)]
  );
  if (!rows || rows.length === 0) return null;
  const t = rows[0];
  if (typeof t.tags === 'string') {
    try {
      t.tags = JSON.parse(t.tags);
    } catch {
      t.tags = [];
    }
  }
  return t;
}

export async function updateThread(threadId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  if (updates.title !== undefined) {
    fields.push('title = ?');
    params.push(updates.title);
  }
  if (updates.body !== undefined) {
    fields.push('body = ?');
    params.push(updates.body);
  }
  if (updates.tags !== undefined) {
    fields.push('tags = ?');
    params.push(updates.tags ? JSON.stringify(updates.tags) : null);
  }
  if (updates.status !== undefined) {
    fields.push('status = ?');
    params.push(updates.status);
  }
  if (updates.is_pinned !== undefined) {
    fields.push('is_pinned = ?');
    params.push(updates.is_pinned ? 1 : 0);
  }
  if (updates.is_locked !== undefined) {
    fields.push('is_locked = ?');
    params.push(updates.is_locked ? 1 : 0);
  }
  if (updates.accepted_reply_id !== undefined) {
    fields.push('accepted_reply_id = ?');
    params.push(updates.accepted_reply_id || null);
  }

  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(threadId));

  const [res] = await db.query(
    `UPDATE discussion_threads SET ${fields.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
    params
  );
  return res.affectedRows > 0;
}

export async function softDeleteThread(threadId, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `UPDATE discussion_threads SET deleted_at = NOW(), updated_at = NOW() WHERE id = ? AND deleted_at IS NULL`,
    [Number(threadId)]
  );
  return res.affectedRows > 0;
}

export async function incrementViewCount(threadId, connection = null) {
  const db = connection || getPool();
  await db.query(
    `UPDATE discussion_threads SET view_count = view_count + 1 WHERE id = ? AND deleted_at IS NULL`,
    [Number(threadId)]
  );
}

export async function listThreads(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['t.deleted_at IS NULL'];
  const params = [];

  if (filters.course_id) {
    conditions.push('t.course_id = ?');
    params.push(Number(filters.course_id));
  } else if (filters.course_ids && Array.isArray(filters.course_ids) && filters.course_ids.length > 0) {
    conditions.push(`t.course_id IN (${filters.course_ids.map(() => '?').join(', ')})`);
    params.push(...filters.course_ids.map(Number));
  }

  if (filters.lesson_id) {
    conditions.push('t.lesson_id = ?');
    params.push(Number(filters.lesson_id));
  }
  if (filters.assignment_id) {
    conditions.push('t.assignment_id = ?');
    params.push(Number(filters.assignment_id));
  }
  if (filters.thread_type && filters.thread_type !== 'all') {
    conditions.push('t.thread_type = ?');
    params.push(filters.thread_type);
  }
  if (filters.status && filters.status !== 'all') {
    conditions.push('t.status = ?');
    params.push(filters.status);
  }
  if (filters.unanswered_only) {
    conditions.push('t.reply_count = 0');
  }
  if (filters.user_id) {
    conditions.push('t.user_id = ?');
    params.push(Number(filters.user_id));
  }
  if (filters.exclude_hidden) {
    conditions.push("t.moderation_status != 'hidden'");
  }
  if (filters.search) {
    conditions.push('(t.title LIKE ? OR t.body LIKE ?)');
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }
  if (filters.tag) {
    conditions.push('JSON_CONTAINS(t.tags, ?)');
    params.push(JSON.stringify(filters.tag));
  }

  // Sorting
  let orderBy = 't.is_pinned DESC, t.updated_at DESC';
  if (filters.sort === 'most_replies') {
    orderBy = 't.is_pinned DESC, t.reply_count DESC, t.updated_at DESC';
  } else if (filters.sort === 'most_upvotes') {
    orderBy = 't.is_pinned DESC, t.upvote_count DESC, t.updated_at DESC';
  } else if (filters.sort === 'oldest') {
    orderBy = 't.is_pinned DESC, t.created_at ASC';
  }

  const limit = Math.max(1, Math.min(50, Number(filters.limit || 20)));
  const offset = Math.max(0, (Number(filters.page || 1) - 1) * limit);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await db.query(
    `SELECT t.id, t.course_id, t.lesson_id, t.assignment_id, t.user_id,
            t.thread_type, t.title,
            SUBSTRING(t.body, 1, 200) AS preview,
            t.tags, t.status, t.is_pinned, t.is_locked,
            t.view_count, t.reply_count, t.upvote_count,
            t.accepted_reply_id, t.moderation_status,
            t.created_at, t.updated_at,
            u.name AS creator_name,
            u.role AS creator_role,
            c.title AS course_title,
            cl.title AS lesson_title
     FROM discussion_threads t
     JOIN users u ON t.user_id = u.id
     JOIN courses c ON t.course_id = c.id
     LEFT JOIN course_lessons cl ON t.lesson_id = cl.id
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  rows.forEach((r) => {
    if (typeof r.tags === 'string') {
      try {
        r.tags = JSON.parse(r.tags);
      } catch {
        r.tags = [];
      }
    }
  });

  return rows;
}

export async function countThreads(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['t.deleted_at IS NULL'];
  const params = [];

  if (filters.course_id) {
    conditions.push('t.course_id = ?');
    params.push(Number(filters.course_id));
  } else if (filters.course_ids && Array.isArray(filters.course_ids) && filters.course_ids.length > 0) {
    conditions.push(`t.course_id IN (${filters.course_ids.map(() => '?').join(', ')})`);
    params.push(...filters.course_ids.map(Number));
  }

  if (filters.lesson_id) {
    conditions.push('t.lesson_id = ?');
    params.push(Number(filters.lesson_id));
  }
  if (filters.assignment_id) {
    conditions.push('t.assignment_id = ?');
    params.push(Number(filters.assignment_id));
  }
  if (filters.thread_type && filters.thread_type !== 'all') {
    conditions.push('t.thread_type = ?');
    params.push(filters.thread_type);
  }
  if (filters.status && filters.status !== 'all') {
    conditions.push('t.status = ?');
    params.push(filters.status);
  }
  if (filters.unanswered_only) {
    conditions.push('t.reply_count = 0');
  }
  if (filters.user_id) {
    conditions.push('t.user_id = ?');
    params.push(Number(filters.user_id));
  }
  if (filters.exclude_hidden) {
    conditions.push("t.moderation_status != 'hidden'");
  }
  if (filters.search) {
    conditions.push('(t.title LIKE ? OR t.body LIKE ?)');
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }
  if (filters.tag) {
    conditions.push('JSON_CONTAINS(t.tags, ?)');
    params.push(JSON.stringify(filters.tag));
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await db.query(
    `SELECT COUNT(*) AS total
     FROM discussion_threads t
     ${whereClause}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

// ---------------------------------------------------------------------------
// 2. Reply Operations
// ---------------------------------------------------------------------------

export async function createReply(replyData, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO discussion_replies (
       thread_id, user_id, body, is_instructor_reply, is_accepted_answer,
       upvote_count, moderation_status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 0, 0, 'approved', NOW(), NOW())`,
    [
      replyData.thread_id,
      replyData.user_id,
      replyData.body,
      replyData.is_instructor_reply ? 1 : 0,
    ]
  );
  const replyId = result.insertId;

  // Update thread reply count and updated_at
  await db.query(
    `UPDATE discussion_threads
     SET reply_count = reply_count + 1,
         updated_at = NOW()
     WHERE id = ?`,
    [replyData.thread_id]
  );

  return replyId;
}

export async function getReplyById(replyId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT r.*,
            u.name AS author_name,
            u.email AS author_email,
            u.role AS author_role
     FROM discussion_replies r
     JOIN users u ON r.user_id = u.id
     WHERE r.id = ? AND r.deleted_at IS NULL
     LIMIT 1`,
    [Number(replyId)]
  );
  return rows[0] || null;
}

export async function listRepliesForThread(threadId, options = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['r.thread_id = ?', 'r.deleted_at IS NULL'];
  const params = [Number(threadId)];

  if (options.exclude_hidden) {
    conditions.push("r.moderation_status != 'hidden'");
  }

  const [rows] = await db.query(
    `SELECT r.*,
            u.name AS author_name,
            u.role AS author_role
     FROM discussion_replies r
     JOIN users u ON r.user_id = u.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY r.is_accepted_answer DESC, r.created_at ASC`,
    params
  );
  return rows;
}

export async function updateReply(replyId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  if (updates.body !== undefined) {
    fields.push('body = ?');
    params.push(updates.body);
  }
  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(replyId));

  const [res] = await db.query(
    `UPDATE discussion_replies SET ${fields.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
    params
  );
  return res.affectedRows > 0;
}

export async function softDeleteReply(replyId, threadId, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `UPDATE discussion_replies SET deleted_at = NOW(), updated_at = NOW() WHERE id = ? AND deleted_at IS NULL`,
    [Number(replyId)]
  );
  if (res.affectedRows > 0) {
    await db.query(
      `UPDATE discussion_threads
       SET reply_count = GREATEST(0, reply_count - 1),
           accepted_reply_id = CASE WHEN accepted_reply_id = ? THEN NULL ELSE accepted_reply_id END,
           updated_at = NOW()
       WHERE id = ?`,
      [Number(replyId), Number(threadId)]
    );
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 3. Accepted Answer Management
// ---------------------------------------------------------------------------

export async function setAcceptedAnswer(threadId, replyId, connection = null) {
  const db = connection || getPool();
  // Clear any previous accepted replies for this thread
  await db.query(
    `UPDATE discussion_replies SET is_accepted_answer = 0 WHERE thread_id = ?`,
    [Number(threadId)]
  );
  // Mark target reply as accepted
  await db.query(
    `UPDATE discussion_replies SET is_accepted_answer = 1 WHERE id = ? AND thread_id = ?`,
    [Number(replyId), Number(threadId)]
  );
  // Update thread status to resolved and record accepted_reply_id
  await db.query(
    `UPDATE discussion_threads
     SET accepted_reply_id = ?,
         status = 'resolved',
         updated_at = NOW()
     WHERE id = ?`,
    [Number(replyId), Number(threadId)]
  );
  return true;
}

export async function clearAcceptedAnswer(threadId, newStatus = 'reopened', connection = null) {
  const db = connection || getPool();
  // Clear all accepted replies for this thread
  await db.query(
    `UPDATE discussion_replies SET is_accepted_answer = 0 WHERE thread_id = ?`,
    [Number(threadId)]
  );
  // Reset thread status
  await db.query(
    `UPDATE discussion_threads
     SET accepted_reply_id = NULL,
         status = ?,
         updated_at = NOW()
     WHERE id = ?`,
    [newStatus, Number(threadId)]
  );
  return true;
}

// ---------------------------------------------------------------------------
// 4. Helpful / Upvoting Operations
// ---------------------------------------------------------------------------

export async function toggleThreadUpvote(userId, threadId, connection = null) {
  const db = connection || getPool();
  const [existing] = await db.query(
    `SELECT id FROM discussion_upvotes WHERE user_id = ? AND thread_id = ? LIMIT 1`,
    [Number(userId), Number(threadId)]
  );

  if (existing.length > 0) {
    // Remove upvote
    await db.query(
      `DELETE FROM discussion_upvotes WHERE id = ?`,
      [existing[0].id]
    );
    await db.query(
      `UPDATE discussion_threads SET upvote_count = GREATEST(0, upvote_count - 1) WHERE id = ?`,
      [Number(threadId)]
    );
    return { upvoted: false };
  } else {
    // Add upvote
    await db.query(
      `INSERT INTO discussion_upvotes (user_id, thread_id, created_at) VALUES (?, ?, NOW())`,
      [Number(userId), Number(threadId)]
    );
    await db.query(
      `UPDATE discussion_threads SET upvote_count = upvote_count + 1 WHERE id = ?`,
      [Number(threadId)]
    );
    return { upvoted: true };
  }
}

export async function toggleReplyUpvote(userId, replyId, connection = null) {
  const db = connection || getPool();
  const [existing] = await db.query(
    `SELECT id FROM discussion_upvotes WHERE user_id = ? AND reply_id = ? LIMIT 1`,
    [Number(userId), Number(replyId)]
  );

  if (existing.length > 0) {
    // Remove upvote
    await db.query(
      `DELETE FROM discussion_upvotes WHERE id = ?`,
      [existing[0].id]
    );
    await db.query(
      `UPDATE discussion_replies SET upvote_count = GREATEST(0, upvote_count - 1) WHERE id = ?`,
      [Number(replyId)]
    );
    return { upvoted: false };
  } else {
    // Add upvote
    await db.query(
      `INSERT INTO discussion_upvotes (user_id, reply_id, created_at) VALUES (?, ?, NOW())`,
      [Number(userId), Number(replyId)]
    );
    await db.query(
      `UPDATE discussion_replies SET upvote_count = upvote_count + 1 WHERE id = ?`,
      [Number(replyId)]
    );
    return { upvoted: true };
  }
}

// ---------------------------------------------------------------------------
// 5. Moderation & Reporting Operations
// ---------------------------------------------------------------------------

export async function createReport(reportData, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO discussion_reports (
       reporter_id, thread_id, reply_id, reason, details, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, 'pending', NOW(), NOW())`,
    [
      reportData.reporter_id,
      reportData.thread_id || null,
      reportData.reply_id || null,
      reportData.reason,
      reportData.details || null,
    ]
  );
  return res.insertId;
}

export async function getExistingReport(reporterId, threadId = null, replyId = null, connection = null) {
  const db = connection || getPool();
  const condition = threadId ? 'thread_id = ?' : 'reply_id = ?';
  const param = threadId || replyId;
  const [rows] = await db.query(
    `SELECT id, status FROM discussion_reports WHERE reporter_id = ? AND ${condition} LIMIT 1`,
    [Number(reporterId), Number(param)]
  );
  return rows[0] || null;
}

export async function listReports(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.status && filters.status !== 'all') {
    conditions.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.reason && filters.reason !== 'all') {
    conditions.push('r.reason = ?');
    params.push(filters.reason);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(50, Number(filters.limit || 20)));
  const offset = Math.max(0, (Number(filters.page || 1) - 1) * limit);

  const [rows] = await db.query(
    `SELECT r.*,
            u.name AS reporter_name,
            u.email AS reporter_email,
            t.title AS thread_title,
            t.course_id AS thread_course_id,
            rep.body AS reply_body
     FROM discussion_reports r
     JOIN users u ON r.reporter_id = u.id
     LEFT JOIN discussion_threads t ON r.thread_id = t.id
     LEFT JOIN discussion_replies rep ON r.reply_id = rep.id
     ${whereClause}
     ORDER BY r.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return rows;
}

export async function countReports(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.status && filters.status !== 'all') {
    conditions.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.reason && filters.reason !== 'all') {
    conditions.push('r.reason = ?');
    params.push(filters.reason);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await db.query(
    `SELECT COUNT(*) AS total FROM discussion_reports r ${whereClause}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

export async function getReportById(reportId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT * FROM discussion_reports WHERE id = ? LIMIT 1`,
    [Number(reportId)]
  );
  return rows[0] || null;
}

export async function updateReportStatus(reportId, status, reviewedBy, notes = null, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `UPDATE discussion_reports
     SET status = ?, reviewed_by = ?, review_notes = ?, updated_at = NOW()
     WHERE id = ?`,
    [status, reviewedBy, notes, Number(reportId)]
  );
  return res.affectedRows > 0;
}

export async function moderateThread(threadId, moderationStatus, moderatedBy, reason = null, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `UPDATE discussion_threads
     SET moderation_status = ?,
         moderated_by = ?,
         moderation_reason = ?,
         moderated_at = NOW(),
         updated_at = NOW()
     WHERE id = ? AND deleted_at IS NULL`,
    [moderationStatus, moderatedBy, reason, Number(threadId)]
  );
  return res.affectedRows > 0;
}

export async function moderateReply(replyId, moderationStatus, moderatedBy, reason = null, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `UPDATE discussion_replies
     SET moderation_status = ?,
         moderated_by = ?,
         moderation_reason = ?,
         moderated_at = NOW(),
         updated_at = NOW()
     WHERE id = ? AND deleted_at IS NULL`,
    [moderationStatus, moderatedBy, reason, Number(replyId)]
  );
  return res.affectedRows > 0;
}

// ---------------------------------------------------------------------------
// 6. Analytics Queries
// ---------------------------------------------------------------------------

export async function getCourseDiscussionAnalytics(courseId, connection = null) {
  const db = connection || getPool();
  const [threadStats] = await db.query(
    `SELECT
       COUNT(*) AS total_threads,
       SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_threads,
       SUM(CASE WHEN status = 'answered' THEN 1 ELSE 0 END) AS answered_threads,
       SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved_threads,
       SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closed_threads,
       SUM(CASE WHEN reply_count = 0 THEN 1 ELSE 0 END) AS unanswered_threads,
       SUM(reply_count) AS total_replies,
       SUM(view_count) AS total_views,
       SUM(upvote_count) AS total_upvotes
     FROM discussion_threads
     WHERE course_id = ? AND deleted_at IS NULL`,
    [Number(courseId)]
  );

  const stats = threadStats[0] || {};
  const total = Number(stats.total_threads || 0);
  const resolved = Number(stats.resolved_threads || 0);
  const resolutionRate = total > 0 ? Number(((resolved / total) * 100).toFixed(2)) : 0;

  return {
    course_id: Number(courseId),
    total_threads: total,
    open_threads: Number(stats.open_threads || 0),
    answered_threads: Number(stats.answered_threads || 0),
    resolved_threads: resolved,
    closed_threads: Number(stats.closed_threads || 0),
    unanswered_threads: Number(stats.unanswered_threads || 0),
    total_replies: Number(stats.total_replies || 0),
    total_views: Number(stats.total_views || 0),
    total_upvotes: Number(stats.total_upvotes || 0),
    resolution_rate_percentage: resolutionRate,
  };
}

export async function getInstructorDiscussionAnalytics(instructorId, assignedCourseIds = [], connection = null) {
  const db = connection || getPool();
  if (assignedCourseIds.length === 0) {
    return {
      instructor_id: Number(instructorId),
      total_threads_in_courses: 0,
      unanswered_threads: 0,
      instructor_replies_count: 0,
      resolved_threads_count: 0,
    };
  }

  const [threadStats] = await db.query(
    `SELECT
       COUNT(*) AS total_threads,
       SUM(CASE WHEN reply_count = 0 THEN 1 ELSE 0 END) AS unanswered_threads,
       SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved_threads
     FROM discussion_threads
     WHERE course_id IN (${assignedCourseIds.map(() => '?').join(', ')}) AND deleted_at IS NULL`,
    assignedCourseIds.map(Number)
  );

  const [replyStats] = await db.query(
    `SELECT COUNT(*) AS instructor_replies
     FROM discussion_replies
     WHERE user_id = ? AND is_instructor_reply = 1 AND deleted_at IS NULL`,
    [Number(instructorId)]
  );

  const stats = threadStats[0] || {};
  return {
    instructor_id: Number(instructorId),
    assigned_course_count: assignedCourseIds.length,
    total_threads_in_courses: Number(stats.total_threads || 0),
    unanswered_threads: Number(stats.unanswered_threads || 0),
    resolved_threads_count: Number(stats.resolved_threads || 0),
    instructor_replies_count: Number(replyStats[0]?.instructor_replies || 0),
  };
}

export async function getStudentDiscussionAnalytics(studentId, connection = null) {
  const db = connection || getPool();
  const [threadStats] = await db.query(
    `SELECT
       COUNT(*) AS threads_created,
       SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS doubts_resolved,
       SUM(upvote_count) AS upvotes_received
     FROM discussion_threads
     WHERE user_id = ? AND deleted_at IS NULL`,
    [Number(studentId)]
  );

  const [replyStats] = await db.query(
    `SELECT
       COUNT(*) AS replies_count,
       SUM(CASE WHEN is_accepted_answer = 1 THEN 1 ELSE 0 END) AS accepted_answers_count
     FROM discussion_replies
     WHERE user_id = ? AND deleted_at IS NULL`,
    [Number(studentId)]
  );

  const t = threadStats[0] || {};
  const r = replyStats[0] || {};

  return {
    student_id: Number(studentId),
    threads_created: Number(t.threads_created || 0),
    doubts_resolved: Number(t.doubts_resolved || 0),
    upvotes_received: Number(t.upvotes_received || 0),
    replies_count: Number(r.replies_count || 0),
    accepted_answers_count: Number(r.accepted_answers_count || 0),
  };
}

export default {
  isInstructorAuthorizedForCourse,
  isStudentEnrolledInCourse,
  isCoursePublished,
  isLessonInCourse,
  isAssignmentInCourse,
  getInstructorAssignedCourseIds,
  getStudentEnrolledCourseIds,
  createThread,
  getThreadById,
  updateThread,
  softDeleteThread,
  incrementViewCount,
  listThreads,
  countThreads,
  createReply,
  getReplyById,
  listRepliesForThread,
  updateReply,
  softDeleteReply,
  setAcceptedAnswer,
  clearAcceptedAnswer,
  toggleThreadUpvote,
  toggleReplyUpvote,
  createReport,
  getExistingReport,
  listReports,
  countReports,
  getReportById,
  updateReportStatus,
  moderateThread,
  moderateReply,
  getCourseDiscussionAnalytics,
  getInstructorDiscussionAnalytics,
  getStudentDiscussionAnalytics,
};
