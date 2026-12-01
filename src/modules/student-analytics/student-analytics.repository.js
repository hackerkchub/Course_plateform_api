import { getPool } from '../../config/db.js';

// ---------------------------------------------------------------------------
// 1. Enrollment & Course Progress Queries
// ---------------------------------------------------------------------------

/**
 * Retrieves all courses a student is enrolled in with overall progress counts.
 * @param {number} userId
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getStudentEnrollmentsWithProgress(userId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       ce.id AS enrollment_id,
       ce.user_id,
       ce.course_id,
       ce.enrollment_status,
       ce.enrolled_at,
       ce.access_expires_at,
       ce.completed_at,
       c.course_name,
       c.slug AS course_slug,
       c.thumbnail_url,
       c.level,
       (
         SELECT COUNT(*)
         FROM course_lessons cl
         JOIN course_modules cm ON cm.id = cl.module_id
         WHERE cm.course_id = c.id AND cl.is_published = 1 AND cm.is_published = 1
       ) AS total_lessons,
       (
         SELECT COUNT(DISTINCT lp.lesson_id)
         FROM lesson_progress lp
         JOIN course_lessons cl ON cl.id = lp.lesson_id
         JOIN course_modules cm ON cm.id = cl.module_id
         WHERE cm.course_id = c.id 
           AND lp.user_id = ce.user_id 
           AND lp.completed = 1
           AND cl.is_published = 1 
           AND cm.is_published = 1
       ) AS completed_lessons,
       (
         SELECT lp.updated_at
         FROM lesson_progress lp
         JOIN course_lessons cl ON cl.id = lp.lesson_id
         JOIN course_modules cm ON cm.id = cl.module_id
         WHERE cm.course_id = c.id AND lp.user_id = ce.user_id
         ORDER BY lp.updated_at DESC
         LIMIT 1
       ) AS last_progress_at,
       (
         SELECT cl.title
         FROM lesson_progress lp
         JOIN course_lessons cl ON cl.id = lp.lesson_id
         JOIN course_modules cm ON cm.id = cl.module_id
         WHERE cm.course_id = c.id AND lp.user_id = ce.user_id
         ORDER BY lp.updated_at DESC
         LIMIT 1
       ) AS last_lesson_title,
       (
         SELECT cert.certificate_number
         FROM course_certificates cert
         WHERE cert.user_id = ce.user_id AND cert.course_id = ce.course_id AND cert.status = 'active'
         LIMIT 1
       ) AS certificate_number
     FROM course_enrollments ce
     JOIN courses c ON c.id = ce.course_id
     WHERE ce.user_id = ?
     ORDER BY COALESCE(last_progress_at, ce.enrolled_at) DESC`,
    [Number(userId)]
  );

  return rows.map((r) => {
    const totalLessons = Number(r.total_lessons || 0);
    const completedLessons = Number(r.completed_lessons || 0);
    const remainingLessons = Math.max(0, totalLessons - completedLessons);
    const progressPercentage = totalLessons > 0 ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0;
    const isCompleted = r.enrollment_status === 'completed' || (totalLessons > 0 && completedLessons >= totalLessons);

    return {
      enrollment_id: Number(r.enrollment_id),
      course_id: Number(r.course_id),
      course_name: r.course_name,
      slug: r.course_slug,
      thumbnail_url: r.thumbnail_url,
      level: r.level,
      enrollment_status: r.enrollment_status,
      enrolled_at: r.enrolled_at,
      completed_at: r.completed_at,
      access_expires_at: r.access_expires_at,
      total_lessons: totalLessons,
      completed_lessons: completedLessons,
      remaining_lessons: remainingLessons,
      progress_percentage: progressPercentage,
      is_completed: isCompleted,
      last_activity_at: r.last_progress_at || r.enrolled_at,
      last_lesson_title: r.last_lesson_title || null,
      certificate_number: r.certificate_number || null,
      has_certificate: Boolean(r.certificate_number),
    };
  });
}

/**
 * Retrieves enrollment for a specific student and course.
 * @param {number} userId
 * @param {number} courseId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getStudentEnrollment(userId, courseId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       ce.id AS enrollment_id,
       ce.user_id,
       ce.course_id,
       ce.enrollment_status,
       ce.enrolled_at,
       ce.completed_at,
       ce.access_expires_at,
       c.course_name,
       c.slug AS course_slug,
       c.thumbnail_url,
       c.status AS course_status,
       c.level
     FROM course_enrollments ce
     JOIN courses c ON c.id = ce.course_id
     WHERE ce.user_id = ? AND ce.course_id = ?
     LIMIT 1`,
    [Number(userId), Number(courseId)]
  );

  return rows[0] || null;
}

/**
 * Retrieves the full curriculum of a course with module and lesson completion statuses for a user.
 * @param {number} userId
 * @param {number} courseId
 * @param {object|null} connection
 * @returns {Promise<object>}
 */
export async function getCourseCurriculumWithUserProgress(userId, courseId, connection = null) {
  const db = connection || getPool();

  // 1. Fetch published modules
  const [modules] = await db.query(
    `SELECT id, title, description, display_order
     FROM course_modules
     WHERE course_id = ? AND is_published = 1
     ORDER BY display_order ASC, id ASC`,
    [Number(courseId)]
  );

  // 2. Fetch published lessons with progress
  const [lessons] = await db.query(
    `SELECT 
       cl.id,
       cl.module_id,
       cl.title,
       cl.lesson_type,
       cl.duration_seconds,
       cl.display_order,
       COALESCE(lp.completed, 0) AS completed,
       COALESCE(lp.last_position_seconds, 0) AS last_position_seconds,
       lp.updated_at AS last_accessed_at
     FROM course_lessons cl
     JOIN course_modules cm ON cm.id = cl.module_id
     LEFT JOIN lesson_progress lp ON lp.lesson_id = cl.id AND lp.user_id = ?
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1
     ORDER BY cm.display_order ASC, cl.display_order ASC, cl.id ASC`,
    [Number(userId), Number(courseId)]
  );

  const totalLessons = lessons.length;
  const completedLessons = lessons.filter((l) => Number(l.completed) === 1).length;

  const moduleList = modules.map((m) => {
    const mLessons = lessons.filter((l) => l.module_id === m.id);
    const mTotal = mLessons.length;
    const mCompleted = mLessons.filter((l) => Number(l.completed) === 1).length;
    const mProgress = mTotal > 0 ? Math.round((mCompleted / mTotal) * 100) : 0;

    return {
      id: m.id,
      title: m.title,
      description: m.description,
      display_order: m.display_order,
      total_lessons: mTotal,
      completed_lessons: mCompleted,
      progress_percentage: mProgress,
      is_completed: mTotal > 0 && mCompleted >= mTotal,
    };
  });

  const lessonList = lessons.map((l) => ({
    id: l.id,
    module_id: l.module_id,
    title: l.title,
    lesson_type: l.lesson_type,
    duration_seconds: Number(l.duration_seconds || 0),
    display_order: l.display_order,
    completed: Number(l.completed) === 1,
    last_position_seconds: Number(l.last_position_seconds || 0),
    last_accessed_at: l.last_accessed_at || null,
    status: Number(l.completed) === 1 ? 'completed' : (l.last_accessed_at ? 'in_progress' : 'not_started'),
  }));

  return {
    total_lessons: totalLessons,
    completed_lessons: completedLessons,
    modules: moduleList,
    lessons: lessonList,
  };
}

// ---------------------------------------------------------------------------
// 2. Assessment Performance Queries
// ---------------------------------------------------------------------------

/**
 * Retrieves aggregate assessment performance metrics for a student.
 * @param {number} userId
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<object>}
 */
export async function getStudentAssessmentPerformanceSummary(userId, options = {}, connection = null) {
  const db = connection || getPool();
  const params = [Number(userId)];
  let courseFilter = '';

  if (options.courseId) {
    courseFilter = ' AND a.course_id = ?';
    params.push(Number(options.courseId));
  }

  const [rows] = await db.query(
    `SELECT 
       COUNT(DISTINCT att.assessment_id) AS total_assessments_attempted,
       COUNT(att.id) AS total_attempts,
       SUM(IF(att.is_passed = 1, 1, 0)) AS passed_attempts,
       SUM(IF(att.is_passed = 0, 1, 0)) AS failed_attempts,
       COUNT(DISTINCT IF(att.is_passed = 1, att.assessment_id, NULL)) AS assessments_passed,
       COALESCE(AVG(att.percentage), 0.0) AS average_score,
       COALESCE(MAX(att.percentage), 0.0) AS highest_score,
       COALESCE(MIN(att.percentage), 0.0) AS lowest_score
     FROM assessment_attempts att
     JOIN assessments a ON a.id = att.assessment_id
     WHERE att.user_id = ? AND att.status = 'evaluated'${courseFilter}`,
    params
  );

  const row = rows[0] || {};
  const totalAttempts = Number(row.total_attempts || 0);
  const assessmentsAttempted = Number(row.total_assessments_attempted || 0);
  const assessmentsPassed = Number(row.assessments_passed || 0);
  const passedAttempts = Number(row.passed_attempts || 0);
  const failedAttempts = Number(row.failed_attempts || 0);
  const avgScore = totalAttempts > 0 ? Math.round(Number(row.average_score) * 100) / 100 : 0.0;
  const passRate = totalAttempts > 0 ? Math.round((passedAttempts / totalAttempts) * 10000) / 100 : 0.0;

  // Retrieve latest evaluated score
  const [latestRows] = await db.query(
    `SELECT att.percentage, att.submitted_at
     FROM assessment_attempts att
     JOIN assessments a ON a.id = att.assessment_id
     WHERE att.user_id = ? AND att.status = 'evaluated'${courseFilter}
     ORDER BY att.submitted_at DESC
     LIMIT 1`,
    params
  );

  const latestScore = latestRows.length > 0 ? Number(latestRows[0].percentage) : null;

  return {
    total_assessments_attempted: assessmentsAttempted,
    total_attempts: totalAttempts,
    assessments_passed: assessmentsPassed,
    assessments_failed: assessmentsAttempted - assessmentsPassed,
    passed_attempts: passedAttempts,
    failed_attempts: failedAttempts,
    pass_rate: passRate,
    average_score: avgScore,
    highest_score: Number(row.highest_score || 0),
    lowest_score: Number(row.lowest_score || 0),
    latest_score: latestScore,
  };
}

/**
 * Retrieves chronological evaluated assessment attempt history for trend calculation.
 * @param {number} userId
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getStudentAttemptHistory(userId, options = {}, connection = null) {
  const db = connection || getPool();
  const params = [Number(userId)];
  let courseFilter = '';

  if (options.courseId) {
    courseFilter = ' AND a.course_id = ?';
    params.push(Number(options.courseId));
  }

  const limitClause = options.limit ? ` LIMIT ${Math.max(1, Number(options.limit))}` : '';

  const [rows] = await db.query(
    `SELECT 
       att.id AS attempt_id,
       att.assessment_id,
       att.attempt_number,
       att.score_obtained,
       att.total_marks,
       att.percentage,
       att.is_passed,
       att.submitted_at,
       a.title AS assessment_title,
       a.assessment_type,
       a.course_id,
       c.course_name
     FROM assessment_attempts att
     JOIN assessments a ON a.id = att.assessment_id
     JOIN courses c ON c.id = a.course_id
     WHERE att.user_id = ? AND att.status = 'evaluated'${courseFilter}
     ORDER BY att.submitted_at ASC, att.id ASC${limitClause}`,
    params
  );

  return rows.map((r, index) => {
    let diff = null;
    if (index > 0) {
      diff = Math.round((Number(r.percentage) - Number(rows[index - 1].percentage)) * 100) / 100;
    }
    return {
      attempt_id: Number(r.attempt_id),
      assessment_id: Number(r.assessment_id),
      assessment_title: r.assessment_title,
      assessment_type: r.assessment_type,
      course_id: Number(r.course_id),
      course_name: r.course_name,
      attempt_number: Number(r.attempt_number),
      score_obtained: Number(r.score_obtained),
      total_marks: Number(r.total_marks),
      percentage: Number(r.percentage),
      is_passed: Boolean(r.is_passed),
      submitted_at: r.submitted_at,
      score_diff_from_previous: diff,
    };
  });
}

/**
 * Retrieves course-wise assessment performance summary.
 * @param {number} userId
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getStudentCourseWiseAssessments(userId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       c.id AS course_id,
       c.course_name,
       COUNT(DISTINCT a.id) AS total_assessments,
       COUNT(DISTINCT att.assessment_id) AS attempted_assessments,
       COUNT(DISTINCT IF(att.is_passed = 1, att.assessment_id, NULL)) AS passed_assessments,
       COALESCE(AVG(att.percentage), 0.0) AS average_score
     FROM course_enrollments ce
     JOIN courses c ON c.id = ce.course_id
     LEFT JOIN assessments a ON a.course_id = c.id AND a.status = 'published'
     LEFT JOIN assessment_attempts att ON att.assessment_id = a.id AND att.user_id = ce.user_id AND att.status = 'evaluated'
     WHERE ce.user_id = ?
     GROUP BY c.id, c.course_name
     ORDER BY c.course_name ASC`,
    [Number(userId)]
  );

  return rows.map((r) => ({
    course_id: Number(r.course_id),
    course_name: r.course_name,
    total_assessments: Number(r.total_assessments || 0),
    attempted_assessments: Number(r.attempted_assessments || 0),
    passed_assessments: Number(r.passed_assessments || 0),
    average_score: Math.round(Number(r.average_score || 0) * 100) / 100,
  }));
}

/**
 * Retrieves assessment summary list for a specific course for the authenticated student.
 * @param {number} userId
 * @param {number} courseId
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getCourseAssessmentsSummaryForStudent(userId, courseId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       a.id,
       a.title,
       a.assessment_type,
       a.passing_percentage,
       a.total_marks,
       a.max_attempts,
       COUNT(att.id) AS attempts_count,
       COALESCE(MAX(att.percentage), 0.0) AS highest_score,
       MAX(IF(att.is_passed = 1, 1, 0)) AS is_passed,
       MAX(att.submitted_at) AS last_attempt_at
     FROM assessments a
     LEFT JOIN assessment_attempts att 
       ON att.assessment_id = a.id 
       AND att.user_id = ? 
       AND att.status = 'evaluated'
     WHERE a.course_id = ? AND a.status = 'published'
     GROUP BY a.id
     ORDER BY a.id ASC`,
    [Number(userId), Number(courseId)]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    title: r.title,
    assessment_type: r.assessment_type,
    passing_percentage: Number(r.passing_percentage),
    total_marks: Number(r.total_marks),
    max_attempts: r.max_attempts ? Number(r.max_attempts) : null,
    attempts_count: Number(r.attempts_count || 0),
    highest_score: Number(r.highest_score || 0),
    is_passed: Boolean(r.is_passed),
    last_attempt_at: r.last_attempt_at || null,
    can_retry: !r.max_attempts || Number(r.attempts_count || 0) < Number(r.max_attempts),
  }));
}

// ---------------------------------------------------------------------------
// 3. Weak Topics and Learning Gaps Queries
// ---------------------------------------------------------------------------

/**
 * Analyzes evaluated student answers to detect topic/module-level weaknesses.
 * Maps question accuracy by parent module/topic.
 * @param {number} userId
 * @param {number|null} courseId
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getStudentTopicAccuracyAnalysis(userId, courseId = null, connection = null) {
  const db = connection || getPool();
  const params = [Number(userId)];
  let courseFilter = '';

  if (courseId) {
    courseFilter = ' AND a.course_id = ?';
    params.push(Number(courseId));
  }

  const [rows] = await db.query(
    `SELECT 
       COALESCE(cm.id, 0) AS module_id,
       COALESCE(cm.title, 'General / Cross-Module') AS topic_name,
       c.id AS course_id,
       c.course_name,
       COUNT(sa.id) AS total_questions_answered,
       SUM(IF(sa.is_correct = 1, 1, 0)) AS correct_answers,
       SUM(IF(sa.is_correct = 0, 1, 0)) AS incorrect_answers
     FROM student_answers sa
     JOIN assessment_attempts att ON att.id = sa.attempt_id
     JOIN assessments a ON a.id = att.assessment_id
     JOIN courses c ON c.id = a.course_id
     JOIN questions q ON q.id = sa.question_id
     LEFT JOIN course_modules cm ON cm.id = q.module_id
     WHERE att.user_id = ? AND att.status = 'evaluated' AND sa.is_evaluated = 1${courseFilter}
     GROUP BY cm.id, cm.title, c.id, c.course_name
     ORDER BY (SUM(IF(sa.is_correct = 1, 1, 0)) / COUNT(sa.id)) ASC`,
    params
  );

  return rows.map((r) => {
    const total = Number(r.total_questions_answered || 0);
    const correct = Number(r.correct_answers || 0);
    const incorrect = Number(r.incorrect_answers || 0);
    const accuracy = total > 0 ? Math.round((correct / total) * 10000) / 100 : 0.0;

    return {
      module_id: Number(r.module_id) || null,
      topic_name: r.topic_name,
      course_id: Number(r.course_id),
      course_name: r.course_name,
      total_questions_answered: total,
      correct_answers: correct,
      incorrect_answers: incorrect,
      accuracy_percentage: accuracy,
    };
  });
}

// ---------------------------------------------------------------------------
// 4. Learning Activity & Streak Queries
// ---------------------------------------------------------------------------

/**
 * Retrieves paginated learning activity log for a student.
 * @param {number} userId
 * @param {object} options
 * @param {object|null} connection
 * @returns {Promise<{ items: Array<object>, total: number }>}
 */
export async function getStudentActivityLog(userId, options = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(Math.max(1, Number(options.limit) || 10), 50);
  const offset = (page - 1) * limit;

  const params = [Number(userId)];
  let courseFilter = '';
  if (options.courseId) {
    courseFilter = ' AND al.course_id = ?';
    params.push(Number(options.courseId));
  }

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total 
     FROM audit_logs al 
     WHERE al.actor_id = ? AND al.action LIKE 'learning.%'${courseFilter}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT 
       al.id,
       al.action,
       al.created_at,
       al.details,
       c.id AS course_id,
       c.course_name,
       cl.id AS lesson_id,
       cl.title AS lesson_title
     FROM audit_logs al
     LEFT JOIN courses c ON c.id = al.course_id
     LEFT JOIN course_lessons cl ON cl.id = al.lesson_id
     WHERE al.actor_id = ? AND al.action LIKE 'learning.%'${courseFilter}
     ORDER BY al.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const items = rows.map((r) => {
    let parsedDetails = null;
    try {
      parsedDetails = typeof r.details === 'string' ? JSON.parse(r.details) : r.details;
    } catch {
      parsedDetails = r.details;
    }

    return {
      id: Number(r.id),
      action: r.action,
      course_id: r.course_id ? Number(r.course_id) : null,
      course_name: r.course_name || parsedDetails?.course_name || null,
      lesson_id: r.lesson_id ? Number(r.lesson_id) : null,
      lesson_title: r.lesson_title || parsedDetails?.lesson_title || null,
      timestamp: r.created_at,
      details: parsedDetails,
    };
  });

  return { items, total };
}

/**
 * Retrieves all distinct calendar dates (YYYY-MM-DD) on which the student performed learning activities.
 * Used for activity streak and consistency calculations.
 * @param {number} userId
 * @param {object|null} connection
 * @returns {Promise<Array<string>>}
 */
export async function getStudentLearningActivityDates(userId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT DISTINCT DATE(created_at) AS activity_date
     FROM audit_logs
     WHERE actor_id = ? AND action LIKE 'learning.%'
     ORDER BY activity_date DESC`,
    [Number(userId)]
  );

  return rows.map((r) => {
    if (r.activity_date instanceof Date) {
      return r.activity_date.toISOString().slice(0, 10);
    }
    return String(r.activity_date).slice(0, 10);
  });
}

// ---------------------------------------------------------------------------
// 5. Certificates Queries
// ---------------------------------------------------------------------------

/**
 * Retrieves active certificates earned by a student.
 * @param {number} userId
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getStudentEarnedCertificates(userId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       cert.id AS certificate_id,
       cert.course_id,
       cert.enrollment_id,
       cert.certificate_number,
       cert.issue_date,
       cert.status,
       c.course_name,
       c.slug AS course_slug
     FROM course_certificates cert
     JOIN courses c ON c.id = cert.course_id
     WHERE cert.user_id = ? AND cert.status = 'active'
     ORDER BY cert.issue_date DESC`,
    [Number(userId)]
  );

  return rows.map((r) => ({
    certificate_id: Number(r.certificate_id),
    course_id: Number(r.course_id),
    course_name: r.course_name,
    course_slug: r.course_slug,
    certificate_number: r.certificate_number,
    issue_date: r.issue_date,
    status: r.status,
  }));
}
