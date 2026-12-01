import * as defaultRepo from './instructor-analytics.repository.js';

let repo = defaultRepo;

/**
 * Injection hook for unit and mock integration testing.
 */
export function _setActiveRepo(customRepo) {
  repo = customRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

// ---------------------------------------------------------------------------
// Authorization & Ownership Verification
// ---------------------------------------------------------------------------

export async function assertInstructorCourseAccess(userId, userRole, courseId) {
  const numCourseId = Number(courseId);
  const courses = await repo.resolveInstructorCourses(userId, userRole);
  const courseIds = courses.map(c => Number(c.id));

  if (!courseIds.includes(numCourseId)) {
    const err = new Error('Forbidden: You are not authorized to access analytics for this course');
    err.statusCode = 403;
    throw err;
  }

  const course = courses.find(c => Number(c.id) === numCourseId) || (await repo.getCourseBasicInfo(numCourseId));
  if (!course) {
    const err = new Error('Course not found');
    err.statusCode = 404;
    throw err;
  }

  return course;
}

// ---------------------------------------------------------------------------
// 1. Instructor Dashboard Overview
// ---------------------------------------------------------------------------

export async function getInstructorDashboardOverview(userId, userRole) {
  const courses = await repo.resolveInstructorCourses(userId, userRole);
  const courseIds = courses.map(c => Number(c.id));

  const metrics = await repo.getInstructorDashboardMetrics(courseIds);
  return {
    instructor_courses_count: courseIds.length,
    ...metrics,
  };
}

// ---------------------------------------------------------------------------
// 2. Instructor Courses Overview
// ---------------------------------------------------------------------------

export async function getInstructorCoursesOverview(userId, userRole) {
  const courses = await repo.resolveInstructorCourses(userId, userRole);

  const summaries = await Promise.all(
    courses.map(async (c) => {
      const detailed = await repo.getCourseDetailedAnalytics(c.id);
      return {
        id: c.id,
        course_name: c.course_name,
        slug: c.slug,
        status: c.status,
        created_at: c.created_at,
        total_enrolled: detailed?.enrollments?.total_enrollments || 0,
        active_students: detailed?.enrollments?.active_enrollments || 0,
        completed_students: detailed?.enrollments?.completed_enrollments || 0,
        completion_rate: detailed?.enrollments?.completion_rate || 0.0,
        average_progress: detailed?.progress_distribution?.average_progress || 0.0,
        certificates_issued: detailed?.completion_analytics?.certificates_issued || 0,
      };
    })
  );

  return summaries;
}

// ---------------------------------------------------------------------------
// 3. Detailed Course Analytics
// ---------------------------------------------------------------------------

export async function getCourseDetailedAnalytics(userId, userRole, courseId) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  const data = await repo.getCourseDetailedAnalytics(courseId);
  if (!data) {
    const err = new Error('Course not found');
    err.statusCode = 404;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// 4. Student Performance Analytics
// ---------------------------------------------------------------------------

export async function getCourseStudentsAnalytics(userId, userRole, courseId, filters = {}) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  const result = await repo.getCourseStudentsPerformance(courseId, filters);

  // Apply progress range filter in memory if provided
  let filteredItems = result.items;
  if (filters.progress_range) {
    filteredItems = filteredItems.filter(s => {
      const p = s.progress_percentage;
      if (filters.progress_range === '0') return p === 0;
      if (filters.progress_range === '1-25') return p > 0 && p <= 25;
      if (filters.progress_range === '26-50') return p > 25 && p <= 50;
      if (filters.progress_range === '51-75') return p > 50 && p <= 75;
      if (filters.progress_range === '76-99') return p > 75 && p < 100;
      if (filters.progress_range === '100') return p === 100;
      return true;
    });
  }

  // Attach at-risk summary to student performance
  const now = Date.now();
  const enrichedItems = filteredItems.map(s => {
    const risk = evaluateStudentRiskSignals(s, now);
    return {
      ...s,
      risk_category: risk.category,
      risk_severity: risk.severity,
      risk_reasons: risk.reasons,
    };
  });

  return {
    items: enrichedItems,
    total: filters.progress_range ? enrichedItems.length : result.total,
    page: result.page,
    limit: result.limit,
  };
}

// ---------------------------------------------------------------------------
// 5. Deterministic At-Risk Student Detection Engine
// ---------------------------------------------------------------------------

export function evaluateStudentRiskSignals(student, referenceTimeMs = Date.now()) {
  const reasons = [];
  const activeSignals = [];

  // Completed students are not at risk
  if (student.enrollment_status === 'completed' || student.progress_percentage === 100) {
    return {
      category: 'none',
      severity: 'none',
      reasons: [],
    };
  }

  const enrolledAtMs = new Date(student.enrolled_at).getTime();
  const daysSinceEnrollment = (referenceTimeMs - enrolledAtMs) / (1000 * 60 * 60 * 24);

  // Signal 1: Inactivity (No activity in last 14 days, with enrollment age > 14 days)
  if (daysSinceEnrollment >= 14) {
    if (!student.last_activity_at) {
      activeSignals.push('inactive');
      reasons.push('No learning activity recorded since enrollment (over 14 days ago)');
    } else {
      const lastActivityMs = new Date(student.last_activity_at).getTime();
      const daysSinceActivity = (referenceTimeMs - lastActivityMs) / (1000 * 60 * 60 * 24);
      if (daysSinceActivity >= 14) {
        activeSignals.push('inactive');
        reasons.push(`Inactive for ${Math.floor(daysSinceActivity)} days`);
      }
    }
  }

  // Signal 2: Slow progress (Enrolled > 21 days ago, but progress < 25%)
  if (daysSinceEnrollment >= 21 && student.progress_percentage < 25) {
    activeSignals.push('slow_progress');
    reasons.push(`Slow progress: Only ${student.progress_percentage}% completed after ${Math.floor(daysSinceEnrollment)} days`);
  }

  // Signal 3: Assessment Struggling (Multiple attempts with repeated failures)
  if (student.assessment_attempts_count >= 2 && student.assessments_passed_count === 0) {
    activeSignals.push('assessment_struggling');
    reasons.push(`Assessment struggling: ${student.assessment_attempts_count} attempts with 0 passed assessments`);
  }

  // Signal 4: Deadline Risk (Access expires within 14 days and progress < 75%)
  if (student.access_expires_at) {
    const expiresAtMs = new Date(student.access_expires_at).getTime();
    const daysUntilExpiry = (expiresAtMs - referenceTimeMs) / (1000 * 60 * 60 * 24);
    if (daysUntilExpiry > 0 && daysUntilExpiry <= 14 && student.progress_percentage < 75) {
      activeSignals.push('deadline_risk');
      reasons.push(`Enrollment access expires in ${Math.ceil(daysUntilExpiry)} days with ${student.progress_percentage}% completed`);
    }
  }

  if (activeSignals.length === 0) {
    return {
      category: 'none',
      severity: 'none',
      reasons: [],
    };
  }

  let severity = 'low';
  if (activeSignals.length >= 2 || activeSignals.includes('deadline_risk')) {
    severity = 'high';
  } else if (activeSignals.includes('inactive') || activeSignals.includes('assessment_struggling')) {
    severity = 'medium';
  }

  let category = activeSignals[0];
  if (activeSignals.length > 1) {
    category = 'multiple_risk_signals';
  }

  return {
    category,
    severity,
    reasons,
  };
}

export async function getCourseAtRiskStudents(userId, userRole, courseId, filters = {}) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  const result = await repo.getCourseStudentsPerformance(courseId, { status: 'active', limit: 100 });

  const now = Date.now();
  const atRiskList = [];

  for (const s of result.items) {
    const risk = evaluateStudentRiskSignals(s, now);
    if (risk.category !== 'none') {
      if (!filters.severity || filters.severity === risk.severity) {
        if (!filters.risk_category || filters.risk_category === risk.category) {
          atRiskList.push({
            user_id: s.user_id,
            student_name: s.student_name,
            enrolled_at: s.enrolled_at,
            progress_percentage: s.progress_percentage,
            last_activity_at: s.last_activity_at,
            risk_category: risk.category,
            risk_severity: risk.severity,
            risk_reasons: risk.reasons,
          });
        }
      }
    }
  }

  return {
    course_id: Number(courseId),
    total_at_risk: atRiskList.length,
    students: atRiskList,
  };
}

// ---------------------------------------------------------------------------
// 6. Curriculum & Lesson Analytics
// ---------------------------------------------------------------------------

export async function getCourseCurriculumAnalytics(userId, userRole, courseId) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  return repo.getCourseCurriculumAnalytics(courseId);
}

// ---------------------------------------------------------------------------
// 7. Assessment Analytics
// ---------------------------------------------------------------------------

export async function getCourseAssessmentsAnalytics(userId, userRole, courseId) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  return repo.getCourseAssessmentsAnalytics(courseId);
}

export async function getSingleAssessmentDetailedAnalytics(userId, userRole, courseId, assessmentId) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  const data = await repo.getSingleAssessmentDetailedAnalytics(courseId, assessmentId);
  if (!data) {
    const err = new Error('Assessment not found for this course');
    err.statusCode = 404;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// 8. Engagement & Trends Analytics
// ---------------------------------------------------------------------------

export async function getCourseEngagementAnalytics(userId, userRole, courseId, days = 14) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  return repo.getCourseEngagementTrends(courseId, days);
}

export async function getCourseTrendsAnalytics(userId, userRole, courseId, options = {}) {
  await assertInstructorCourseAccess(userId, userRole, courseId);
  return repo.getCourseTimeSeriesTrends(courseId, options);
}
