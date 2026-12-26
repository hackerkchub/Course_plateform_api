import { getPool } from '../../config/db.js';

/**
 * Retrieves enrollment record for a student in a specific course.
 * @param {number} userId
 * @param {number} courseId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getStudentEnrollment(userId, courseId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      ce.id, ce.user_id, ce.course_id, ce.batch_id,
      ce.enrollment_status, ce.enrolled_at, ce.access_expires_at, ce.completed_at,
      c.course_name, c.slug AS course_slug, c.status AS course_status
    FROM course_enrollments ce
    JOIN courses c ON c.id = ce.course_id
    WHERE ce.user_id = ? AND ce.course_id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(courseId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

/**
 * Retrieves detailed lesson information along with its parent module and course.
 * @param {number} lessonId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getLessonWithCourseInfo(lessonId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      cl.id AS lesson_id, cl.title AS lesson_title, cl.lesson_type, cl.content_url,
      cl.duration_seconds, cl.is_preview, cl.is_published AS lesson_is_published,
      cl.display_order AS lesson_display_order,
      cm.id AS module_id, cm.title AS module_title, cm.description AS module_description,
      cm.is_published AS module_is_published, cm.display_order AS module_display_order,
      c.id AS course_id, c.course_name, c.slug AS course_slug, c.status AS course_status
    FROM course_lessons cl
    JOIN course_modules cm ON cm.id = cl.module_id
    JOIN courses c ON c.id = cm.course_id
    WHERE cl.id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(lessonId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

/**
 * Retrieves current progress record for a single lesson.
 * @param {number} userId
 * @param {number} lessonId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getLessonProgress(userId, lessonId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT id, user_id, lesson_id, completed, last_position_seconds, created_at, updated_at
    FROM lesson_progress
    WHERE user_id = ? AND lesson_id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(lessonId)]);
  return rows[0] || null;
}

/**
 * Upserts a lesson progress record.
 * @param {number} userId
 * @param {number} lessonId
 * @param {object} progressData
 * @param {object|null} connection
 * @returns {Promise<object>}
 */
export async function upsertLessonProgress(userId, lessonId, progressData = {}, connection = null) {
  const db = connection || getPool();
  const completedVal = progressData.completed !== undefined ? (progressData.completed ? 1 : 0) : null;
  const positionSeconds = Math.max(Number(progressData.last_position_seconds || 0), 0);

  // If completed is provided, update both completed and last_position_seconds
  if (completedVal !== null) {
    const sql = `
      INSERT INTO lesson_progress (user_id, lesson_id, completed, last_position_seconds, created_at, updated_at)
      VALUES (?, ?, ?, ?, NOW(), NOW())
      ON DUPLICATE KEY UPDATE 
        completed = VALUES(completed),
        last_position_seconds = VALUES(last_position_seconds),
        updated_at = NOW()
    `;
    await db.query(sql, [Number(userId), Number(lessonId), completedVal, positionSeconds]);
  } else {
    // If completed is not provided, only update last_position_seconds while preserving completed status
    const sql = `
      INSERT INTO lesson_progress (user_id, lesson_id, completed, last_position_seconds, created_at, updated_at)
      VALUES (?, ?, 0, ?, NOW(), NOW())
      ON DUPLICATE KEY UPDATE 
        last_position_seconds = VALUES(last_position_seconds),
        updated_at = NOW()
    `;
    await db.query(sql, [Number(userId), Number(lessonId), positionSeconds]);
  }

  return getLessonProgress(userId, lessonId, db);
}

/**
 * Retrieves the full curriculum of published modules and lessons for a course,
 * including user's progress.
 * @param {number} userId
 * @param {number} courseId
 * @param {object|null} connection
 * @returns {Promise<{ modules: Array<object>, total_lessons: number, completed_lessons: number }>}
 */
export async function getCourseCurriculumWithProgress(userId, courseId, connection = null) {
  const db = connection || getPool();

  // 1. Fetch published modules
  const [modules] = await db.query(
    `SELECT id, title, description, display_order
     FROM course_modules
     WHERE course_id = ? AND is_published = 1
     ORDER BY display_order ASC, id ASC`,
    [Number(courseId)]
  );

  if (!modules || modules.length === 0) {
    return { modules: [], total_lessons: 0, completed_lessons: 0 };
  }

  const moduleIds = modules.map((m) => m.id);

  // 2. Fetch published lessons joined with student progress
  const [lessons] = await db.query(
    `SELECT 
      cl.id, cl.module_id, cl.title, cl.description, cl.lesson_type,
      cl.content_url, cl.duration_seconds, cl.is_preview, cl.display_order,
      lp.completed, lp.last_position_seconds, lp.created_at AS started_at, lp.updated_at AS last_accessed_at
     FROM course_lessons cl
     LEFT JOIN lesson_progress lp ON lp.lesson_id = cl.id AND lp.user_id = ?
     WHERE cl.module_id IN (?) AND cl.is_published = 1
     ORDER BY cl.display_order ASC, cl.id ASC`,
    [Number(userId), moduleIds]
  );

  let totalLessons = 0;
  let completedLessons = 0;

  const lessonsByModule = {};
  for (const l of lessons) {
    totalLessons += 1;
    const isCompleted = Boolean(l.completed);
    if (isCompleted) {
      completedLessons += 1;
    }

    let status = 'not_started';
    if (isCompleted) {
      status = 'completed';
    } else if (l.started_at || (l.last_position_seconds && l.last_position_seconds > 0)) {
      status = 'in_progress';
    }

    if (!lessonsByModule[l.module_id]) {
      lessonsByModule[l.module_id] = [];
    }

    lessonsByModule[l.module_id].push({
      id: Number(l.id),
      title: l.title,
      description: l.description,
      lesson_type: l.lesson_type,
      content_url: l.content_url,
      duration_seconds: Number(l.duration_seconds || 0),
      is_preview: Boolean(l.is_preview),
      display_order: Number(l.display_order || 0),
      status,
      completed: isCompleted,
      last_position_seconds: Number(l.last_position_seconds || 0),
      started_at: l.started_at || null,
      last_accessed_at: l.last_accessed_at || null,
    });
  }

  const resultModules = modules.map((m) => {
    const modLessons = lessonsByModule[m.id] || [];
    const modCompleted = modLessons.filter((l) => l.completed).length;
    const modTotal = modLessons.length;
    const modProgress = modTotal > 0 ? Math.round((modCompleted / modTotal) * 100) : 0;

    return {
      id: Number(m.id),
      title: m.title,
      description: m.description,
      display_order: Number(m.display_order || 0),
      total_lessons: modTotal,
      completed_lessons: modCompleted,
      progress_percentage: modProgress,
      lessons: modLessons,
    };
  });

  return {
    modules: resultModules,
    total_lessons: totalLessons,
    completed_lessons: completedLessons,
  };
}

/**
 * Checks whether all lessons in a course are completed, and marks enrollment as completed if so.
 * @param {number} userId
 * @param {number} courseId
 * @param {object|null} connection
 * @returns {Promise<{ is_completed: boolean, total_lessons: number, completed_lessons: number }>}
 */
export async function checkAndUpdateCourseCompletion(userId, courseId, connection = null) {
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

  const [unpassedRows] = await db.query(
    `SELECT COUNT(*) AS unpassed_required
     FROM assessments a
     WHERE a.course_id = ? AND a.status = 'published'
       AND a.assessment_type IN ('final_assessment', 'module_test')
       AND NOT EXISTS (
         SELECT 1 FROM assessment_attempts att
         WHERE att.assessment_id = a.id
           AND att.user_id = ?
           AND att.status = 'evaluated'
           AND att.is_passed = 1
       )`,
    [Number(courseId), Number(userId)]
  );
  const unpassedRequired = Number(unpassedRows[0]?.unpassed_required || 0);

  const isCompleted = totalLessons > 0 && completedLessons >= totalLessons && unpassedRequired === 0;

  if (isCompleted) {
    await db.query(
      `UPDATE course_enrollments 
       SET enrollment_status = 'completed', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW() 
       WHERE user_id = ? AND course_id = ? AND enrollment_status = 'active'`,
      [Number(userId), Number(courseId)]
    );
  }

  return {
    is_completed: isCompleted,
    total_lessons: totalLessons,
    completed_lessons: completedLessons,
  };
}

/**
 * Records an immutable learning activity entry in audit_logs.
 * @param {object} params
 * @param {object|null} connection
 * @returns {Promise<number|null>}
 */
export async function recordLearningActivity(params = {}, connection = null) {
  const db = connection || getPool();
  const {
    userId,
    action,
    courseId,
    lessonId = null,
    courseName = null,
    lessonTitle = null,
    details = {},
    ipAddress = null,
  } = params;

  if (!userId || !action) return null;

  try {
    const payload = {
      course_id: courseId ? Number(courseId) : null,
      course_name: courseName,
      lesson_id: lessonId ? Number(lessonId) : null,
      lesson_title: lessonTitle,
      ...details,
    };

    const [result] = await db.query(
      `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value, ip_address)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      [
        Number(userId),
        `learning.${action}`,
        lessonId ? 'lesson' : 'course',
        lessonId ? Number(lessonId) : Number(courseId),
        JSON.stringify(payload),
        ipAddress || '127.0.0.1',
      ]
    );

    return result.insertId;
  } catch {
    // Activity logging is non-blocking; do not throw to disrupt primary learner flow
    return null;
  }
}

/**
 * Retrieves paginated learning activity history for a student.
 * @param {number} userId
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<{ items: Array<object>, total: number }>}
 */
export async function getStudentLearningHistory(userId, options = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(Number(options.page) || 1, 1);
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const offset = (page - 1) * limit;

  const conditions = ['actor_id = ?', "action LIKE 'learning.%'"];
  const params = [Number(userId)];

  if (options.action && options.action !== 'all') {
    conditions.push('action = ?');
    params.push(`learning.${options.action}`);
  }

  if (options.course_id) {
    conditions.push('(entity_id = ? OR JSON_EXTRACT(new_value, "$.course_id") = ?)');
    params.push(Number(options.course_id), Number(options.course_id));
  }

  const whereClause = conditions.join(' AND ');

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM audit_logs WHERE ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT id, actor_id AS user_id, action, entity_type, entity_id, new_value, ip_address, created_at
     FROM audit_logs
     WHERE ${whereClause}
     ORDER BY created_at DESC, id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const items = (rows || []).map((row) => {
    let details = {};
    if (typeof row.new_value === 'string') {
      try {
        details = JSON.parse(row.new_value);
      } catch {
        details = {};
      }
    } else if (typeof row.new_value === 'object' && row.new_value !== null) {
      details = row.new_value;
    }

    const cleanAction = String(row.action).replace(/^learning\./, '');

    return {
      id: Number(row.id),
      action: cleanAction,
      entity_type: row.entity_type,
      entity_id: Number(row.entity_id),
      course_id: details.course_id ? Number(details.course_id) : null,
      course_name: details.course_name || null,
      lesson_id: details.lesson_id ? Number(details.lesson_id) : null,
      lesson_title: details.lesson_title || null,
      position_seconds: details.position_seconds !== undefined ? Number(details.position_seconds) : undefined,
      progress_percentage: details.progress_percentage !== undefined ? Number(details.progress_percentage) : undefined,
      timestamp: row.created_at,
    };
  });

  return { items, total };
}

/**
 * Retrieves aggregate learning dashboard statistics for a student.
 * @param {number} userId
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<object>}
 */
export async function getStudentDashboardData(userId, options = {}, connection = null) {
  const db = connection || getPool();
  const recentLimit = Math.min(Math.max(Number(options.recent_limit) || 5, 1), 20);

  // 1. Fetch all enrollments for this user with basic progress stats
  const [enrollmentRows] = await db.query(
    `SELECT 
      ce.id AS enrollment_id, ce.course_id, ce.enrollment_status,
      ce.enrolled_at, ce.access_expires_at, ce.completed_at,
      c.course_name, c.slug AS course_slug, c.thumbnail_url AS course_thumbnail_url,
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
        SELECT lp.updated_at
        FROM lesson_progress lp
        JOIN course_lessons cl ON cl.id = lp.lesson_id
        JOIN course_modules cm ON cm.id = cl.module_id
        WHERE cm.course_id = c.id AND lp.user_id = ce.user_id
        ORDER BY lp.updated_at DESC
        LIMIT 1
      ) AS last_accessed_at,
      (
        SELECT lp.lesson_id
        FROM lesson_progress lp
        JOIN course_lessons cl ON cl.id = lp.lesson_id
        JOIN course_modules cm ON cm.id = cl.module_id
        WHERE cm.course_id = c.id AND lp.user_id = ce.user_id
        ORDER BY lp.updated_at DESC
        LIMIT 1
      ) AS last_lesson_id
    FROM course_enrollments ce
    JOIN courses c ON c.id = ce.course_id
    WHERE ce.user_id = ?
    ORDER BY COALESCE(last_accessed_at, ce.enrolled_at) DESC`,
    [Number(userId)]
  );

  let totalLessonsCompleted = 0;
  const inProgressCourses = [];
  const completedCourses = [];

  for (const r of enrollmentRows) {
    const totalLessons = Number(r.total_lessons || 0);
    const completedLessons = Number(r.completed_lessons || 0);
    totalLessonsCompleted += completedLessons;

    const progressPercentage = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
    const isCompleted = r.enrollment_status === 'completed' || (totalLessons > 0 && completedLessons >= totalLessons);

    const courseItem = {
      enrollment_id: Number(r.enrollment_id),
      course_id: Number(r.course_id),
      course_name: r.course_name,
      slug: r.course_slug,
      thumbnail_url: r.course_thumbnail_url,
      enrollment_status: r.enrollment_status,
      enrolled_at: r.enrolled_at,
      completed_at: r.completed_at,
      access_expires_at: r.access_expires_at,
      total_lessons: totalLessons,
      completed_lessons: completedLessons,
      progress_percentage: progressPercentage,
      last_accessed_at: r.last_accessed_at || null,
      last_lesson_id: r.last_lesson_id ? Number(r.last_lesson_id) : null,
    };

    if (isCompleted) {
      completedCourses.push(courseItem);
    } else {
      inProgressCourses.push(courseItem);
    }
  }

  // 2. Fetch recent learning activity
  const recentHistory = await getStudentLearningHistory(userId, { limit: recentLimit }, db);

  return {
    summary: {
      total_enrolled: enrollmentRows.length,
      in_progress_count: inProgressCourses.length,
      completed_count: completedCourses.length,
      total_lessons_completed: totalLessonsCompleted,
    },
    continue_learning: inProgressCourses,
    completed_courses: completedCourses,
    recent_activity: recentHistory.items,
  };
}

export default {
  getStudentEnrollment,
  getLessonWithCourseInfo,
  getLessonProgress,
  upsertLessonProgress,
  getCourseCurriculumWithProgress,
  checkAndUpdateCourseCompletion,
  recordLearningActivity,
  getStudentLearningHistory,
  getStudentDashboardData,
};
