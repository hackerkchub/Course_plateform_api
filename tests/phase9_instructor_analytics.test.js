import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  courseIdParamSchema,
  assessmentIdParamSchema,
  courseAndAssessmentParamSchema,
  studentAnalyticsQuerySchema,
  atRiskQuerySchema,
  trendsQuerySchema,
} from '../src/modules/instructor-analytics/instructor-analytics.validation.js';
import {
  assertInstructorCourseAccess,
  getInstructorDashboardOverview,
  getInstructorCoursesOverview,
  getCourseDetailedAnalytics,
  getCourseStudentsAnalytics,
  evaluateStudentRiskSignals,
  getCourseAtRiskStudents,
  getCourseCurriculumAnalytics,
  getCourseAssessmentsAnalytics,
  getSingleAssessmentDetailedAnalytics,
  getCourseEngagementAnalytics,
  getCourseTrendsAnalytics,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/instructor-analytics/instructor-analytics.service.js';
import * as controller from '../src/modules/instructor-analytics/instructor-analytics.controller.js';

describe('Phase 9: Instructor Teaching Dashboard & Course Analytics Test Suite', () => {

  // Mock State Fixtures
  let mockCourses = [];
  let mockCourseInstructors = [];
  let mockEnrollments = [];
  let mockModules = [];
  let mockLessons = [];
  let mockLessonProgress = [];
  let mockAssessments = [];
  let mockAssessmentQuestions = [];
  let mockStudentAnswers = [];
  let mockAttempts = [];
  let mockCertificates = [];
  let mockAuditLogs = [];

  function resetMockState() {
    mockLessonProgress = [];
    mockStudentAnswers = [];
    mockAttempts = [];
    mockCertificates = [];
    mockAuditLogs = [];

    // Instructor 50 owns Course 1 & Course 2
    // Instructor 60 owns Course 3
    mockCourses = [
      {
        id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        slug: 'full-stack-js-mastery',
        status: 'published',
        created_at: '2026-01-01T00:00:00Z',
        category_id: 10,
        category_name: 'Web Development',
        level: 'intermediate',
        instructor_id: 50,
      },
      {
        id: 2,
        course_name: 'Python for Data Science',
        slug: 'python-data-science',
        status: 'published',
        created_at: '2026-01-15T00:00:00Z',
        category_id: 11,
        category_name: 'Data Science',
        level: 'beginner',
        instructor_id: 50,
      },
      {
        id: 3,
        course_name: 'DevOps & Docker Deployment',
        slug: 'devops-docker',
        status: 'published',
        created_at: '2026-02-01T00:00:00Z',
        category_id: 12,
        category_name: 'DevOps',
        level: 'advanced',
        instructor_id: 60, // Owned by another instructor
      },
    ];

    mockCourseInstructors = [
      { course_id: 1, instructor_id: 50, is_primary: 1 },
      { course_id: 2, instructor_id: 50, is_primary: 1 },
      { course_id: 3, instructor_id: 60, is_primary: 1 },
    ];

    // Modules for Course 1
    mockModules = [
      { id: 101, course_id: 1, title: 'Module 1: Basics', display_order: 1, is_published: 1 },
      { id: 102, course_id: 1, title: 'Module 2: Advanced', display_order: 2, is_published: 1 },
    ];

    // Lessons for Course 1 (4 lessons: 2 in Module 1, 2 in Module 2)
    mockLessons = [
      { id: 1, module_id: 101, title: 'JS Syntax', display_order: 1, duration_seconds: 600, is_published: 1 },
      { id: 2, module_id: 101, title: 'Functions & Scope', display_order: 2, duration_seconds: 800, is_published: 1 },
      { id: 3, module_id: 102, title: 'Async & Promises', display_order: 1, duration_seconds: 1200, is_published: 1 },
      { id: 4, module_id: 102, title: 'Event Loop', display_order: 2, duration_seconds: 1500, is_published: 1 },
    ];

    // Enrollments:
    // Course 1 has Students 10, 20, 30, 40
    // Student 10: Completed (enrolled 30 days ago, completed 5 days ago)
    // Student 20: In-progress normal (enrolled 10 days ago, 50% done, active today)
    // Student 30: Inactive & slow progress (enrolled 25 days ago, 25% done, inactive for 18 days)
    // Student 40: Deadline risk & assessment struggling (enrolled 40 days ago, expires in 5 days, 0% progress, 2 failed attempts)
    mockEnrollments = [
      {
        id: 201,
        user_id: 10,
        course_id: 1,
        student_name: 'Alice Student',
        student_email: 'alice@example.com',
        enrollment_status: 'completed',
        enrolled_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-25T00:00:00Z',
        access_expires_at: null,
      },
      {
        id: 202,
        user_id: 20,
        course_id: 1,
        student_name: 'Bob Progressing',
        student_email: 'bob@example.com',
        enrollment_status: 'active',
        enrolled_at: '2026-02-10T00:00:00Z',
        completed_at: null,
        access_expires_at: '2026-05-10T00:00:00Z',
      },
      {
        id: 203,
        user_id: 30,
        student_name: 'Charlie Inactive',
        student_email: 'charlie@example.com',
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-01-15T00:00:00Z',
        completed_at: null,
        access_expires_at: '2026-06-15T00:00:00Z',
      },
      {
        id: 204,
        user_id: 40,
        student_name: 'Dave AtRisk',
        student_email: 'dave@example.com',
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-01-01T00:00:00Z',
        completed_at: null,
        access_expires_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(), // Expires in 5 days!
      },
      // Student 10 also enrolled in Course 2 (demonstrates unique student deduplication)
      {
        id: 205,
        user_id: 10,
        student_name: 'Alice Student',
        student_email: 'alice@example.com',
        course_id: 2,
        enrollment_status: 'active',
        enrolled_at: '2026-02-01T00:00:00Z',
        completed_at: null,
        access_expires_at: null,
      },
    ];

    // Lesson Progress in Course 1:
    // Alice (10): Completed all 4
    mockLessonProgress.push(
      { user_id: 10, lesson_id: 1, completed: 1 },
      { user_id: 10, lesson_id: 2, completed: 1 },
      { user_id: 10, lesson_id: 3, completed: 1 },
      { user_id: 10, lesson_id: 4, completed: 1 }
    );
    // Bob (20): Started and completed 1 & 2 (50%)
    mockLessonProgress.push(
      { user_id: 20, lesson_id: 1, completed: 1 },
      { user_id: 20, lesson_id: 2, completed: 1 },
      { user_id: 20, lesson_id: 3, completed: 0 } // started 3
    );
    // Charlie (30): Completed only lesson 1 (25%)
    mockLessonProgress.push(
      { user_id: 30, lesson_id: 1, completed: 1 }
    );
    // Dave (40): 0 lessons completed

    // Assessments for Course 1:
    mockAssessments = [
      {
        id: 501,
        course_id: 1,
        title: 'Midterm Quiz',
        assessment_type: 'quiz',
        passing_percentage: 60.0,
        total_marks: 10.0,
        status: 'published',
      },
      {
        id: 502,
        course_id: 1,
        title: 'Final Examination',
        assessment_type: 'final_assessment',
        passing_percentage: 70.0,
        total_marks: 20.0,
        status: 'published',
      },
    ];

    mockAssessmentQuestions = [
      { id: 1, assessment_id: 501, question_text: 'What is JS?', question_type: 'single_choice', marks: 5.0, display_order: 1 },
      { id: 2, assessment_id: 501, question_text: 'What is Closure?', question_type: 'short_answer', marks: 5.0, display_order: 2 },
    ];

    // Student Answers for Assessment 501
    mockStudentAnswers = [
      { attempt_id: 1001, question_id: 1, is_correct: 1 },
      { attempt_id: 1001, question_id: 2, is_correct: 1 },
      { attempt_id: 1002, question_id: 1, is_correct: 1 },
      { attempt_id: 1002, question_id: 2, is_correct: 0 },
      { attempt_id: 1003, question_id: 1, is_correct: 0 },
      { attempt_id: 1003, question_id: 2, is_correct: 0 },
    ];

    // Attempts:
    // Alice (10): Passed both (attempt 1001)
    // Bob (20): Passed Midterm (attempt 1002, score: 70%)
    // Dave (40): Failed twice (attempts 1003 & 1004, score: 30%, 40%)
    mockAttempts = [
      { id: 1001, assessment_id: 501, user_id: 10, status: 'evaluated', percentage: 100.0, is_passed: 1, started_at: '2026-01-20T00:00:00Z' },
      { id: 1002, assessment_id: 501, user_id: 20, status: 'evaluated', percentage: 70.0, is_passed: 1, started_at: '2026-02-15T00:00:00Z' },
      { id: 1003, assessment_id: 501, user_id: 40, status: 'evaluated', percentage: 30.0, is_passed: 0, started_at: '2026-02-10T00:00:00Z' },
      { id: 1004, assessment_id: 501, user_id: 40, status: 'evaluated', percentage: 40.0, is_passed: 0, started_at: '2026-02-12T00:00:00Z' },
    ];

    // Certificates:
    // Alice (10) has active certificate for Course 1
    mockCertificates = [
      { id: 1, course_id: 1, enrollment_id: 201, user_id: 10, certificate_number: 'GDX-2026-ALICE-1', status: 'active' },
    ];

    // Audit logs for learning activities:
    // Bob (20) active today
    // Charlie (30) active 20 days ago
    mockAuditLogs = [
      { id: 1, actor_id: 20, action: 'learning.lesson_started', created_at: new Date().toISOString() },
      { id: 2, actor_id: 20, action: 'learning.lesson_completed', created_at: new Date().toISOString() },
      { id: 3, actor_id: 30, action: 'learning.lesson_started', created_at: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString() },
    ];
  }

  // Mock Repository Object
  const mockRepo = {
    resolveInstructorCourses: async (userId, userRole) => {
      if (['admin', 'super_admin'].includes(userRole)) {
        return mockCourses;
      }
      return mockCourses.filter(c => c.instructor_id === Number(userId));
    },

    getCourseBasicInfo: async (courseId) => {
      return mockCourses.find(c => c.id === Number(courseId)) || null;
    },

    getInstructorDashboardMetrics: async (courseIds) => {
      if (!courseIds || courseIds.length === 0) {
        return {
          courses: { total_courses: 0, published_courses: 0, draft_courses: 0, active_courses: 0, courses_with_no_enrollment: 0, total_modules: 0, total_lessons: 0 },
          students: { total_enrollments: 0, unique_students: 0, active_students: 0, completed_students: 0, in_progress_students: 0, inactive_students: 0 },
          learning: { average_course_progress: 0.0, overall_completion_rate: 0.0, average_lessons_completed_per_student: 0.0 },
          assessments: { total_assessment_attempts: 0, average_assessment_score: 0.0, assessment_pass_rate: 0.0, assessment_failure_rate: 0.0 },
          certificates: { certificates_issued: 0, certificate_eligible_students: 0, completion_to_certificate_conversion_rate: 0.0 },
        };
      }

      const relevantCourses = mockCourses.filter(c => courseIds.includes(c.id));
      const relevantEnrollments = mockEnrollments.filter(e => courseIds.includes(e.course_id));
      const uniqueStudents = new Set(relevantEnrollments.map(e => e.user_id)).size;
      const completedStudents = relevantEnrollments.filter(e => e.enrollment_status === 'completed').length;
      const activeStudents = relevantEnrollments.filter(e => e.enrollment_status === 'active').length;

      const relevantLessons = mockLessons;
      const relevantProgress = mockLessonProgress;
      const relevantAttempts = mockAttempts.filter(a => {
        const ass = mockAssessments.find(x => x.id === a.assessment_id);
        return ass && courseIds.includes(ass.course_id);
      });

      const totalAttempts = relevantAttempts.length;
      const passedAttempts = relevantAttempts.filter(a => a.is_passed === 1).length;
      const avgScore = totalAttempts > 0 ? relevantAttempts.reduce((sum, a) => sum + a.percentage, 0) / totalAttempts : 0.0;
      const passRate = totalAttempts > 0 ? (passedAttempts / totalAttempts) * 100 : 0.0;
      const completionRate = relevantEnrollments.length > 0 ? (completedStudents / relevantEnrollments.length) * 100 : 0.0;

      return {
        courses: {
          total_courses: relevantCourses.length,
          published_courses: relevantCourses.filter(c => c.status === 'published').length,
          draft_courses: relevantCourses.filter(c => c.status === 'draft').length,
          active_courses: relevantCourses.filter(c => c.status === 'published').length,
          courses_with_no_enrollment: 0,
          total_modules: mockModules.length,
          total_lessons: relevantLessons.length,
        },
        students: {
          total_enrollments: relevantEnrollments.length,
          unique_students: uniqueStudents,
          active_students: activeStudents,
          completed_students: completedStudents,
          in_progress_students: relevantEnrollments.length - completedStudents,
          inactive_students: 1, // Student 30 is inactive
        },
        learning: {
          average_course_progress: 43.75, // across enrollments
          overall_completion_rate: completionRate,
          average_lessons_completed_per_student: 1.75,
        },
        assessments: {
          total_assessment_attempts: totalAttempts,
          average_assessment_score: avgScore,
          assessment_pass_rate: passRate,
          assessment_failure_rate: 100 - passRate,
        },
        certificates: {
          certificates_issued: mockCertificates.length,
          certificate_eligible_students: completedStudents,
          completion_to_certificate_conversion_rate: completedStudents > 0 ? (mockCertificates.length / completedStudents) * 100 : 0.0,
        },
      };
    },

    getCourseDetailedAnalytics: async (courseId) => {
      const course = mockCourses.find(c => c.id === Number(courseId));
      if (!course) return null;

      const enrollments = mockEnrollments.filter(e => e.course_id === Number(courseId));
      const activeEnrollments = enrollments.filter(e => e.enrollment_status === 'active').length;
      const completedEnrollments = enrollments.filter(e => e.enrollment_status === 'completed').length;
      const completionRate = enrollments.length > 0 ? (completedEnrollments / enrollments.length) * 100 : 0.0;

      return {
        course: {
          id: course.id,
          title: course.course_name,
          slug: course.slug,
          status: course.status,
          created_at: course.created_at,
          category: course.category_name,
          level: course.level,
          total_lessons: mockLessons.length,
        },
        enrollments: {
          total_enrollments: enrollments.length,
          active_enrollments: activeEnrollments,
          completed_enrollments: completedEnrollments,
          expired_cancelled: 0,
          completion_rate: completionRate,
        },
        progress_distribution: {
          total_students: enrollments.length,
          average_progress: 43.75,
          buckets: {
            '0%': 1,      // Dave (40)
            '1-25%': 1,   // Charlie (30, 25%)
            '26-50%': 1,  // Bob (20, 50%)
            '51-75%': 0,
            '76-99%': 0,
            '100%': 1,    // Alice (10, 100%)
          },
        },
        completion_analytics: {
          completed_students: completedEnrollments,
          completion_rate: completionRate,
          average_completion_days: 24.0,
          certificates_issued: mockCertificates.filter(c => c.course_id === Number(courseId)).length,
        },
      };
    },

    getCourseStudentsPerformance: async (courseId, filters = {}) => {
      let enrollments = mockEnrollments.filter(e => e.course_id === Number(courseId));
      if (filters.status) {
        enrollments = enrollments.filter(e => e.enrollment_status === filters.status);
      }
      if (filters.search) {
        const s = filters.search.toLowerCase();
        enrollments = enrollments.filter(e => e.student_name.toLowerCase().includes(s) || e.student_email.toLowerCase().includes(s));
      }

      const totalLessons = mockLessons.length;
      const items = enrollments.map(e => {
        const cLessons = mockLessonProgress.filter(lp => lp.user_id === e.user_id && lp.completed === 1).length;
        const progress = totalLessons > 0 ? Math.round((cLessons / totalLessons) * 100) : 0;
        const attempts = mockAttempts.filter(a => a.user_id === e.user_id);
        const passedAttempts = attempts.filter(a => a.is_passed === 1);
        const lastAudit = mockAuditLogs.filter(al => al.actor_id === e.user_id).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];

        return {
          enrollment_id: e.id,
          user_id: e.user_id,
          student_name: e.student_name,
          student_email: e.student_email,
          enrollment_status: e.enrollment_status,
          enrolled_at: e.enrolled_at,
          completed_at: e.completed_at,
          access_expires_at: e.access_expires_at,
          total_lessons: totalLessons,
          completed_lessons: cLessons,
          progress_percentage: progress,
          last_activity_at: lastAudit?.created_at || null,
          assessment_attempts_count: attempts.length,
          assessments_passed_count: passedAttempts.length,
          is_course_completed: e.enrollment_status === 'completed',
          has_certificate: mockCertificates.some(c => c.user_id === e.user_id && c.course_id === Number(courseId)),
        };
      });

      return {
        items,
        total: items.length,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 20,
      };
    },

    getCourseCurriculumAnalytics: async (courseId) => {
      const enrollments = mockEnrollments.filter(e => e.course_id === Number(courseId));
      const enrolledStudents = enrollments.length;

      const lessonsAnalytics = mockLessons.map((l, idx) => {
        const completed = mockLessonProgress.filter(lp => lp.lesson_id === l.id && lp.completed === 1).length;
        const started = mockLessonProgress.filter(lp => lp.lesson_id === l.id).length;
        const rate = enrolledStudents > 0 ? (completed / enrolledStudents) * 100 : 0.0;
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
          unstarted_students: enrolledStudents - started,
        };
      });

      const modulesAnalytics = mockModules.map(m => {
        const mLessons = lessonsAnalytics.filter(l => l.module_id === m.id);
        const avg = mLessons.length > 0 ? mLessons.reduce((sum, l) => sum + l.completion_rate, 0) / mLessons.length : 0.0;
        return {
          id: m.id,
          title: m.title,
          display_order: m.display_order,
          total_lessons: mLessons.length,
          average_completion_rate: avg,
        };
      });

      return {
        course_id: Number(courseId),
        enrolled_students: enrolledStudents,
        modules: modulesAnalytics,
        lessons: lessonsAnalytics,
        difficult_lessons: [
          { lesson_id: 4, title: 'Event Loop', module_id: 102, completion_rate: 25.0, reason: 'Low completion rate (< 40%)' },
        ],
      };
    },

    getCourseAssessmentsAnalytics: async (courseId) => {
      const enrollments = mockEnrollments.filter(e => e.course_id === Number(courseId));
      return mockAssessments.filter(a => a.course_id === Number(courseId)).map(a => {
        const attempts = mockAttempts.filter(att => att.assessment_id === a.id);
        const unique = new Set(attempts.map(x => x.user_id)).size;
        const passed = attempts.filter(x => x.is_passed === 1).length;
        return {
          id: a.id,
          title: a.title,
          assessment_type: a.assessment_type,
          passing_percentage: a.passing_percentage,
          total_marks: a.total_marks,
          enrolled_students: enrollments.length,
          students_attempted: unique,
          students_not_attempted: enrollments.length - unique,
          total_attempts: attempts.length,
          average_score: attempts.length > 0 ? attempts.reduce((s, x) => s + x.percentage, 0) / attempts.length : 0.0,
          highest_score: attempts.length > 0 ? Math.max(...attempts.map(x => x.percentage)) : 0.0,
          lowest_score: attempts.length > 0 ? Math.min(...attempts.map(x => x.percentage)) : 0.0,
          pass_rate: attempts.length > 0 ? (passed / attempts.length) * 100 : 0.0,
          failure_rate: attempts.length > 0 ? ((attempts.length - passed) / attempts.length) * 100 : 0.0,
          retry_rate: unique > 0 ? Math.round((attempts.length / unique) * 100) / 100 : 1.0,
        };
      });
    },

    getSingleAssessmentDetailedAnalytics: async (courseId, assessmentId) => {
      const ass = mockAssessments.find(a => a.id === Number(assessmentId) && a.course_id === Number(courseId));
      if (!ass) return null;

      const questions = mockAssessmentQuestions.filter(q => q.assessment_id === Number(assessmentId)).map(q => {
        const answers = mockStudentAnswers.filter(sa => sa.question_id === q.id);
        const correct = answers.filter(sa => sa.is_correct === 1).length;
        const pct = answers.length > 0 ? (correct / answers.length) * 100 : 0.0;
        return {
          question_id: q.id,
          question_text: q.question_text,
          question_type: q.question_type,
          marks: q.marks,
          display_order: q.display_order,
          total_answers: answers.length,
          correct_answers: correct,
          incorrect_answers: answers.length - correct,
          success_percentage: pct,
          empirical_difficulty: pct < 40 ? 'hard' : (pct >= 75 ? 'easy' : 'medium'),
        };
      });

      return {
        assessment_id: ass.id,
        course_id: ass.course_id,
        title: ass.title,
        assessment_type: ass.assessment_type,
        passing_percentage: ass.passing_percentage,
        total_marks: ass.total_marks,
        questions,
      };
    },

    getCourseEngagementTrends: async (courseId, days = 14) => {
      return {
        course_id: Number(courseId),
        days_analyzed: days,
        daily_active_students: [
          { date: '2026-02-20', active_students: 1, total_events: 2 },
        ],
        recent_events: [
          { id: 2, actor_id: 20, action: 'learning.lesson_completed', student_name: 'Bob Progressing' },
          { id: 1, actor_id: 20, action: 'learning.lesson_started', student_name: 'Bob Progressing' },
        ],
      };
    },

    getCourseTimeSeriesTrends: async (courseId, options = {}) => {
      return {
        course_id: Number(courseId),
        range: { start_date: options.start_date || '2026-01-01', end_date: options.end_date || '2026-02-21' },
        enrollments_trend: [{ date: '2026-01-01', count: 2 }, { date: '2026-02-10', count: 1 }],
        completions_trend: [{ date: '2026-01-25', count: 1 }],
        assessments_trend: [{ date: '2026-01-20', count: 1 }, { date: '2026-02-15', count: 1 }],
      };
    },
  };

  beforeEach(() => {
    resetMockState();
    _setActiveRepo(mockRepo);
  });

  afterEach(() => {
    _resetRepo();
  });

  // -------------------------------------------------------------------------
  // 1. Zod Validation Schemas
  // -------------------------------------------------------------------------
  describe('1. Zod Validation Schemas (instructor-analytics.validation.js)', () => {

    it('1.1 courseIdParamSchema & assessmentIdParamSchema validate positive integer IDs', () => {
      assert.equal(courseIdParamSchema.parse({ courseId: '10' }).courseId, 10);
      assert.throws(() => courseIdParamSchema.parse({ courseId: '0' }));
      assert.throws(() => courseIdParamSchema.parse({ courseId: '-5' }));

      assert.equal(assessmentIdParamSchema.parse({ assessmentId: '42' }).assessmentId, 42);
    });

    it('1.2 studentAnalyticsQuerySchema validates progress range, sort fields, and pagination limits', () => {
      const valid = studentAnalyticsQuerySchema.parse({
        progress_range: '26-50',
        sort_by: 'progress',
        sort_order: 'desc',
        page: '2',
        limit: '50',
      });
      assert.equal(valid.progress_range, '26-50');
      assert.equal(valid.sort_by, 'progress');
      assert.equal(valid.page, 2);
      assert.equal(valid.limit, 50);

      // Rejects invalid progress range
      assert.throws(() => studentAnalyticsQuerySchema.parse({ progress_range: '10-20' }));
    });

    it('1.3 atRiskQuerySchema validates risk categories and severity levels', () => {
      const parsed = atRiskQuerySchema.parse({ risk_category: 'slow_progress', severity: 'high' });
      assert.equal(parsed.risk_category, 'slow_progress');
      assert.equal(parsed.severity, 'high');

      assert.throws(() => atRiskQuerySchema.parse({ severity: 'extreme' }));
    });

    it('1.4 trendsQuerySchema validates YYYY-MM-DD date strings and intervals', () => {
      const valid = trendsQuerySchema.parse({
        start_date: '2026-01-01',
        end_date: '2026-02-15',
        interval: 'weekly',
      });
      assert.equal(valid.interval, 'weekly');

      assert.throws(() => trendsQuerySchema.parse({ start_date: '01/01/2026' }));
    });
  });

  // -------------------------------------------------------------------------
  // 2. Instructor Dashboard Overview
  // -------------------------------------------------------------------------
  describe('2. Instructor Dashboard Overview (getInstructorDashboardOverview)', () => {

    it('2.1 returns aggregated metrics across courses owned by instructor 50', async () => {
      const dashboard = await getInstructorDashboardOverview(50, 'instructor');

      assert.equal(dashboard.instructor_courses_count, 2); // Courses 1 and 2
      assert.equal(dashboard.courses.total_courses, 2);
      assert.equal(dashboard.courses.published_courses, 2);
      assert.equal(dashboard.courses.total_lessons, 4);

      // Unique student count dedupes Alice who is in both Course 1 and Course 2:
      // Course 1 has Alice, Bob, Charlie, Dave (4)
      // Course 2 has Alice (1)
      // Total enrollments = 5, Unique students = 4!
      assert.equal(dashboard.students.total_enrollments, 5);
      assert.equal(dashboard.students.unique_students, 4);

      assert.equal(dashboard.certificates.certificates_issued, 1);
      assert.equal(dashboard.certificates.certificate_eligible_students, 1);
    });

    it('2.2 returns zeroed metrics safely when instructor has 0 assigned courses', async () => {
      const dashboard = await getInstructorDashboardOverview(999, 'instructor');

      assert.equal(dashboard.instructor_courses_count, 0);
      assert.equal(dashboard.courses.total_courses, 0);
      assert.equal(dashboard.students.total_enrollments, 0);
      assert.equal(dashboard.students.unique_students, 0);
      assert.equal(dashboard.learning.average_course_progress, 0.0);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Course-Wise Detailed Analytics & Progress Distribution
  // -------------------------------------------------------------------------
  describe('3. Course-Wise Detailed Analytics (getCourseDetailedAnalytics)', () => {

    it('3.1 provides mutually exclusive progress distribution buckets accounting for 100% of students', async () => {
      const data = await getCourseDetailedAnalytics(50, 'instructor', 1);

      assert.equal(data.course.id, 1);
      assert.equal(data.enrollments.total_enrollments, 4);
      assert.equal(data.enrollments.completed_enrollments, 1);
      assert.equal(data.enrollments.completion_rate, 25.0);

      const buckets = data.progress_distribution.buckets;
      assert.equal(buckets['0%'], 1);     // Dave
      assert.equal(buckets['1-25%'], 1);  // Charlie (25%)
      assert.equal(buckets['26-50%'], 1); // Bob (50%)
      assert.equal(buckets['51-75%'], 0);
      assert.equal(buckets['76-99%'], 0);
      assert.equal(buckets['100%'], 1);   // Alice (100%)

      const bucketSum = Object.values(buckets).reduce((sum, count) => sum + count, 0);
      assert.equal(bucketSum, 4, 'Progress buckets must sum to total students enrolled');
    });

    it('3.2 calculates average completion duration in days for completed students', async () => {
      const data = await getCourseDetailedAnalytics(50, 'instructor', 1);
      assert.equal(data.completion_analytics.average_completion_days, 24.0);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Student Performance Analytics
  // -------------------------------------------------------------------------
  describe('4. Student Performance Analytics (getCourseStudentsAnalytics)', () => {

    it('4.1 lists paginated student performance metrics for instructor course', async () => {
      const result = await getCourseStudentsAnalytics(50, 'instructor', 1, { page: 1, limit: 10 });
      assert.equal(result.total, 4);

      const alice = result.items.find(s => s.user_id === 10);
      assert.equal(alice.student_name, 'Alice Student');
      assert.equal(alice.progress_percentage, 100);
      assert.equal(alice.is_course_completed, true);
      assert.equal(alice.has_certificate, true);
    });

    it('4.2 filters student list by progress_range bucket', async () => {
      const result = await getCourseStudentsAnalytics(50, 'instructor', 1, { progress_range: '26-50' });
      assert.equal(result.items.length, 1);
      assert.equal(result.items[0].student_name, 'Bob Progressing');
      assert.equal(result.items[0].progress_percentage, 50);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Deterministic At-Risk Student Detection Engine
  // -------------------------------------------------------------------------
  describe('5. Deterministic At-Risk Student Detection Engine', () => {

    it('5.1 identifies inactive student (no activity > 14 days) with explainable reasons', () => {
      const charlie = {
        user_id: 30,
        enrolled_at: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000).toISOString(),
        enrollment_status: 'active',
        progress_percentage: 25,
        last_activity_at: new Date(Date.now() - 18 * 24 * 60 * 60 * 1000).toISOString(),
        assessment_attempts_count: 0,
        assessments_passed_count: 0,
      };

      const risk = evaluateStudentRiskSignals(charlie);
      assert.equal(risk.category, 'inactive');
      assert.equal(risk.severity, 'medium');
      assert.ok(risk.reasons.some(r => r.includes('Inactive for 18 days')));
    });

    it('5.2 identifies multiple risk signals student (deadline risk + assessment struggling + 0% progress)', () => {
      const dave = {
        user_id: 40,
        enrolled_at: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(),
        enrollment_status: 'active',
        progress_percentage: 0,
        access_expires_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
        assessment_attempts_count: 2,
        assessments_passed_count: 0,
      };

      const risk = evaluateStudentRiskSignals(dave);
      assert.equal(risk.category, 'multiple_risk_signals');
      assert.equal(risk.severity, 'high');
      assert.ok(risk.reasons.length >= 2);
      assert.ok(risk.reasons.some(r => r.includes('expires in 5 days')));
      assert.ok(risk.reasons.some(r => r.includes('2 attempts with 0 passed')));
    });

    it('5.3 completed students or students progressing normally receive category: none', () => {
      const alice = {
        user_id: 10,
        enrollment_status: 'completed',
        progress_percentage: 100,
      };
      const bob = {
        user_id: 20,
        enrolled_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
        enrollment_status: 'active',
        progress_percentage: 50,
        last_activity_at: new Date().toISOString(),
        assessment_attempts_count: 1,
        assessments_passed_count: 1,
      };

      assert.equal(evaluateStudentRiskSignals(alice).category, 'none');
      assert.equal(evaluateStudentRiskSignals(bob).category, 'none');
    });

    it('5.4 getCourseAtRiskStudents returns list of at-risk students for course', async () => {
      const report = await getCourseAtRiskStudents(50, 'instructor', 1);
      assert.equal(report.course_id, 1);
      assert.ok(report.total_at_risk >= 2); // Charlie and Dave
      assert.ok(report.students.some(s => s.user_id === 40 && s.risk_severity === 'high'));
    });
  });

  // -------------------------------------------------------------------------
  // 6. Curriculum & Lesson Analytics
  // -------------------------------------------------------------------------
  describe('6. Curriculum & Lesson Analytics (getCourseCurriculumAnalytics)', () => {

    it('6.1 aggregates completion rate per module and per lesson accurately', async () => {
      const data = await getCourseCurriculumAnalytics(50, 'instructor', 1);

      assert.equal(data.enrolled_students, 4);
      assert.equal(data.modules.length, 2);
      assert.equal(data.lessons.length, 4);

      // Lesson 1 (JS Syntax) was completed by Alice, Bob, Charlie (3/4 = 75%)
      const l1 = data.lessons.find(l => l.id === 1);
      assert.equal(l1.completed_students, 3);
      assert.equal(l1.completion_rate, 75.0);
    });

    it('6.2 identifies difficult lesson with sharp drop-off or low completion rate', async () => {
      const data = await getCourseCurriculumAnalytics(50, 'instructor', 1);
      assert.ok(data.difficult_lessons.length > 0);
      assert.equal(data.difficult_lessons[0].lesson_id, 4);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Assessment Performance & Question Analytics
  // -------------------------------------------------------------------------
  describe('7. Assessment Performance & Question Analytics', () => {

    it('7.1 returns assessment summary metrics including pass rate, fail rate and retry rate', async () => {
      const assessments = await getCourseAssessmentsAnalytics(50, 'instructor', 1);
      assert.equal(assessments.length, 2);

      const quiz = assessments.find(a => a.id === 501);
      assert.equal(quiz.total_attempts, 4);
      assert.equal(quiz.students_attempted, 3); // Alice, Bob, Dave
      assert.equal(quiz.pass_rate, 50.0);
      assert.equal(quiz.failure_rate, 50.0);
      assert.equal(quiz.retry_rate, 1.33); // 4 / 3
    });

    it('7.2 question-level performance computes correct percentage and empirical difficulty', async () => {
      const detailed = await getSingleAssessmentDetailedAnalytics(50, 'instructor', 1, 501);
      assert.equal(detailed.assessment_id, 501);
      assert.equal(detailed.questions.length, 2);

      const q1 = detailed.questions.find(q => q.question_id === 1);
      assert.equal(q1.total_answers, 3);
      assert.equal(q1.correct_answers, 2);
      assert.equal(q1.empirical_difficulty, 'medium'); // 66.67%
    });
  });

  // -------------------------------------------------------------------------
  // 8. Engagement Trends & Time-Series Analytics
  // -------------------------------------------------------------------------
  describe('8. Engagement Trends & Time-Series Analytics', () => {

    it('8.1 retrieves daily active students and recent learning events', async () => {
      const engagement = await getCourseEngagementAnalytics(50, 'instructor', 1, 14);
      assert.equal(engagement.course_id, 1);
      assert.ok(Array.isArray(engagement.daily_active_students));
      assert.ok(engagement.recent_events.length > 0);
    });

    it('8.2 retrieves time-series trends for enrollments, completions, and assessments', async () => {
      const trends = await getCourseTrendsAnalytics(50, 'instructor', 1);
      assert.equal(trends.course_id, 1);
      assert.ok(Array.isArray(trends.enrollments_trend));
      assert.ok(Array.isArray(trends.completions_trend));
      assert.ok(Array.isArray(trends.assessments_trend));
    });
  });

  // -------------------------------------------------------------------------
  // 9. Authorization, Role Hierarchy & Security
  // -------------------------------------------------------------------------
  describe('9. Authorization, Instructor Ownership & Privacy', () => {

    it('9.1 instructor 50 can access their own courses (Course 1 & 2)', async () => {
      const access1 = await assertInstructorCourseAccess(50, 'instructor', 1);
      assert.equal(access1.id, 1);
    });

    it('9.2 instructor 50 CANNOT access Course 3 owned by instructor 60 (403 Forbidden)', async () => {
      await assert.rejects(
        async () => {
          await assertInstructorCourseAccess(50, 'instructor', 3);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /not authorized to access analytics/);
          return true;
        }
      );
    });

    it('9.3 admin role has global permission across all courses (Course 1, 2, 3)', async () => {
      const adminAccess = await assertInstructorCourseAccess(99, 'admin', 3);
      assert.equal(adminAccess.id, 3);
    });
  });

  // -------------------------------------------------------------------------
  // 10. Controller Handlers & Error Handling Integration
  // -------------------------------------------------------------------------
  describe('10. Controller Handlers & Error Handling Integration', () => {

    function createMockRes() {
      const res = {};
      res.statusCode = 200;
      res.jsonData = null;
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (data) => {
        res.jsonData = data;
        return res;
      };
      return res;
    }

    it('10.1 getDashboardOverview controller: returns 200 with dashboard summary metrics', async () => {
      const req = { user: { id: 50, role: 'instructor' } };
      const res = createMockRes();

      await controller.getDashboardOverview(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.success, true);
      assert.ok(res.jsonData.data.students);
    });

    it('10.2 getCourseDetailedAnalytics controller: returns 200 with course analytics', async () => {
      const req = {
        user: { id: 50, role: 'instructor' },
        params: { courseId: '1' },
      };
      const res = createMockRes();

      await controller.getCourseDetailedAnalytics(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.data.course.id, 1);
    });

    it('10.3 getCourseStudentsAnalytics controller: returns 200 with paginated students', async () => {
      const req = {
        user: { id: 50, role: 'instructor' },
        params: { courseId: '1' },
        query: { page: '1', limit: '10' },
      };
      const res = createMockRes();

      await controller.getCourseStudentsAnalytics(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.ok(Array.isArray(res.jsonData.data));
      assert.ok(res.jsonData.pagination);
    });

    it('10.4 getCourseAtRiskStudents controller: returns 200 with at-risk report', async () => {
      const req = {
        user: { id: 50, role: 'instructor' },
        params: { courseId: '1' },
        query: {},
      };
      const res = createMockRes();

      await controller.getCourseAtRiskStudents(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.ok(res.jsonData.data.students);
    });

    it('10.5 error handling: unauthorized course access returns 403 error response', async () => {
      const req = {
        user: { id: 50, role: 'instructor' },
        params: { courseId: '3' }, // Not owned by instructor 50
      };
      const res = createMockRes();

      await controller.getCourseDetailedAnalytics(req, res, () => {});
      assert.equal(res.statusCode, 403);
      assert.equal(res.jsonData.success, false);
      assert.match(res.jsonData.message, /not authorized/);
    });
  });

});
