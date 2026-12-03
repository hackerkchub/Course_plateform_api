import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setMockPool, closePool } from '../src/config/db.js';
import {
  courseIdParamSchema,
  paginationQuerySchema,
  activityQuerySchema,
  performanceQuerySchema,
} from '../src/modules/student-analytics/student-analytics.validation.js';
import {
  assertStudentCourseAccess,
  calculatePerformanceTrend,
  calculateActivityStreaks,
  evaluateStudentMilestones,
  generateRecommendations,
  generateLearningInsights,
  getStudentDashboardAnalytics,
  getStudentCoursesAnalytics,
  getStudentCourseDetailedAnalytics,
  getStudentPerformanceAnalytics,
  getStudentInsightsAnalytics,
  getStudentActivityAnalytics,
  getStudentMilestonesAnalytics,
  getStudentRecommendations,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/student-analytics/student-analytics.service.js';
import * as controller from '../src/modules/student-analytics/student-analytics.controller.js';

describe('Phase 10: Student Performance Analytics & Learning Insights Test Suite', () => {

  // Mock Fixtures
  let mockEnrollments = [];
  let mockCourses = [];
  let mockModules = [];
  let mockLessons = [];
  let mockLessonProgress = [];
  let mockAssessments = [];
  let mockAttempts = [];
  let mockStudentAnswers = [];
  let mockAuditLogs = [];
  let mockCertificates = [];

  function resetMockState() {
    mockEnrollments = [];
    mockCourses = [];
    mockModules = [];
    mockLessons = [];
    mockLessonProgress = [];
    mockAssessments = [];
    mockAttempts = [];
    mockStudentAnswers = [];
    mockAuditLogs = [];
    mockCertificates = [];

    // Course 1: Web Development (4 lessons across 2 modules)
    // Course 2: Python Data Science (2 lessons across 1 module)
    mockCourses = [
      {
        id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        slug: 'full-stack-js-mastery',
        thumbnail_url: 'https://cdn.guidexa.com/courses/js.jpg',
        level: 'intermediate',
        status: 'published',
      },
      {
        id: 2,
        course_name: 'Python for Data Science',
        slug: 'python-data-science',
        thumbnail_url: 'https://cdn.guidexa.com/courses/python.jpg',
        level: 'beginner',
        status: 'published',
      },
    ];

    mockModules = [
      { id: 101, course_id: 1, title: 'Module 1: JavaScript Fundamentals', description: 'Core syntax and variables', display_order: 1 },
      { id: 102, course_id: 1, title: 'Module 2: Asynchronous Programming', description: 'Promises and Async/Await', display_order: 2 },
      { id: 201, course_id: 2, title: 'Module 1: Python Basics', description: 'Syntax and Data Structures', display_order: 1 },
    ];

    mockLessons = [
      { id: 11, module_id: 101, title: 'Variables & Scope', lesson_type: 'video', duration_seconds: 600, display_order: 1, is_published: 1 },
      { id: 12, module_id: 101, title: 'Functions & Closures', lesson_type: 'video', duration_seconds: 900, display_order: 2, is_published: 1 },
      { id: 13, module_id: 102, title: 'Event Loop & Promises', lesson_type: 'video', duration_seconds: 1200, display_order: 1, is_published: 1 },
      { id: 14, module_id: 102, title: 'Async / Await Patterns', lesson_type: 'video', duration_seconds: 1500, display_order: 2, is_published: 1 },
      { id: 21, module_id: 201, title: 'Python Syntax', lesson_type: 'video', duration_seconds: 800, display_order: 1, is_published: 1 },
      { id: 22, module_id: 201, title: 'Pandas Introduction', lesson_type: 'video', duration_seconds: 1100, display_order: 2, is_published: 1 },
    ];

    // Student 100: Active learner with progress, attempts, activities
    // Student 200: Empty-state student (newly registered, 0 enrollments)
    // Student 300: Cancelled/expired enrollment student
    mockEnrollments = [
      {
        enrollment_id: 1001,
        user_id: 100,
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-02-01T10:00:00Z',
        completed_at: null,
        access_expires_at: '2026-12-31T23:59:59Z',
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        thumbnail_url: 'https://cdn.guidexa.com/courses/js.jpg',
        level: 'intermediate',
        total_lessons: 4,
        completed_lessons: 3,
        remaining_lessons: 1,
        progress_percentage: 75,
        is_completed: false,
        last_progress_at: '2026-02-20T14:30:00Z',
        last_lesson_title: 'Event Loop & Promises',
        certificate_number: null,
        has_certificate: false,
      },
      {
        enrollment_id: 1002,
        user_id: 100,
        course_id: 2,
        enrollment_status: 'completed',
        enrolled_at: '2026-01-10T10:00:00Z',
        completed_at: '2026-01-25T16:00:00Z',
        access_expires_at: null,
        course_name: 'Python for Data Science',
        course_slug: 'python-data-science',
        thumbnail_url: 'https://cdn.guidexa.com/courses/python.jpg',
        level: 'beginner',
        total_lessons: 2,
        completed_lessons: 2,
        remaining_lessons: 0,
        progress_percentage: 100,
        is_completed: true,
        last_progress_at: '2026-01-25T16:00:00Z',
        last_lesson_title: 'Pandas Introduction',
        certificate_number: 'GDX-2026-PYDS-001',
        has_certificate: true,
      },
      {
        enrollment_id: 1003,
        user_id: 300,
        course_id: 1,
        enrollment_status: 'cancelled',
        enrolled_at: '2026-01-01T00:00:00Z',
        completed_at: null,
        access_expires_at: null,
      },
    ];

    // Lesson Progress for Student 100:
    // Course 1: completed lessons 11, 12, 13; lesson 14 not completed
    // Course 2: completed lessons 21, 22
    mockLessonProgress = [
      { user_id: 100, lesson_id: 11, completed: 1, last_position_seconds: 600, updated_at: '2026-02-05T12:00:00Z' },
      { user_id: 100, lesson_id: 12, completed: 1, last_position_seconds: 900, updated_at: '2026-02-10T15:00:00Z' },
      { user_id: 100, lesson_id: 13, completed: 1, last_position_seconds: 1200, updated_at: '2026-02-20T14:30:00Z' },
      { user_id: 100, lesson_id: 14, completed: 0, last_position_seconds: 300, updated_at: '2026-02-21T09:00:00Z' }, // in-progress
      { user_id: 100, lesson_id: 21, completed: 1, last_position_seconds: 800, updated_at: '2026-01-15T10:00:00Z' },
      { user_id: 100, lesson_id: 22, completed: 1, last_position_seconds: 1100, updated_at: '2026-01-25T16:00:00Z' },
    ];

    // Assessments
    mockAssessments = [
      {
        id: 501,
        course_id: 1,
        title: 'JS Basics Quiz',
        assessment_type: 'quiz',
        passing_percentage: 60.0,
        total_marks: 10.0,
        max_attempts: 3,
        status: 'published',
      },
      {
        id: 502,
        course_id: 1,
        title: 'Async JS Examination',
        assessment_type: 'module_test',
        passing_percentage: 70.0,
        total_marks: 20.0,
        max_attempts: 2,
        status: 'published',
      },
      {
        id: 503,
        course_id: 2,
        title: 'Python Final Test',
        assessment_type: 'final_assessment',
        passing_percentage: 60.0,
        total_marks: 15.0,
        max_attempts: null,
        status: 'published',
      },
    ];

    // Evaluated Attempts for Student 100:
    // Attempt 1: JS Basics Quiz -> 50% (Failed)
    // Attempt 2: JS Basics Quiz -> 80% (Passed, Improved)
    // Attempt 3: Python Final Test -> 85% (Passed)
    mockAttempts = [
      {
        attempt_id: 9001,
        assessment_id: 501,
        user_id: 100,
        attempt_number: 1,
        score_obtained: 5.0,
        total_marks: 10.0,
        percentage: 50.0,
        is_passed: 0,
        submitted_at: '2026-02-12T10:00:00Z',
        assessment_title: 'JS Basics Quiz',
        assessment_type: 'quiz',
        course_id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        score_diff_from_previous: null,
      },
      {
        attempt_id: 9002,
        assessment_id: 501,
        user_id: 100,
        attempt_number: 2,
        score_obtained: 8.0,
        total_marks: 10.0,
        percentage: 80.0,
        is_passed: 1,
        submitted_at: '2026-02-15T11:00:00Z',
        assessment_title: 'JS Basics Quiz',
        assessment_type: 'quiz',
        course_id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        score_diff_from_previous: 30.0,
      },
      {
        attempt_id: 9003,
        assessment_id: 503,
        user_id: 100,
        attempt_number: 1,
        score_obtained: 12.75,
        total_marks: 15.0,
        percentage: 85.0,
        is_passed: 1,
        submitted_at: '2026-02-18T15:00:00Z',
        assessment_title: 'Python Final Test',
        assessment_type: 'final_assessment',
        course_id: 2,
        course_name: 'Python for Data Science',
        score_diff_from_previous: null,
      },
    ];

    // Student Answers for Topic Accuracy Analysis:
    // Module 101: 3 answered, 3 correct (100% accuracy)
    // Module 102: 4 answered, 1 correct (25% accuracy - Weak Topic!)
    mockStudentAnswers = [
      { module_id: 101, topic_name: 'Module 1: JavaScript Fundamentals', course_id: 1, course_name: 'Full Stack JavaScript Mastery', total_questions_answered: 3, correct_answers: 3, incorrect_answers: 0, accuracy_percentage: 100.0 },
      { module_id: 102, topic_name: 'Module 2: Asynchronous Programming', course_id: 1, course_name: 'Full Stack JavaScript Mastery', total_questions_answered: 4, correct_answers: 1, incorrect_answers: 3, accuracy_percentage: 25.0 },
    ];

    // Certificates
    mockCertificates = [
      {
        certificate_id: 701,
        course_id: 2,
        enrollment_id: 1002,
        certificate_number: 'GDX-2026-PYDS-001',
        issue_date: '2026-01-25T16:30:00Z',
        status: 'active',
        course_name: 'Python for Data Science',
        course_slug: 'python-data-science',
      },
    ];

    // Audit logs for learning activities
    mockAuditLogs = [
      { id: 1, action: 'learning.lesson_started', course_id: 1, course_name: 'Full Stack JavaScript Mastery', lesson_id: 14, lesson_title: 'Async / Await Patterns', timestamp: '2026-02-21T09:00:00Z' },
      { id: 2, action: 'learning.lesson_completed', course_id: 1, course_name: 'Full Stack JavaScript Mastery', lesson_id: 13, lesson_title: 'Event Loop & Promises', timestamp: '2026-02-20T14:30:00Z' },
      { id: 3, action: 'learning.lesson_completed', course_id: 1, course_name: 'Full Stack JavaScript Mastery', lesson_id: 12, lesson_title: 'Functions & Closures', timestamp: '2026-02-19T10:00:00Z' },
    ];
  }

  // Mock Repository Object
  const mockRepo = {
    getStudentEnrollmentsWithProgress: async (userId) => {
      return mockEnrollments.filter((e) => e.user_id === Number(userId));
    },

    getStudentEnrollment: async (userId, courseId) => {
      const enr = mockEnrollments.find(
        (e) => e.user_id === Number(userId) && e.course_id === Number(courseId)
      );
      if (!enr) return null;
      return {
        enrollment_id: enr.enrollment_id,
        user_id: enr.user_id,
        course_id: enr.course_id,
        enrollment_status: enr.enrollment_status,
        enrolled_at: enr.enrolled_at,
        completed_at: enr.completed_at,
        access_expires_at: enr.access_expires_at,
        course_name: enr.course_name,
        course_slug: enr.course_slug,
        thumbnail_url: enr.thumbnail_url,
        level: enr.level,
        total_lessons: enr.total_lessons,
        completed_lessons: enr.completed_lessons,
      };
    },

    getCourseCurriculumWithUserProgress: async (userId, courseId) => {
      const cLessons = mockLessons.filter((l) => {
        const mod = mockModules.find((m) => m.id === l.module_id);
        return mod && mod.course_id === Number(courseId);
      });

      const modules = mockModules
        .filter((m) => m.course_id === Number(courseId))
        .map((m) => {
          const modLessons = cLessons.filter((l) => l.module_id === m.id);
          const completedCount = modLessons.filter((l) => {
            const p = mockLessonProgress.find((lp) => lp.user_id === Number(userId) && lp.lesson_id === l.id);
            return p && p.completed === 1;
          }).length;
          return {
            id: m.id,
            title: m.title,
            description: m.description,
            display_order: m.display_order,
            total_lessons: modLessons.length,
            completed_lessons: completedCount,
            progress_percentage: modLessons.length > 0 ? Math.round((completedCount / modLessons.length) * 100) : 0,
            is_completed: modLessons.length > 0 && completedCount >= modLessons.length,
          };
        });

      const lessons = cLessons.map((l) => {
        const p = mockLessonProgress.find((lp) => lp.user_id === Number(userId) && lp.lesson_id === l.id);
        const isDone = p && p.completed === 1;
        const pos = p ? p.last_position_seconds : 0;
        return {
          id: l.id,
          module_id: l.module_id,
          title: l.title,
          lesson_type: l.lesson_type,
          duration_seconds: l.duration_seconds,
          display_order: l.display_order,
          completed: isDone,
          last_position_seconds: pos,
          last_accessed_at: p ? p.updated_at : null,
          status: isDone ? 'completed' : (pos > 0 ? 'in_progress' : 'not_started'),
        };
      });

      const totalCompleted = lessons.filter((l) => l.completed).length;

      return {
        total_lessons: lessons.length,
        completed_lessons: totalCompleted,
        modules,
        lessons,
      };
    },

    getStudentAssessmentPerformanceSummary: async (userId, options = {}) => {
      let attempts = mockAttempts.filter((a) => a.user_id === Number(userId));
      if (options.courseId) {
        attempts = attempts.filter((a) => a.course_id === Number(options.courseId));
      }
      if (attempts.length === 0) {
        return {
          total_assessments_attempted: 0,
          total_attempts: 0,
          assessments_passed: 0,
          assessments_failed: 0,
          passed_attempts: 0,
          failed_attempts: 0,
          pass_rate: 0.0,
          average_score: 0.0,
          highest_score: 0.0,
          lowest_score: 0.0,
          latest_score: null,
        };
      }

      const totalAttempts = attempts.length;
      const passedAttempts = attempts.filter((a) => a.is_passed === 1).length;
      const uniqueAssessments = new Set(attempts.map((a) => a.assessment_id)).size;
      const passedAssessments = new Set(attempts.filter((a) => a.is_passed === 1).map((a) => a.assessment_id)).size;
      const avgScore = attempts.reduce((sum, a) => sum + a.percentage, 0) / totalAttempts;
      const highestScore = Math.max(...attempts.map((a) => a.percentage));
      const lowestScore = Math.min(...attempts.map((a) => a.percentage));
      const latest = [...attempts].sort((a, b) => new Date(b.submitted_at) - new Date(a.submitted_at))[0];

      return {
        total_assessments_attempted: uniqueAssessments,
        total_attempts: totalAttempts,
        assessments_passed: passedAssessments,
        assessments_failed: uniqueAssessments - passedAssessments,
        passed_attempts: passedAttempts,
        failed_attempts: totalAttempts - passedAttempts,
        pass_rate: Math.round((passedAttempts / totalAttempts) * 10000) / 100,
        average_score: Math.round(avgScore * 100) / 100,
        highest_score: highestScore,
        lowest_score: lowestScore,
        latest_score: latest ? latest.percentage : null,
      };
    },

    getStudentAttemptHistory: async (userId, options = {}) => {
      let attempts = mockAttempts.filter((a) => a.user_id === Number(userId));
      if (options.courseId) {
        attempts = attempts.filter((a) => a.course_id === Number(options.courseId));
      }
      return attempts.sort((a, b) => new Date(a.submitted_at) - new Date(b.submitted_at));
    },

    getStudentCourseWiseAssessments: async (userId) => {
      const enrollments = mockEnrollments.filter((e) => e.user_id === Number(userId));
      return enrollments.map((e) => {
        const attempts = mockAttempts.filter((a) => a.user_id === Number(userId) && a.course_id === e.course_id);
        const totalAssessments = mockAssessments.filter((a) => a.course_id === e.course_id).length;
        const attempted = new Set(attempts.map((a) => a.assessment_id)).size;
        const passed = new Set(attempts.filter((a) => a.is_passed === 1).map((a) => a.assessment_id)).size;
        const avg = attempts.length > 0 ? attempts.reduce((sum, a) => sum + a.percentage, 0) / attempts.length : 0.0;
        return {
          course_id: e.course_id,
          course_name: e.course_name,
          total_assessments: totalAssessments,
          attempted_assessments: attempted,
          passed_assessments: passed,
          average_score: Math.round(avg * 100) / 100,
        };
      });
    },

    getCourseAssessmentsSummaryForStudent: async (userId, courseId) => {
      return mockAssessments
        .filter((a) => a.course_id === Number(courseId))
        .map((a) => {
          const attempts = mockAttempts.filter((att) => att.user_id === Number(userId) && att.assessment_id === a.id);
          const isPassed = attempts.some((att) => att.is_passed === 1);
          const highest = attempts.length > 0 ? Math.max(...attempts.map((att) => att.percentage)) : 0.0;
          return {
            id: a.id,
            title: a.title,
            assessment_type: a.assessment_type,
            passing_percentage: a.passing_percentage,
            total_marks: a.total_marks,
            max_attempts: a.max_attempts,
            attempts_count: attempts.length,
            highest_score: highest,
            is_passed: isPassed,
            can_retry: !a.max_attempts || attempts.length < a.max_attempts,
          };
        });
    },

    getStudentTopicAccuracyAnalysis: async (userId, courseId = null) => {
      if (Number(userId) === 200) return []; // Empty state student
      let topics = mockStudentAnswers;
      if (courseId) {
        topics = topics.filter((t) => t.course_id === Number(courseId));
      }
      return topics;
    },

    getStudentActivityLog: async (userId, options = {}) => {
      if (Number(userId) === 200) return { items: [], total: 0 };
      let logs = mockAuditLogs;
      if (options.courseId) {
        logs = logs.filter((l) => l.course_id === Number(options.courseId));
      }
      return {
        items: logs,
        total: logs.length,
      };
    },

    getStudentLearningActivityDates: async (userId) => {
      if (Number(userId) === 200) return [];
      const today = new Date();
      const d1 = today.toISOString().slice(0, 10);
      const yest = new Date(today);
      yest.setDate(yest.getDate() - 1);
      const d2 = yest.toISOString().slice(0, 10);
      const dayBefore = new Date(today);
      dayBefore.setDate(dayBefore.getDate() - 2);
      const d3 = dayBefore.toISOString().slice(0, 10);
      return [d1, d2, d3];
    },

    getStudentEarnedCertificates: async (userId) => {
      if (Number(userId) === 200) return [];
      return mockCertificates;
    },
  };

  const noopMockPool = {
    query: async () => [[]],
    getConnection: async () => ({
      query: async () => [[]],
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }),
  };

  beforeEach(() => {
    resetMockState();
    setMockPool(noopMockPool);
    _setActiveRepo(mockRepo);
  });

  afterEach(() => {
    _resetRepo();
  });

  after(async () => {
    setMockPool(null);
    await closePool();
  });

  // -------------------------------------------------------------------------
  // 1. Zod Validation Schemas
  // -------------------------------------------------------------------------
  describe('1. Zod Validation Schemas (student-analytics.validation.js)', () => {

    it('1.1 courseIdParamSchema validates positive integer IDs and rejects zero/negative/non-numeric values', () => {
      assert.equal(courseIdParamSchema.parse({ courseId: '15' }).courseId, 15);
      assert.throws(() => courseIdParamSchema.parse({ courseId: '0' }));
      assert.throws(() => courseIdParamSchema.parse({ courseId: '-4' }));
      assert.throws(() => courseIdParamSchema.parse({ courseId: 'abc' }));
    });

    it('1.2 paginationQuerySchema validates page, limit and bounds (1-50) with safe defaults', () => {
      const defaultParsed = paginationQuerySchema.parse({});
      assert.equal(defaultParsed.page, 1);
      assert.equal(defaultParsed.limit, 10);

      const customParsed = paginationQuerySchema.parse({ page: '3', limit: '25' });
      assert.equal(customParsed.page, 3);
      assert.equal(customParsed.limit, 25);

      assert.throws(() => paginationQuerySchema.parse({ limit: '100' }));
      assert.throws(() => paginationQuerySchema.parse({ page: '0' }));
    });

    it('1.3 activityQuerySchema validates optional courseId and pagination params', () => {
      const parsed = activityQuerySchema.parse({ page: '2', limit: '20', courseId: '5' });
      assert.equal(parsed.page, 2);
      assert.equal(parsed.limit, 20);
      assert.equal(parsed.courseId, 5);

      const noCourse = activityQuerySchema.parse({});
      assert.equal(noCourse.courseId, undefined);
    });

    it('1.4 performanceQuerySchema validates optional courseId parameter', () => {
      assert.equal(performanceQuerySchema.parse({ courseId: '42' }).courseId, 42);
      assert.equal(performanceQuerySchema.parse({}).courseId, undefined);
      assert.throws(() => performanceQuerySchema.parse({ courseId: '-1' }));
    });
  });

  // -------------------------------------------------------------------------
  // 2. Student Dashboard Overview
  // -------------------------------------------------------------------------
  describe('2. Student Dashboard Overview (getStudentDashboardAnalytics)', () => {

    it('2.1 returns comprehensive aggregated metrics across courses, learning, assessments and consistency', async () => {
      const dashboard = await getStudentDashboardAnalytics(100);

      assert.ok(dashboard.overview);
      assert.equal(dashboard.overview.courses.total_enrolled, 2);
      assert.equal(dashboard.overview.courses.active_courses, 1);
      assert.equal(dashboard.overview.courses.completed_courses, 1);
      assert.equal(dashboard.overview.courses.overall_progress_percentage, 83); // (5 completed / 6 total) * 100 = 83%

      // Assessments
      assert.equal(dashboard.overview.assessments.total_attempted, 2); // 501 and 503
      assert.equal(dashboard.overview.assessments.total_passed, 2);
      assert.equal(dashboard.overview.assessments.pass_rate, 66.67); // 2 passed / 3 attempts = 66.67%

      // Certificates & Consistency
      assert.equal(dashboard.overview.certificates.certificates_earned, 1);
      assert.equal(dashboard.overview.consistency.current_streak_days, 3);
      assert.equal(dashboard.overview.consistency.active_learning_days, 3);

      // Insights & Milestones
      assert.ok(Array.isArray(dashboard.top_recommendations));
      assert.ok(Array.isArray(dashboard.recent_activity));
      assert.ok(dashboard.milestones_summary.achieved_count > 0);
    });

    it('2.2 returns zeroed, safe empty-state metrics for student with zero enrollments and zero activity', async () => {
      const dashboard = await getStudentDashboardAnalytics(200);

      assert.equal(dashboard.overview.courses.total_enrolled, 0);
      assert.equal(dashboard.overview.courses.active_courses, 0);
      assert.equal(dashboard.overview.courses.completed_courses, 0);
      assert.equal(dashboard.overview.courses.overall_progress_percentage, 0);
      assert.equal(dashboard.overview.assessments.total_attempted, 0);
      assert.equal(dashboard.overview.assessments.average_score, 0.0);
      assert.equal(dashboard.overview.consistency.current_streak_days, 0);
      assert.equal(dashboard.recent_activity.length, 0);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Course-Wise Learning Analytics
  // -------------------------------------------------------------------------
  describe('3. Course-Wise Learning Analytics (getStudentCoursesAnalytics)', () => {

    it('3.1 retrieves enrolled courses with progress breakdown and assessment summaries', async () => {
      const courses = await getStudentCoursesAnalytics(100);
      assert.equal(courses.length, 2);

      const jsCourse = courses.find((c) => c.course_id === 1);
      assert.equal(jsCourse.course_name, 'Full Stack JavaScript Mastery');
      assert.equal(jsCourse.progress_percentage, 75);
      assert.equal(jsCourse.total_lessons, 4);
      assert.equal(jsCourse.completed_lessons, 3);
      assert.equal(jsCourse.remaining_lessons, 1);
      assert.equal(jsCourse.is_completed, false);
      assert.equal(jsCourse.last_lesson_title, 'Event Loop & Promises');

      const pyCourse = courses.find((c) => c.course_id === 2);
      assert.equal(pyCourse.course_name, 'Python for Data Science');
      assert.equal(pyCourse.progress_percentage, 100);
      assert.equal(pyCourse.is_completed, true);
      assert.equal(pyCourse.certificate.certificate_issued, true);
      assert.equal(pyCourse.certificate.certificate_number, 'GDX-2026-PYDS-001');
    });
  });

  // -------------------------------------------------------------------------
  // 4. Single Course Detailed Personal Analytics
  // -------------------------------------------------------------------------
  describe('4. Single Course Detailed Analytics (getStudentCourseDetailedAnalytics)', () => {

    it('4.1 returns module-wise, lesson-wise progress and recommended next action', async () => {
      const detailed = await getStudentCourseDetailedAnalytics(100, 1);

      assert.equal(detailed.course.id, 1);
      assert.equal(detailed.course.progress_percentage, 75);
      assert.equal(detailed.modules.length, 2);
      assert.equal(detailed.lessons.length, 4);

      // Module 1 is fully completed (2/2)
      assert.equal(detailed.modules[0].completed_lessons, 2);
      assert.equal(detailed.modules[0].is_completed, true);

      // Completed vs Pending lessons list
      assert.equal(detailed.completed_lessons.length, 3);
      assert.equal(detailed.pending_lessons.length, 1);
      assert.equal(detailed.pending_lessons[0].title, 'Async / Await Patterns');

      // Next action recommendation identifies in-progress lesson 14
      assert.ok(detailed.recommended_next_action);
      assert.equal(detailed.recommended_next_action.type, 'resume_lesson');
      assert.equal(detailed.recommended_next_action.lesson_id, 14);
    });

    it('4.2 throws 403 Forbidden when student is not enrolled in the requested course', async () => {
      await assert.rejects(
        async () => {
          await getStudentCourseDetailedAnalytics(100, 999);
        },
        {
          name: 'StudentAnalyticsServiceError',
          statusCode: 403,
          message: 'You are not enrolled in this course',
        }
      );
    });

    it('4.3 throws 403 Forbidden when student enrollment is cancelled', async () => {
      await assert.rejects(
        async () => {
          await getStudentCourseDetailedAnalytics(300, 1);
        },
        {
          name: 'StudentAnalyticsServiceError',
          statusCode: 403,
          message: 'Your enrollment in this course has been cancelled',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 5. Assessment Performance Analytics & Trends
  // -------------------------------------------------------------------------
  describe('5. Assessment Performance Analytics & Trends', () => {

    it('5.1 aggregates performance across attempts and provides score difference comparison', async () => {
      const perf = await getStudentPerformanceAnalytics(100);

      assert.equal(perf.overview.total_assessments_attempted, 2);
      assert.equal(perf.overview.total_attempts, 3);
      assert.equal(perf.overview.assessments_passed, 2);
      assert.equal(perf.overview.average_score, 71.67); // (50 + 80 + 85) / 3 = 71.67%
      assert.equal(perf.overview.highest_score, 85.0);

      // Trend analysis
      assert.ok(perf.trend);
      assert.equal(perf.trend.direction, 'improving'); // 50% in first half -> 82.5% in second half
      assert.ok(perf.trend.score_difference > 0);
    });

    it('5.2 calculatePerformanceTrend handles insufficient data (< 2 attempts) safely', () => {
      const singleAttempt = [{ percentage: 75.0, submitted_at: '2026-02-01T00:00:00Z' }];
      const trend = calculatePerformanceTrend(singleAttempt);

      assert.equal(trend.direction, 'insufficient_data');
      assert.equal(trend.earlier_period_average, null);
      assert.equal(trend.recent_period_average, null);
      assert.ok(trend.explanation.includes('At least 2 evaluated assessment attempts'));
    });

    it('5.3 calculatePerformanceTrend classifies declining and stable trajectories correctly', () => {
      const decliningAttempts = [
        { percentage: 90.0, submitted_at: '2026-02-01T00:00:00Z' },
        { percentage: 60.0, submitted_at: '2026-02-05T00:00:00Z' },
      ];
      assert.equal(calculatePerformanceTrend(decliningAttempts).direction, 'declining');

      const stableAttempts = [
        { percentage: 80.0, submitted_at: '2026-02-01T00:00:00Z' },
        { percentage: 81.0, submitted_at: '2026-02-05T00:00:00Z' },
      ];
      assert.equal(calculatePerformanceTrend(stableAttempts).direction, 'stable');
    });
  });

  // -------------------------------------------------------------------------
  // 6. Weak Topics and Learning Gaps
  // -------------------------------------------------------------------------
  describe('6. Weak Topics and Learning Gaps (getStudentInsightsAnalytics)', () => {

    it('6.1 identifies weak module/topic with low accuracy (< 50%) and constructive revision recommendation', async () => {
      const insights = await getStudentInsightsAnalytics(100);

      assert.equal(insights.weak_topics.length, 1);
      const weak = insights.weak_topics[0];
      assert.equal(weak.module_id, 102);
      assert.equal(weak.topic_name, 'Module 2: Asynchronous Programming');
      assert.equal(weak.accuracy_percentage, 25.0);
      assert.equal(weak.recommendation, 'Recommended for revision');

      // Mastered topics
      assert.equal(insights.mastered_topics.length, 1);
      assert.equal(insights.mastered_topics[0].topic_name, 'Module 1: JavaScript Fundamentals');
      assert.equal(insights.mastered_topics[0].accuracy_percentage, 100.0);
    });

    it('6.2 does not flag topic as weak when sample size is insufficient (< 2 questions answered)', async () => {
      const singleAnswerTopic = [
        { module_id: 99, topic_name: 'Intro', total_questions_answered: 1, correct_answers: 0, incorrect_answers: 1, accuracy_percentage: 0.0 },
      ];
      const customRepo = {
        ...mockRepo,
        getStudentTopicAccuracyAnalysis: async () => singleAnswerTopic,
      };
      _setActiveRepo(customRepo);

      const insights = await getStudentInsightsAnalytics(100);
      assert.equal(insights.weak_topics.length, 0, 'Single wrong answer should not trigger a weak topic flag');
    });
  });

  // -------------------------------------------------------------------------
  // 7. Learning Activity & Streaks
  // -------------------------------------------------------------------------
  describe('7. Learning Activity & Streaks (getStudentActivityAnalytics)', () => {

    it('7.1 retrieves paginated activity log and computes current and longest streak', async () => {
      const activity = await getStudentActivityAnalytics(100, { page: 1, limit: 10 });

      assert.equal(activity.pagination.total, 3);
      assert.equal(activity.items.length, 3);
      assert.equal(activity.summary.active_learning_days, 3);
      assert.equal(activity.summary.current_streak_days, 3);
      assert.equal(activity.summary.longest_streak_days, 3);
    });

    it('7.2 calculateActivityStreaks handles yesterday-based active streak and inactive breaks', () => {
      const now = new Date('2026-02-21T12:00:00Z');

      // Active yesterday (Feb 20) and day before (Feb 19), but not yet active today (Feb 21) -> streak is 2
      const streakYesterday = calculateActivityStreaks(['2026-02-20', '2026-02-19'], now);
      assert.equal(streakYesterday.current_streak_days, 2);

      // Inactive for 3 days -> current streak is 0
      const brokenStreak = calculateActivityStreaks(['2026-02-15', '2026-02-14'], now);
      assert.equal(brokenStreak.current_streak_days, 0);
      assert.equal(brokenStreak.longest_streak_days, 2);

      // Empty dates -> all 0
      const empty = calculateActivityStreaks([], now);
      assert.equal(empty.current_streak_days, 0);
      assert.equal(empty.active_days_count, 0);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Learning Milestones & Achievements
  // -------------------------------------------------------------------------
  describe('8. Learning Milestones & Achievements (getStudentMilestonesAnalytics)', () => {

    it('8.1 calculates achieved, in-progress and upcoming milestones deterministically', async () => {
      const milestones = await getStudentMilestonesAnalytics(100);

      assert.ok(milestones.stats.total_milestones > 0);
      assert.ok(milestones.stats.achieved_count > 0);

      // Student has completed 5 total lessons -> 'lesson_first' & 'lesson_5' must be achieved
      assert.ok(milestones.achieved.some((m) => m.id === 'lesson_first'));
      assert.ok(milestones.achieved.some((m) => m.id === 'lesson_5'));

      // Student has completed 1 course -> 'course_first_complete' must be achieved
      assert.ok(milestones.achieved.some((m) => m.id === 'course_first_complete'));

      // In-progress milestones
      assert.ok(milestones.in_progress.some((m) => m.id === 'lesson_10'));
      const m10 = milestones.in_progress.find((m) => m.id === 'lesson_10');
      assert.equal(m10.progress_percentage, 50); // 5 / 10 = 50%
    });

    it('8.2 returns 0 achieved milestones and initial in-progress for brand new student', async () => {
      const milestones = await getStudentMilestonesAnalytics(200);
      assert.equal(milestones.stats.achieved_count, 0);
      assert.equal(milestones.stats.completion_percentage, 0);
      assert.equal(milestones.achieved.length, 0);
      assert.ok(milestones.upcoming.length > 0);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Personalized Recommendations Engine
  // -------------------------------------------------------------------------
  describe('9. Personalized Recommendations Engine (getStudentRecommendations)', () => {

    it('9.1 generates prioritized recommendations (resume lesson, revise weak topic, continue course)', async () => {
      const recs = await getStudentRecommendations(100);

      assert.ok(recs.length >= 2);

      // Top priority: Resume recent lesson in Course 1
      const resume = recs.find((r) => r.type === 'resume_lesson');
      assert.ok(resume);
      assert.equal(resume.course_id, 1);
      assert.equal(resume.priority, 'high');

      // Weak topic revision recommendation for Asynchronous Programming
      const revise = recs.find((r) => r.type === 'revise_topic');
      assert.ok(revise);
      assert.equal(revise.target_id, 102);
      assert.equal(revise.priority, 'medium');
    });
  });

  // -------------------------------------------------------------------------
  // 10. Controller Handlers & Error Handling Integration
  // -------------------------------------------------------------------------
  describe('10. Controller Handlers & Security Integration', () => {

    it('10.1 getDashboard controller: returns 200 with dashboard metrics using req.user.id', async () => {
      const req = { user: { id: 100, role: 'student' } };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              body = data;
              return data;
            },
          };
        },
      };

      await controller.getDashboard(req, res, () => {});
      assert.equal(statusCode, 200);
      assert.equal(body.success, true);
      assert.ok(body.data.overview);
    });

    it('10.2 getCourseDetails controller: returns 200 with single course detailed analytics', async () => {
      const req = { user: { id: 100, role: 'student' }, params: { courseId: '1' } };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              body = data;
              return data;
            },
          };
        },
      };

      await controller.getCourseDetails(req, res, () => {});
      assert.equal(statusCode, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.course.id, 1);
    });

    it('10.3 error handling: returns 403 when user is not enrolled in course', async () => {
      const req = { user: { id: 100, role: 'student' }, params: { courseId: '999' } };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              body = data;
              return data;
            },
          };
        },
      };

      await controller.getCourseDetails(req, res, () => {});
      assert.equal(statusCode, 403);
      assert.equal(body.success, false);
      assert.equal(body.message, 'You are not enrolled in this course');
    });

    it('10.4 getPerformance controller: returns 200 with performance breakdown', async () => {
      const req = { user: { id: 100, role: 'student' }, query: {} };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              body = data;
              return data;
            },
          };
        },
      };

      await controller.getPerformance(req, res, () => {});
      assert.equal(statusCode, 200);
      assert.equal(body.success, true);
      assert.ok(body.data.overview);
    });

    it('10.5 getMilestones controller: returns 200 with milestones summary', async () => {
      const req = { user: { id: 100, role: 'student' } };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (data) => {
              body = data;
              return data;
            },
          };
        },
      };

      await controller.getMilestones(req, res, () => {});
      assert.equal(statusCode, 200);
      assert.equal(body.success, true);
      assert.ok(body.data.stats);
    });
  });
});
