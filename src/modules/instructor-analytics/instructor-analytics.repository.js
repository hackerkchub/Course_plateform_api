import { getPool } from '../../config/db.js';

// ---------------------------------------------------------------------------
// Course Ownership & Resolution
// ---------------------------------------------------------------------------

export async function resolveInstructorCourses(userId, userRole, connection = null) {
  const db = connection || getPool();

  if (['admin', 'super_admin'].includes(userRole)) {
    const sql = `SELECT id, course_name, slug, status, created_at, category_id, level FROM courses ORDER BY id ASC`;
    const [rows] = await db.query(sql);
    return rows;
  }

  // For instructor role:
  // Match either course_instructors junction OR courses.instructor_id directly
  const sql = `
    SELECT DISTINCT c.id, c.course_name, c.slug, c.status, c.created_at, c.category_id, c.level
    FROM courses c
    LEFT JOIN course_instructors ci ON ci.course_id = c.id
    LEFT JOIN instructors i ON i.id = ci.instructor_id
    WHERE i.user_id = ? OR c.instructor_id = ? OR c.instructor_id = (
      SELECT id FROM instructors WHERE user_id = ? LIMIT 1
    )
    ORDER BY c.id ASC
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(userId), Number(userId)]);
  return rows;
}

export async function getCourseBasicInfo(courseId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT c.id, c.course_name, c.slug, c.status, c.created_at, c.category_id, c.level, c.instructor_id,
           cat.name AS category_name
    FROM courses c
    LEFT JOIN categories cat ON cat.id = c.category_id
    WHERE c.id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(courseId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

// ---------------------------------------------------------------------------
// Instructor Dashboard Overview Aggregations
// ---------------------------------------------------------------------------

export async function getInstructorDashboardMetrics(courseIds, connection = null) {
  const db = connection || getPool();

  if (!courseIds || courseIds.length === 0) {
    return {
      courses: {
        total_courses: 0,
        published_courses: 0,
        draft_courses: 0,
        active_courses: 0,
        courses_with_no_enrollment: 0,
        total_modules: 0,
        total_lessons: 0,
      },
      students: {
        total_enrollments: 0,
        unique_students: 0,
        active_students: 0,
        completed_students: 0,
        in_progress_students: 0,
        inactive_students: 0,
      },
      learning: {
        average_course_progress: 0.0,
        overall_completion_rate: 0.0,
        average_lessons_completed_per_student: 0.0,
      },
      assessments: {
        total_assessment_attempts: 0,
        average_assessment_score: 0.0,
        assessment_pass_rate: 0.0,
        assessment_failure_rate: 0.0,
      },
      certificates: {
        certificates_issued: 0,
        certificate_eligible_students: 0,
        completion_to_certificate_conversion_rate: 0.0,
      },
    };
  }

  const inPlaceholders = courseIds.map(() => '?').join(',');

  // 1. Courses metrics
  const [courseRows] = await db.query(
    `SELECT 
       COUNT(*) AS total_courses,
       SUM(IF(status = 'published', 1, 0)) AS published_courses,
       SUM(IF(status = 'draft', 1, 0)) AS draft_courses,
       SUM(IF(status = 'archived', 1, 0)) AS archived_courses
     FROM courses WHERE id IN (${inPlaceholders})`,
    courseIds
  );

  const [moduleRows] = await db.query(
    `SELECT COUNT(*) AS total_modules FROM course_modules WHERE course_id IN (${inPlaceholders}) AND is_published = 1`,
    courseIds
  );

  const [lessonRows] = await db.query(
    `SELECT COUNT(*) AS total_lessons
     FROM course_lessons cl
     JOIN course_modules cm ON cm.id = cl.module_id
     WHERE cm.course_id IN (${inPlaceholders}) AND cl.is_published = 1 AND cm.is_published = 1`,
    courseIds
  );

  // 2. Student & Enrollment metrics
  const [enrollmentRows] = await db.query(
    `SELECT 
       COUNT(*) AS total_enrollments,
       COUNT(DISTINCT user_id) AS unique_students,
       SUM(IF(enrollment_status = 'active', 1, 0)) AS active_students,
       SUM(IF(enrollment_status = 'completed', 1, 0)) AS completed_students
     FROM course_enrollments
     WHERE course_id IN (${inPlaceholders}) AND enrollment_status IN ('active', 'completed')`,
    courseIds
  );

  // Inactive students (no audit activity in last 14 days)
  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const [inactiveRows] = await db.query(
    `SELECT COUNT(DISTINCT ce.user_id) AS inactive_students
     FROM course_enrollments ce
     WHERE ce.course_id IN (${inPlaceholders}) AND ce.enrollment_status = 'active'
       AND ce.user_id NOT IN (
         SELECT DISTINCT actor_id FROM audit_logs
         WHERE action LIKE 'learning.%' AND created_at >= ?
       )`,
    [...courseIds, fourteenDaysAgo]
  );

  // 3. Learning progress
  const [progressRows] = await db.query(
    `SELECT COUNT(*) AS total_completed_lessons
     FROM lesson_progress lp
     JOIN course_lessons cl ON cl.id = lp.lesson_id
     JOIN course_modules cm ON cm.id = cl.module_id
     WHERE cm.course_id IN (${inPlaceholders}) AND lp.completed = 1`,
    courseIds
  );

  // 4. Assessments metrics
  const [assessmentRows] = await db.query(
    `SELECT 
       COUNT(*) AS total_attempts,
       COALESCE(AVG(att.percentage), 0.0) AS avg_score,
       SUM(IF(att.is_passed = 1, 1, 0)) AS passed_count,
       SUM(IF(att.is_passed = 0 AND att.status = 'evaluated', 1, 0)) AS failed_count
     FROM assessment_attempts att
     JOIN assessments a ON a.id = att.assessment_id
     WHERE a.course_id IN (${inPlaceholders}) AND att.status = 'evaluated'`,
    courseIds
  );

  // 5. Certificates metrics
  const [certRows] = await db.query(
    `SELECT COUNT(*) AS cert_count FROM course_certificates WHERE course_id IN (${inPlaceholders}) AND status = 'active'`,
    courseIds
  );

  const totalEnrollments = Number(enrollmentRows[0]?.total_enrollments || 0);
  const completedStudents = Number(enrollmentRows[0]?.completed_students || 0);
  const activeStudents = Number(enrollmentRows[0]?.active_students || 0);
  const totalLessons = Number(lessonRows[0]?.total_lessons || 0);
  const totalCompletedLessons = Number(progressRows[0]?.total_completed_lessons || 0);
  const totalAttempts = Number(assessmentRows[0]?.total_attempts || 0);
  const passedCount = Number(assessmentRows[0]?.passed_count || 0);
  const certCount = Number(certRows[0]?.cert_count || 0);

  const overallCompletionRate = totalEnrollments > 0 ? Math.round((completedStudents / totalEnrollments) * 10000) / 100 : 0.0;
  const avgLessonsPerStudent = totalEnrollments > 0 ? Math.round((totalCompletedLessons / totalEnrollments) * 100) / 100 : 0.0;
  const avgCourseProgress = totalLessons > 0 && totalEnrollments > 0
    ? Math.min(100, Math.round((totalCompletedLessons / (totalLessons * totalEnrollments)) * 10000) / 100)
    : (overallCompletionRate);
  const passRate = totalAttempts > 0 ? Math.round((passedCount / totalAttempts) * 10000) / 100 : 0.0;
  const failRate = totalAttempts > 0 ? Math.round((100 - passRate) * 100) / 100 : 0.0;
  const certConversionRate = completedStudents > 0 ? Math.round((certCount / completedStudents) * 10000) / 100 : 0.0;

  return {
    courses: {
      total_courses: Number(courseRows[0]?.total_courses || 0),
      published_courses: Number(courseRows[0]?.published_courses || 0),
      draft_courses: Number(courseRows[0]?.draft_courses || 0),
      active_courses: Number(courseRows[0]?.published_courses || 0),
      courses_with_no_enrollment: 0,
      total_modules: Number(moduleRows[0]?.total_modules || 0),
      total_lessons: totalLessons,
    },
    students: {
      total_enrollments: totalEnrollments,
      unique_students: Number(enrollmentRows[0]?.unique_students || 0),
      active_students: activeStudents,
      completed_students: completedStudents,
      in_progress_students: totalEnrollments - completedStudents,
      inactive_students: Number(inactiveRows[0]?.inactive_students || 0),
    },
    learning: {
      average_course_progress: avgCourseProgress,
      overall_completion_rate: overallCompletionRate,
      average_lessons_completed_per_student: avgLessonsPerStudent,
    },
    assessments: {
      total_assessment_attempts: totalAttempts,
      average_assessment_score: Math.round(Number(assessmentRows[0]?.avg_score || 0) * 100) / 100,
      assessment_pass_rate: passRate,
      assessment_failure_rate: failRate,
    },
    certificates: {
      certificates_issued: certCount,
      certificate_eligible_students: completedStudents,
      completion_to_certificate_conversion_rate: certConversionRate,
    },
  };
}

// ---------------------------------------------------------------------------
// Course-Wise Detailed Analytics & Progress Distribution
// ---------------------------------------------------------------------------

export async function getCourseDetailedAnalytics(courseId, connection = null) {
  const db = connection || getPool();

  const course = await getCourseBasicInfo(courseId, connection);
  if (!course) return null;

  // Enrollment counts
  const [enrollmentRows] = await db.query(
    `SELECT 
       COUNT(*) AS total_enrollments,
       SUM(IF(enrollment_status = 'active', 1, 0)) AS active_enrollments,
       SUM(IF(enrollment_status = 'completed', 1, 0)) AS completed_enrollments,
       SUM(IF(enrollment_status IN ('expired', 'cancelled'), 1, 0)) AS expired_cancelled
     FROM course_enrollments
     WHERE course_id = ?`,
    [Number(courseId)]
  );

  // Total published lessons in course
  const [lessonRows] = await db.query(
    `SELECT COUNT(*) AS total_lessons
     FROM course_lessons cl
     JOIN course_modules cm ON cm.id = cl.module_id
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1`,
    [Number(courseId)]
  );
  const totalLessons = Number(lessonRows[0]?.total_lessons || 0);

  // Student progress distribution
  const [studentProgressRows] = await db.query(
    `SELECT 
       ce.user_id,
       ce.enrollment_status,
       ce.enrolled_at,
       ce.completed_at,
       (
         SELECT COUNT(*) 
         FROM lesson_progress lp
         JOIN course_lessons cl ON cl.id = lp.lesson_id
         JOIN course_modules cm ON cm.id = cl.module_id
         WHERE cm.course_id = ? AND lp.user_id = ce.user_id AND lp.completed = 1
       ) AS completed_lessons
     FROM course_enrollments ce
     WHERE ce.course_id = ? AND ce.enrollment_status IN ('active', 'completed')`,
    [Number(courseId), Number(courseId)]
  );

  let bucket0 = 0;
  let bucket1to25 = 0;
  let bucket26to50 = 0;
  let bucket51to75 = 0;
  let bucket76to99 = 0;
  let bucket100 = 0;
  let totalProgressSum = 0;
  let totalCompletedDaysSum = 0;
  let completedCountWithDates = 0;

  for (const s of studentProgressRows) {
    const cLessons = Number(s.completed_lessons || 0);
    const pct = totalLessons > 0 ? (cLessons / totalLessons) * 100 : (s.enrollment_status === 'completed' ? 100 : 0);
    totalProgressSum += pct;

    if (pct === 0) {
      bucket0++;
    } else if (pct <= 25) {
      bucket1to25++;
    } else if (pct <= 50) {
      bucket26to50++;
    } else if (pct <= 75) {
      bucket51to75++;
    } else if (pct < 100) {
      bucket76to99++;
    } else {
      bucket100++;
    }

    if (s.completed_at && s.enrolled_at) {
      const diffDays = (new Date(s.completed_at) - new Date(s.enrolled_at)) / (1000 * 60 * 60 * 24);
      if (diffDays >= 0) {
        totalCompletedDaysSum += diffDays;
        completedCountWithDates++;
      }
    }
  }

  const totalValidStudents = studentProgressRows.length;
  const avgProgress = totalValidStudents > 0 ? Math.round((totalProgressSum / totalValidStudents) * 100) / 100 : 0.0;
  const avgCompletionDays = completedCountWithDates > 0 ? Math.round((totalCompletedDaysSum / completedCountWithDates) * 10) / 10 : null;

  // Certificates count
  const [certRows] = await db.query(
    `SELECT COUNT(*) AS cert_count FROM course_certificates WHERE course_id = ? AND status = 'active'`,
    [Number(courseId)]
  );

  const totalEnrollments = Number(enrollmentRows[0]?.total_enrollments || 0);
  const completedEnrollments = Number(enrollmentRows[0]?.completed_enrollments || 0);
  const completionRate = totalEnrollments > 0 ? Math.round((completedEnrollments / totalEnrollments) * 10000) / 100 : 0.0;

  return {
    course: {
      id: course.id,
      title: course.course_name,
      slug: course.slug,
      status: course.status,
      created_at: course.created_at,
      category: course.category_name,
      level: course.level,
      total_lessons: totalLessons,
    },
    enrollments: {
      total_enrollments: totalEnrollments,
      active_enrollments: Number(enrollmentRows[0]?.active_enrollments || 0),
      completed_enrollments: completedEnrollments,
      expired_cancelled: Number(enrollmentRows[0]?.expired_cancelled || 0),
      completion_rate: completionRate,
    },
    progress_distribution: {
      total_students: totalValidStudents,
      average_progress: avgProgress,
      buckets: {
        '0%': bucket0,
        '1-25%': bucket1to25,
        '26-50%': bucket26to50,
        '51-75%': bucket51to75,
        '76-99%': bucket76to99,
        '100%': bucket100,
      },
    },
    completion_analytics: {
      completed_students: completedEnrollments,
      completion_rate: completionRate,
      average_completion_days: avgCompletionDays,
      certificates_issued: Number(certRows[0]?.cert_count || 0),
    },
  };
}

// ---------------------------------------------------------------------------
// Student Performance & At-Risk Analytics
// ---------------------------------------------------------------------------

export async function getCourseStudentsPerformance(courseId, filters = {}, connection = null) {
  const db = connection || getPool();

  const [lessonRows] = await db.query(
    `SELECT COUNT(*) AS total_lessons
     FROM course_lessons cl
     JOIN course_modules cm ON cm.id = cl.module_id
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1`,
    [Number(courseId)]
  );
  const totalLessons = Number(lessonRows[0]?.total_lessons || 0);

  const conditions = ['ce.course_id = ?'];
  const params = [Number(courseId)];

  if (filters.status) {
    conditions.push('ce.enrollment_status = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    conditions.push('(u.full_name LIKE ? OR u.email LIKE ?)');
    const term = `%${filters.search.trim()}%`;
    params.push(term, term);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countSql = `
    SELECT COUNT(*) AS total 
    FROM course_enrollments ce
    JOIN users u ON u.id = ce.user_id
    ${whereClause}
  `;
  const [countRows] = await db.query(countSql, params);
  const total = Number(countRows[0]?.total || 0);

  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const listSql = `
    SELECT 
      ce.id AS enrollment_id, ce.user_id, ce.enrollment_status, ce.enrolled_at, ce.completed_at, ce.access_expires_at,
      u.full_name AS student_name, u.email AS student_email,
      (
        SELECT COUNT(*)
        FROM lesson_progress lp
        JOIN course_lessons cl ON cl.id = lp.lesson_id
        JOIN course_modules cm ON cm.id = cl.module_id
        WHERE cm.course_id = ce.course_id AND lp.user_id = ce.user_id AND lp.completed = 1
      ) AS completed_lessons,
      (
        SELECT MAX(al.created_at)
        FROM audit_logs al
        WHERE al.actor_id = ce.user_id AND al.action LIKE 'learning.%'
      ) AS last_activity_at,
      (
        SELECT COUNT(*)
        FROM assessment_attempts att
        JOIN assessments a ON a.id = att.assessment_id
        WHERE a.course_id = ce.course_id AND att.user_id = ce.user_id
      ) AS assessment_attempts_count,
      (
        SELECT COUNT(DISTINCT att.assessment_id)
        FROM assessment_attempts att
        JOIN assessments a ON a.id = att.assessment_id
        WHERE a.course_id = ce.course_id AND att.user_id = ce.user_id AND att.is_passed = 1
      ) AS assessments_passed_count,
      (
        SELECT COUNT(*)
        FROM course_certificates cc
        WHERE cc.enrollment_id = ce.id AND cc.status = 'active'
      ) AS has_certificate
    FROM course_enrollments ce
    JOIN users u ON u.id = ce.user_id
    ${whereClause}
    ORDER BY ce.enrolled_at DESC
    LIMIT ? OFFSET ?
  `;

  const [rows] = await db.query(listSql, [...params, limit, offset]);

  const items = rows.map(r => {
    const cLessons = Number(r.completed_lessons || 0);
    const progress = totalLessons > 0 ? Math.round((cLessons / totalLessons) * 100) : (r.enrollment_status === 'completed' ? 100 : 0);

    return {
      enrollment_id: r.enrollment_id,
      user_id: r.user_id,
      student_name: r.student_name,
      student_email: r.student_email,
      enrollment_status: r.enrollment_status,
      enrolled_at: r.enrolled_at,
      completed_at: r.completed_at,
      access_expires_at: r.access_expires_at,
      total_lessons: totalLessons,
      completed_lessons: cLessons,
      progress_percentage: progress,
      last_activity_at: r.last_activity_at,
      assessment_attempts_count: Number(r.assessment_attempts_count || 0),
      assessments_passed_count: Number(r.assessments_passed_count || 0),
      is_course_completed: r.enrollment_status === 'completed',
      has_certificate: Boolean(r.has_certificate),
    };
  });

  return { items, total, page, limit };
}

// ---------------------------------------------------------------------------
// Lesson & Curriculum Analytics
// ---------------------------------------------------------------------------

export async function getCourseCurriculumAnalytics(courseId, connection = null) {
  const db = connection || getPool();

  const [enrollmentRows] = await db.query(
    `SELECT COUNT(DISTINCT user_id) AS enrolled_students 
     FROM course_enrollments 
     WHERE course_id = ? AND enrollment_status IN ('active', 'completed')`,
    [Number(courseId)]
  );
  const enrolledStudents = Number(enrollmentRows[0]?.enrolled_students || 0);

  // Fetch modules
  const [modules] = await db.query(
    `SELECT id, title, display_order 
     FROM course_modules 
     WHERE course_id = ? AND is_published = 1 
     ORDER BY display_order ASC`,
    [Number(courseId)]
  );

  // Fetch lessons with completion counts
  const [lessons] = await db.query(
    `SELECT 
       cl.id, cl.module_id, cl.title, cl.display_order, cl.duration_seconds, cl.is_published,
       (
         SELECT COUNT(DISTINCT lp.user_id)
         FROM lesson_progress lp
         JOIN course_enrollments ce ON ce.user_id = lp.user_id AND ce.course_id = ?
         WHERE lp.lesson_id = cl.id
       ) AS started_count,
       (
         SELECT COUNT(DISTINCT lp.user_id)
         FROM lesson_progress lp
         JOIN course_enrollments ce ON ce.user_id = lp.user_id AND ce.course_id = ?
         WHERE lp.lesson_id = cl.id AND lp.completed = 1
       ) AS completed_count
     FROM course_lessons cl
     JOIN course_modules cm ON cm.id = cl.module_id
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1
     ORDER BY cm.display_order ASC, cl.display_order ASC`,
    [Number(courseId), Number(courseId), Number(courseId)]
  );

  const difficultLessons = [];
  let previousRate = null;

  const lessonAnalytics = lessons.map(l => {
    const started = Number(l.started_count || 0);
    const completed = Number(l.completed_count || 0);
    const rate = enrolledStudents > 0 ? Math.round((completed / enrolledStudents) * 10000) / 100 : 0.0;
    const unstarted = Math.max(0, enrolledStudents - started);

    // Difficulty heuristic: completion rate < 40% OR drop > 25% from previous lesson
    if (enrolledStudents >= 3) {
      if (rate < 40.0 || (previousRate !== null && previousRate - rate >= 25.0)) {
        difficultLessons.push({
          lesson_id: l.id,
          title: l.title,
          module_id: l.module_id,
          completion_rate: rate,
          reason: rate < 40.0 ? 'Low completion rate (< 40%)' : `Sharp drop-off from previous lesson (-${Math.round(previousRate - rate)}%)`,
        });
      }
    }
    previousRate = rate;

    return {
      id: l.id,
      module_id: l.module_id,
      title: l.title,
      display_order: l.display_order,
      duration_seconds: l.duration_seconds,
      enrolled_students: enrolledStudents,
      started_students: started,
      completed_students: completed,
      completion_rate: rate,
      unstarted_students: unstarted,
    };
  });

  const moduleAnalytics = modules.map(m => {
    const mLessons = lessonAnalytics.filter(l => l.module_id === m.id);
    const avgRate = mLessons.length > 0
      ? Math.round((mLessons.reduce((sum, l) => sum + l.completion_rate, 0) / mLessons.length) * 100) / 100
      : 0.0;
    return {
      id: m.id,
      title: m.title,
      display_order: m.display_order,
      total_lessons: mLessons.length,
      average_completion_rate: avgRate,
    };
  });

  return {
    course_id: Number(courseId),
    enrolled_students: enrolledStudents,
    modules: moduleAnalytics,
    lessons: lessonAnalytics,
    difficult_lessons: difficultLessons,
  };
}

// ---------------------------------------------------------------------------
// Assessment Performance & Question Analytics
// ---------------------------------------------------------------------------

export async function getCourseAssessmentsAnalytics(courseId, connection = null) {
  const db = connection || getPool();

  const [enrollmentRows] = await db.query(
    `SELECT COUNT(DISTINCT user_id) AS enrolled_students 
     FROM course_enrollments 
     WHERE course_id = ? AND enrollment_status IN ('active', 'completed')`,
    [Number(courseId)]
  );
  const enrolledStudents = Number(enrollmentRows[0]?.enrolled_students || 0);

  const [assessments] = await db.query(
    `SELECT 
       a.id, a.title, a.assessment_type, a.passing_percentage, a.total_marks,
       COUNT(att.id) AS total_attempts,
       COUNT(DISTINCT att.user_id) AS unique_students_attempted,
       COALESCE(AVG(att.percentage), 0.0) AS avg_score,
       COALESCE(MAX(att.percentage), 0.0) AS max_score,
       COALESCE(MIN(att.percentage), 0.0) AS min_score,
       SUM(IF(att.is_passed = 1, 1, 0)) AS passed_count,
       SUM(IF(att.is_passed = 0 AND att.status = 'evaluated', 1, 0)) AS failed_count
     FROM assessments a
     LEFT JOIN assessment_attempts att ON att.assessment_id = a.id AND att.status = 'evaluated'
     WHERE a.course_id = ? AND a.status = 'published'
     GROUP BY a.id`,
    [Number(courseId)]
  );

  return assessments.map(a => {
    const totalAttempts = Number(a.total_attempts || 0);
    const uniqueAttempted = Number(a.unique_students_attempted || 0);
    const passed = Number(a.passed_count || 0);
    const passRate = totalAttempts > 0 ? Math.round((passed / totalAttempts) * 10000) / 100 : 0.0;
    const retryRate = uniqueAttempted > 0 ? Math.round((totalAttempts / uniqueAttempted) * 100) / 100 : 1.0;

    return {
      id: a.id,
      title: a.title,
      assessment_type: a.assessment_type,
      passing_percentage: Number(a.passing_percentage),
      total_marks: Number(a.total_marks),
      enrolled_students: enrolledStudents,
      students_attempted: uniqueAttempted,
      students_not_attempted: Math.max(0, enrolledStudents - uniqueAttempted),
      total_attempts: totalAttempts,
      average_score: Math.round(Number(a.avg_score) * 100) / 100,
      highest_score: Number(a.max_score),
      lowest_score: Number(a.min_score),
      pass_rate: passRate,
      failure_rate: totalAttempts > 0 ? Math.round((100 - passRate) * 100) / 100 : 0.0,
      retry_rate: retryRate,
    };
  });
}

export async function getSingleAssessmentDetailedAnalytics(courseId, assessmentId, connection = null) {
  const db = connection || getPool();

  const [assessmentRows] = await db.query(
    `SELECT a.*, c.course_name
     FROM assessments a
     JOIN courses c ON c.id = a.course_id
     WHERE a.id = ? AND a.course_id = ?
     LIMIT 1`,
    [Number(assessmentId), Number(courseId)]
  );
  if (!assessmentRows || assessmentRows.length === 0) return null;
  const assessment = assessmentRows[0];

  // Question-level metrics
  const [questions] = await db.query(
    `SELECT 
       q.id, q.question_text, q.question_type, COALESCE(aq.marks, q.marks) AS marks,
       aq.display_order,
       (
         SELECT COUNT(*)
         FROM student_answers sa
         JOIN assessment_attempts att ON att.id = sa.attempt_id
         WHERE att.assessment_id = ? AND sa.question_id = q.id
       ) AS total_answers,
       (
         SELECT COUNT(*)
         FROM student_answers sa
         JOIN assessment_attempts att ON att.id = sa.attempt_id
         WHERE att.assessment_id = ? AND sa.question_id = q.id AND sa.is_correct = 1
       ) AS correct_count
     FROM assessment_questions aq
     JOIN questions q ON q.id = aq.question_id
     WHERE aq.assessment_id = ?
     ORDER BY aq.display_order ASC`,
    [Number(assessmentId), Number(assessmentId), Number(assessmentId)]
  );

  const questionStats = questions.map(q => {
    const totalAns = Number(q.total_answers || 0);
    const correct = Number(q.correct_count || 0);
    const incorrect = Math.max(0, totalAns - correct);
    const successPct = totalAns > 0 ? Math.round((correct / totalAns) * 10000) / 100 : 0.0;

    let difficulty = 'medium';
    if (totalAns >= 2) {
      if (successPct < 40.0) difficulty = 'hard';
      else if (successPct >= 75.0) difficulty = 'easy';
    }

    return {
      question_id: q.id,
      question_text: q.question_text,
      question_type: q.question_type,
      marks: Number(q.marks),
      display_order: q.display_order,
      total_answers: totalAns,
      correct_answers: correct,
      incorrect_answers: incorrect,
      success_percentage: successPct,
      empirical_difficulty: difficulty,
    };
  });

  return {
    assessment_id: assessment.id,
    course_id: assessment.course_id,
    title: assessment.title,
    assessment_type: assessment.assessment_type,
    passing_percentage: Number(assessment.passing_percentage),
    total_marks: Number(assessment.total_marks),
    questions: questionStats,
  };
}

// ---------------------------------------------------------------------------
// Engagement Trends & Time-Series Analytics
// ---------------------------------------------------------------------------

export async function getCourseEngagementTrends(courseId, days = 14, connection = null) {
  const db = connection || getPool();

  const startDate = new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000);

  // Daily active students based on audit_logs
  const [activityRows] = await db.query(
    `SELECT 
       DATE(al.created_at) AS date,
       COUNT(DISTINCT al.actor_id) AS active_students,
       COUNT(*) AS total_learning_events
     FROM audit_logs al
     WHERE al.action LIKE 'learning.%' AND al.created_at >= ?
     GROUP BY DATE(al.created_at)
     ORDER BY date ASC`,
    [startDate]
  );

  // Recent 20 learning activity events
  const [recentEvents] = await db.query(
    `SELECT 
       al.id, al.actor_id, al.action, al.created_at,
       u.full_name AS student_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.actor_id
     WHERE al.action LIKE 'learning.%' AND al.created_at >= ?
     ORDER BY al.created_at DESC
     LIMIT 20`,
    [startDate]
  );

  return {
    course_id: Number(courseId),
    days_analyzed: days,
    daily_active_students: activityRows.map(r => ({
      date: r.date,
      active_students: Number(r.active_students),
      total_events: Number(r.total_learning_events),
    })),
    recent_events: recentEvents,
  };
}

export async function getCourseTimeSeriesTrends(courseId, options = {}, connection = null) {
  const db = connection || getPool();

  const startDate = options.start_date || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const endDate = options.end_date || new Date().toISOString().split('T')[0];

  // Group by date
  const [enrollmentTrends] = await db.query(
    `SELECT 
       DATE(enrolled_at) AS date,
       COUNT(*) AS count
     FROM course_enrollments
     WHERE course_id = ? AND enrolled_at >= ? AND enrolled_at <= CONCAT(?, ' 23:59:59')
     GROUP BY DATE(enrolled_at)
     ORDER BY date ASC`,
    [Number(courseId), startDate, endDate]
  );

  const [completionTrends] = await db.query(
    `SELECT 
       DATE(completed_at) AS date,
       COUNT(*) AS count
     FROM course_enrollments
     WHERE course_id = ? AND completed_at IS NOT NULL AND completed_at >= ? AND completed_at <= CONCAT(?, ' 23:59:59')
     GROUP BY DATE(completed_at)
     ORDER BY date ASC`,
    [Number(courseId), startDate, endDate]
  );

  const [assessmentTrends] = await db.query(
    `SELECT 
       DATE(att.started_at) AS date,
       COUNT(*) AS count
     FROM assessment_attempts att
     JOIN assessments a ON a.id = att.assessment_id
     WHERE a.course_id = ? AND att.started_at >= ? AND att.started_at <= CONCAT(?, ' 23:59:59')
     GROUP BY DATE(att.started_at)
     ORDER BY date ASC`,
    [Number(courseId), startDate, endDate]
  );

  return {
    course_id: Number(courseId),
    range: { start_date: startDate, end_date: endDate },
    enrollments_trend: enrollmentTrends,
    completions_trend: completionTrends,
    assessments_trend: assessmentTrends,
  };
}
