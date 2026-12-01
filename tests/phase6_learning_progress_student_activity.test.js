import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  courseIdParamSchema,
  lessonIdParamSchema,
  courseAndLessonParamSchema,
  updateLessonProgressSchema,
  startLessonSchema,
  completeLessonSchema,
  learningHistoryQuerySchema,
  learningDashboardQuerySchema,
} from '../src/modules/learning/learning.validation.js';
import {
  startLesson,
  updateLessonProgress,
  completeLesson,
  startCourse,
  getCourseProgress,
  resumeCourseLearning,
  getStudentLearningDashboard,
  getStudentLearningHistory,
  assertEnrollmentAccess,
  assertLessonAccess,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/learning/learning.service.js';
import * as controller from '../src/modules/learning/learning.controller.js';

describe('Phase 6: Course Learning Progress & Student Activity System Test Suite', () => {

  // Mock data fixtures generator
  function getInitialEnrollments() {
    return {
      // User 10: active in Course 1, completed Course 2, expired in Course 3, cancelled in Course 4
      '10:1': {
        id: 101,
        user_id: 10,
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-01-01T00:00:00Z',
        access_expires_at: null,
        completed_at: null,
        course_name: 'Core JavaScript & Node.js',
        course_slug: 'core-javascript-nodejs',
        course_status: 'published',
      },
      '10:2': {
        id: 102,
        user_id: 10,
        course_id: 2,
        enrollment_status: 'completed',
        enrolled_at: '2025-11-01T00:00:00Z',
        access_expires_at: null,
        completed_at: '2025-12-15T00:00:00Z',
        course_name: 'Python for Beginners',
        course_slug: 'python-for-beginners',
        course_status: 'published',
      },
      '10:3': {
        id: 103,
        user_id: 10,
        course_id: 3,
        enrollment_status: 'expired',
        enrolled_at: '2025-01-01T00:00:00Z',
        access_expires_at: '2025-02-01T00:00:00Z',
        completed_at: null,
        course_name: 'Docker DevOps Mastery',
        course_slug: 'docker-devops-mastery',
        course_status: 'published',
      },
      '10:4': {
        id: 104,
        user_id: 10,
        course_id: 4,
        enrollment_status: 'cancelled',
        enrolled_at: '2026-01-01T00:00:00Z',
        access_expires_at: null,
        completed_at: null,
        course_name: 'React 19 Frontend Masterclass',
        course_slug: 'react-19-masterclass',
        course_status: 'published',
      },
      '10:5': {
        id: 105,
        user_id: 10,
        course_id: 5,
        enrollment_status: 'active',
        enrolled_at: '2026-02-01T00:00:00Z',
        access_expires_at: null,
        completed_at: null,
        course_name: 'Empty Curriculum Course',
        course_slug: 'empty-curriculum-course',
        course_status: 'published',
      },
      // User 20: enrolled in Course 1 only
      '20:1': {
        id: 201,
        user_id: 20,
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-02-10T00:00:00Z',
        access_expires_at: null,
        completed_at: null,
        course_name: 'Core JavaScript & Node.js',
        course_slug: 'core-javascript-nodejs',
        course_status: 'published',
      },
    };
  }

  let mockEnrollments = getInitialEnrollments();

  const mockLessons = {
    // Course 1 lessons (Module 1: 10, 11; Module 2: 12)
    10: {
      lesson_id: 10,
      lesson_title: '1. Introduction to JavaScript',
      lesson_type: 'video',
      content_url: 'https://video.example.com/js1.mp4',
      duration_seconds: 600,
      is_preview: true,
      lesson_is_published: 1,
      lesson_display_order: 1,
      module_id: 1,
      module_title: 'Module 1: Fundamentals',
      module_is_published: 1,
      module_display_order: 1,
      course_id: 1,
      course_name: 'Core JavaScript & Node.js',
      course_slug: 'core-javascript-nodejs',
      course_status: 'published',
    },
    11: {
      lesson_id: 11,
      lesson_title: '2. Variables & Data Types',
      lesson_type: 'video',
      content_url: 'https://video.example.com/js2.mp4',
      duration_seconds: 900,
      is_preview: false,
      lesson_is_published: 1,
      lesson_display_order: 2,
      module_id: 1,
      module_title: 'Module 1: Fundamentals',
      module_is_published: 1,
      module_display_order: 1,
      course_id: 1,
      course_name: 'Core JavaScript & Node.js',
      course_slug: 'core-javascript-nodejs',
      course_status: 'published',
    },
    12: {
      lesson_id: 12,
      lesson_title: '3. Async / Await & Promises',
      lesson_type: 'video',
      content_url: 'https://video.example.com/js3.mp4',
      duration_seconds: 1200,
      is_preview: false,
      lesson_is_published: 1,
      lesson_display_order: 1,
      module_id: 2,
      module_title: 'Module 2: Advanced Async',
      module_is_published: 1,
      module_display_order: 2,
      course_id: 1,
      course_name: 'Core JavaScript & Node.js',
      course_slug: 'core-javascript-nodejs',
      course_status: 'published',
    },
    // Course 2 lessons (Module 3: 20, 21)
    20: {
      lesson_id: 20,
      lesson_title: 'Python Basics',
      lesson_type: 'video',
      duration_seconds: 500,
      lesson_is_published: 1,
      module_id: 3,
      module_is_published: 1,
      course_id: 2,
      course_name: 'Python for Beginners',
    },
    21: {
      lesson_id: 21,
      lesson_title: 'Python Functions',
      lesson_type: 'video',
      duration_seconds: 700,
      lesson_is_published: 1,
      module_id: 3,
      module_is_published: 1,
      course_id: 2,
      course_name: 'Python for Beginners',
    },
    // Unpublished lesson
    999: {
      lesson_id: 999,
      lesson_title: 'Draft Secret Lesson',
      lesson_is_published: 0,
      module_is_published: 1,
      course_id: 1,
    },
    // Lesson in draft module
    998: {
      lesson_id: 998,
      lesson_title: 'Lesson in Unpublished Module',
      lesson_is_published: 1,
      module_is_published: 0,
      course_id: 1,
    },
  };

  let mockProgressState = {};
  let mockActivityLogs = [];

  const mockRepo = {
    getStudentEnrollment: async (userId, courseId) => {
      const key = `${userId}:${courseId}`;
      return mockEnrollments[key] || null;
    },

    getLessonWithCourseInfo: async (lessonId) => {
      return mockLessons[lessonId] || null;
    },

    getLessonProgress: async (userId, lessonId) => {
      const key = `${userId}:${lessonId}`;
      return mockProgressState[key] || null;
    },

    upsertLessonProgress: async (userId, lessonId, progressData = {}) => {
      const key = `${userId}:${lessonId}`;
      const existing = mockProgressState[key] || {
        id: 500 + Object.keys(mockProgressState).length,
        user_id: userId,
        lesson_id: lessonId,
        completed: 0,
        last_position_seconds: 0,
        created_at: new Date().toISOString(),
      };

      const updated = {
        ...existing,
        completed: progressData.completed !== undefined ? (progressData.completed ? 1 : 0) : existing.completed,
        last_position_seconds: progressData.last_position_seconds !== undefined ? progressData.last_position_seconds : existing.last_position_seconds,
        updated_at: new Date().toISOString(),
      };

      mockProgressState[key] = updated;
      return updated;
    },

    getCourseCurriculumWithProgress: async (userId, courseId) => {
      if (courseId === 5) {
        return { modules: [], total_lessons: 0, completed_lessons: 0 };
      }

      const courseLessons = Object.values(mockLessons).filter(
        (l) => l.course_id === courseId && l.lesson_is_published && l.module_is_published
      );

      const modulesMap = {};
      let totalLessons = 0;
      let completedLessons = 0;

      for (const l of courseLessons) {
        totalLessons += 1;
        const progress = mockProgressState[`${userId}:${l.lesson_id}`];
        const isCompleted = progress && Boolean(progress.completed);
        if (isCompleted) completedLessons += 1;

        let status = 'not_started';
        if (isCompleted) {
          status = 'completed';
        } else if (progress && (progress.last_position_seconds > 0 || progress.created_at)) {
          status = 'in_progress';
        }

        if (!modulesMap[l.module_id]) {
          modulesMap[l.module_id] = {
            id: l.module_id,
            title: l.module_title,
            display_order: l.module_display_order,
            lessons: [],
          };
        }

        modulesMap[l.module_id].lessons.push({
          id: l.lesson_id,
          title: l.lesson_title,
          lesson_type: l.lesson_type,
          content_url: l.content_url,
          duration_seconds: l.duration_seconds,
          is_preview: l.is_preview,
          display_order: l.lesson_display_order,
          status,
          completed: isCompleted,
          last_position_seconds: progress ? progress.last_position_seconds : 0,
          started_at: progress ? progress.created_at : null,
          last_accessed_at: progress ? progress.updated_at : null,
        });
      }

      const modules = Object.values(modulesMap).map((m) => {
        const modTotal = m.lessons.length;
        const modComp = m.lessons.filter((l) => l.completed).length;
        return {
          ...m,
          total_lessons: modTotal,
          completed_lessons: modComp,
          progress_percentage: modTotal > 0 ? Math.round((modComp / modTotal) * 100) : 0,
        };
      });

      return {
        modules,
        total_lessons: totalLessons,
        completed_lessons: completedLessons,
      };
    },

    checkAndUpdateCourseCompletion: async (userId, courseId) => {
      const curr = await mockRepo.getCourseCurriculumWithProgress(userId, courseId);
      const isCompleted = curr.total_lessons > 0 && curr.completed_lessons >= curr.total_lessons;

      if (isCompleted) {
        const enrollKey = `${userId}:${courseId}`;
        if (mockEnrollments[enrollKey]) {
          mockEnrollments[enrollKey].enrollment_status = 'completed';
          mockEnrollments[enrollKey].completed_at = new Date().toISOString();
        }
      }

      return {
        is_completed: isCompleted,
        total_lessons: curr.total_lessons,
        completed_lessons: curr.completed_lessons,
      };
    },

    recordLearningActivity: async (params) => {
      const record = {
        id: mockActivityLogs.length + 1,
        user_id: params.userId,
        action: params.action,
        course_id: params.courseId,
        lesson_id: params.lessonId,
        course_name: params.courseName,
        lesson_title: params.lessonTitle,
        details: params.details || {},
        timestamp: new Date().toISOString(),
      };
      mockActivityLogs.unshift(record); // Reverse chronological
      return record.id;
    },

    getStudentLearningHistory: async (userId, options = {}) => {
      let filtered = mockActivityLogs.filter((a) => a.user_id === userId);
      if (options.course_id) {
        filtered = filtered.filter((a) => a.course_id === Number(options.course_id));
      }
      if (options.action && options.action !== 'all') {
        filtered = filtered.filter((a) => a.action === options.action);
      }
      const page = Math.max(Number(options.page) || 1, 1);
      const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
      const total = filtered.length;
      const offset = (page - 1) * limit;
      const items = filtered.slice(offset, offset + limit);
      return { items, total };
    },

    getStudentDashboardData: async (userId, options = {}) => {
      const userEnrollments = Object.values(mockEnrollments).filter((e) => e.user_id === userId);
      let totalLessonsCompleted = 0;
      const inProgressCourses = [];
      const completedCourses = [];

      for (const e of userEnrollments) {
        const curr = await mockRepo.getCourseCurriculumWithProgress(userId, e.course_id);
        totalLessonsCompleted += curr.completed_lessons;
        const progressPct = curr.total_lessons > 0 ? Math.round((curr.completed_lessons / curr.total_lessons) * 100) : 0;
        const isCompleted = e.enrollment_status === 'completed' || (curr.total_lessons > 0 && curr.completed_lessons >= curr.total_lessons);

        const item = {
          enrollment_id: e.id,
          course_id: e.course_id,
          course_name: e.course_name,
          slug: e.course_slug,
          enrollment_status: e.enrollment_status,
          enrolled_at: e.enrolled_at,
          completed_at: e.completed_at,
          total_lessons: curr.total_lessons,
          completed_lessons: curr.completed_lessons,
          progress_percentage: progressPct,
        };

        if (isCompleted) {
          completedCourses.push(item);
        } else {
          inProgressCourses.push(item);
        }
      }

      const recentHistory = await mockRepo.getStudentLearningHistory(userId, { limit: options.recent_limit || 5 });

      return {
        summary: {
          total_enrolled: userEnrollments.length,
          in_progress_count: inProgressCourses.length,
          completed_count: completedCourses.length,
          total_lessons_completed: totalLessonsCompleted,
        },
        continue_learning: inProgressCourses,
        completed_courses: completedCourses,
        recent_activity: recentHistory.items,
      };
    },
  };

  beforeEach(() => {
    mockEnrollments = getInitialEnrollments();
    mockProgressState = {};
    mockActivityLogs = [];
    _setActiveRepo(mockRepo);
  });

  afterEach(() => {
    _resetRepo();
  });

  // =========================================================================
  // 1. Zod Validation Schemas (learning.validation.js)
  // =========================================================================
  describe('1. Zod Validation Schemas (learning.validation.js)', () => {
    it('1.1 courseIdParamSchema: validates positive integers and rejects non-numeric or negative', () => {
      const valid = courseIdParamSchema.parse({ id: '42' });
      assert.strictEqual(valid.id, 42);

      assert.throws(() => courseIdParamSchema.parse({ id: 'abc' }));
      assert.throws(() => courseIdParamSchema.parse({ id: '-5' }));
      assert.throws(() => courseIdParamSchema.parse({ id: '0' }));
    });

    it('1.2 lessonIdParamSchema: validates positive integer lessonId', () => {
      const valid = lessonIdParamSchema.parse({ lessonId: '10' });
      assert.strictEqual(valid.lessonId, 10);

      assert.throws(() => lessonIdParamSchema.parse({ lessonId: '-1' }));
    });

    it('1.3 courseAndLessonParamSchema: validates both course id and lessonId', () => {
      const valid = courseAndLessonParamSchema.parse({ id: '1', lessonId: '10' });
      assert.strictEqual(valid.id, 1);
      assert.strictEqual(valid.lessonId, 10);

      assert.throws(() => courseAndLessonParamSchema.parse({ id: '1', lessonId: 'bad' }));
    });

    it('1.4 updateLessonProgressSchema: validates last_position_seconds and boolean completed', () => {
      const parsed1 = updateLessonProgressSchema.parse({ last_position_seconds: '120', completed: 'true' });
      assert.strictEqual(parsed1.last_position_seconds, 120);
      assert.strictEqual(parsed1.completed, true);

      const parsed2 = updateLessonProgressSchema.parse({ last_position_seconds: 0, completed: 'false' });
      assert.strictEqual(parsed2.completed, false);

      assert.throws(() => updateLessonProgressSchema.parse({ last_position_seconds: -10 }));
    });

    it('1.5 learningHistoryQuerySchema: provides sensible defaults and validates actions', () => {
      const defaultQuery = learningHistoryQuerySchema.parse({});
      assert.strictEqual(defaultQuery.page, 1);
      assert.strictEqual(defaultQuery.limit, 10);
      assert.strictEqual(defaultQuery.action, 'all');

      const customQuery = learningHistoryQuerySchema.parse({
        page: '2',
        limit: '25',
        course_id: '1',
        action: 'lesson_complete',
      });
      assert.strictEqual(customQuery.page, 2);
      assert.strictEqual(customQuery.limit, 25);
      assert.strictEqual(customQuery.course_id, 1);
      assert.strictEqual(customQuery.action, 'lesson_complete');

      assert.throws(() => learningHistoryQuerySchema.parse({ action: 'invalid_action' }));
    });
  });

  // =========================================================================
  // 2. Enrollment Access Control & Security
  // =========================================================================
  describe('2. Enrollment Access Control & Security', () => {
    it('2.1 allows access for active enrolled student', async () => {
      const enrollment = await assertEnrollmentAccess(10, 1);
      assert.strictEqual(enrollment.enrollment_status, 'active');
      assert.strictEqual(enrollment.course_id, 1);
    });

    it('2.2 allows review access for completed enrollment', async () => {
      const enrollment = await assertEnrollmentAccess(10, 2);
      assert.strictEqual(enrollment.enrollment_status, 'completed');
    });

    it('2.3 rejects non-enrolled student with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await assertEnrollmentAccess(999, 1); // User 999 not enrolled
        },
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          assert.match(err.message, /not enrolled/i);
          return true;
        }
      );
    });

    it('2.4 rejects expired enrollment with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await assertEnrollmentAccess(10, 3); // Expired enrollment
        },
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          assert.match(err.message, /expired/i);
          return true;
        }
      );
    });

    it('2.5 rejects cancelled enrollment with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await assertEnrollmentAccess(10, 4); // Cancelled enrollment
        },
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          assert.match(err.message, /cancelled/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 3. Lesson Access & Integrity Guards
  // =========================================================================
  describe('3. Lesson Access & Integrity Guards', () => {
    it('3.1 allows access for valid published lesson', async () => {
      const lesson = await assertLessonAccess(10, 1);
      assert.strictEqual(lesson.lesson_id, 10);
      assert.strictEqual(lesson.course_id, 1);
    });

    it('3.2 rejects lesson belonging to another course with 400 Bad Request', async () => {
      await assert.rejects(
        async () => {
          // Lesson 20 belongs to Course 2, but client claims Course 1
          await assertLessonAccess(20, 1);
        },
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.match(err.message, /does not belong/i);
          return true;
        }
      );
    });

    it('3.3 rejects non-existent lesson with 404 Not Found', async () => {
      await assert.rejects(
        async () => {
          await assertLessonAccess(8888, 1);
        },
        (err) => {
          assert.strictEqual(err.statusCode, 404);
          assert.match(err.message, /not found/i);
          return true;
        }
      );
    });

    it('3.4 rejects unpublished draft lesson with 404 Not Found', async () => {
      await assert.rejects(
        async () => {
          await assertLessonAccess(999, 1);
        },
        (err) => {
          assert.strictEqual(err.statusCode, 404);
          return true;
        }
      );
    });

    it('3.5 rejects lesson inside unpublished module with 404 Not Found', async () => {
      await assert.rejects(
        async () => {
          await assertLessonAccess(998, 1);
        },
        (err) => {
          assert.strictEqual(err.statusCode, 404);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 4. Lesson Progress Management (Start, Progress, Complete)
  // =========================================================================
  describe('4. Lesson Progress Management (startLesson, updateLessonProgress, completeLesson)', () => {
    it('4.1 startLesson: initializes progress record and logs activity', async () => {
      const res = await startLesson(10, 1, 10, { initial_position_seconds: 0 });
      assert.strictEqual(res.lesson_id, 10);
      assert.strictEqual(res.status, 'in_progress');
      assert.strictEqual(res.completed, false);
      assert.strictEqual(res.last_position_seconds, 0);

      // Verify activity recorded
      assert.strictEqual(mockActivityLogs.length, 1);
      assert.strictEqual(mockActivityLogs[0].action, 'lesson_start');
      assert.strictEqual(mockActivityLogs[0].lesson_id, 10);
    });

    it('4.2 startLesson is idempotent: repeated starts do not duplicate initial start activity', async () => {
      await startLesson(10, 1, 10, { initial_position_seconds: 0 });
      assert.strictEqual(mockActivityLogs.length, 1);

      // Call start again
      const secondRes = await startLesson(10, 1, 10, { initial_position_seconds: 0 });
      assert.strictEqual(secondRes.lesson_id, 10);
      // Activity count should remain 1 (no duplicate start activity)
      assert.strictEqual(mockActivityLogs.length, 1);
    });

    it('4.3 updateLessonProgress: saves playback position and caps at lesson duration', async () => {
      // Lesson 10 duration is 600s
      const res1 = await updateLessonProgress(10, 1, 10, { last_position_seconds: 250 });
      assert.strictEqual(res1.last_position_seconds, 250);
      assert.strictEqual(res1.completed, false);

      // Position exceeding duration should be capped at 600s
      const res2 = await updateLessonProgress(10, 1, 10, { last_position_seconds: 9999 });
      assert.strictEqual(res2.last_position_seconds, 600);
    });

    it('4.4 completeLesson: marks lesson complete, recomputes course progress, and triggers course completion', async () => {
      // Course 1 has 3 lessons: 10, 11, 12
      // Complete lesson 10
      const comp1 = await completeLesson(10, 1, 10);
      assert.strictEqual(comp1.lesson_id, 10);
      assert.strictEqual(comp1.completed, true);
      assert.strictEqual(comp1.completed_lessons, 1);
      assert.strictEqual(comp1.total_lessons, 3);
      assert.strictEqual(comp1.progress_percentage, 33);
      assert.strictEqual(comp1.course_completed, false);

      // Complete lesson 11
      const comp2 = await completeLesson(10, 1, 11);
      assert.strictEqual(comp2.progress_percentage, 67);
      assert.strictEqual(comp2.course_completed, false);

      // Complete final lesson 12 -> triggers course completion!
      const comp3 = await completeLesson(10, 1, 12);
      assert.strictEqual(comp3.progress_percentage, 100);
      assert.strictEqual(comp3.course_completed, true);

      // Verify course enrollment status updated to completed in DB
      assert.strictEqual(mockEnrollments['10:1'].enrollment_status, 'completed');
      assert.ok(mockEnrollments['10:1'].completed_at);

      // Verify course_complete activity log was dispatched
      const courseCompleteLog = mockActivityLogs.find((a) => a.action === 'course_complete');
      assert.ok(courseCompleteLog, 'course_complete activity log must be created');
      assert.strictEqual(courseCompleteLog.course_id, 1);
    });

    it('4.5 completeLesson is idempotent: repeated complete does not trigger duplicate activities', async () => {
      await completeLesson(10, 1, 10);
      const initialLogCount = mockActivityLogs.length;

      // Complete lesson 10 again
      const compAgain = await completeLesson(10, 1, 10);
      assert.strictEqual(compAgain.completed, true);
      assert.strictEqual(mockActivityLogs.length, initialLogCount, 'No duplicate activity log on repeated complete');
    });
  });

  // =========================================================================
  // 5. Course-Level Progress Calculation (getCourseProgress)
  // =========================================================================
  describe('5. Course-Level Progress Calculation (getCourseProgress)', () => {
    it('5.1 returns 0% and not_started status for untouched course', async () => {
      const prog = await getCourseProgress(10, 1);
      assert.strictEqual(prog.course_id, 1);
      assert.strictEqual(prog.progress_percentage, 0);
      assert.strictEqual(prog.course_status, 'not_started');
      assert.strictEqual(prog.is_completed, false);
      assert.strictEqual(prog.total_lessons, 3);
      assert.strictEqual(prog.completed_lessons, 0);
      assert.strictEqual(prog.in_progress_lessons, 0);
      assert.strictEqual(prog.not_started_lessons, 3);
      assert.strictEqual(prog.last_accessed_lesson, null);
    });

    it('5.2 returns in_progress status and breakdown after starting lessons', async () => {
      // Touch lesson 10
      await updateLessonProgress(10, 1, 10, { last_position_seconds: 150 });
      // Complete lesson 11
      await completeLesson(10, 1, 11);

      const prog = await getCourseProgress(10, 1);
      assert.strictEqual(prog.course_status, 'in_progress');
      assert.strictEqual(prog.progress_percentage, 33); // 1 of 3
      assert.strictEqual(prog.completed_lessons, 1);
      assert.strictEqual(prog.in_progress_lessons, 1);
      assert.strictEqual(prog.not_started_lessons, 1); // Lesson 12 untouched
      assert.ok(prog.last_accessed_lesson);
    });

    it('5.3 handles zero-lesson course safely without division by zero', async () => {
      const prog = await getCourseProgress(10, 5); // Course 5 has 0 lessons
      assert.strictEqual(prog.total_lessons, 0);
      assert.strictEqual(prog.progress_percentage, 0);
      assert.strictEqual(prog.course_status, 'not_started');
      assert.strictEqual(prog.is_completed, false);
    });
  });

  // =========================================================================
  // 6. Resume Learning Engine (resumeCourseLearning)
  // =========================================================================
  describe('6. Resume Learning Engine (resumeCourseLearning)', () => {
    it('6.1 never started course: resumes first sequential lesson in Module 1', async () => {
      const res = await resumeCourseLearning(10, 1);
      assert.strictEqual(res.can_resume, true);
      assert.strictEqual(res.resume_lesson.id, 10); // First lesson
      assert.strictEqual(res.previous_lesson, null);
      assert.strictEqual(res.next_lesson.id, 11);
      assert.strictEqual(res.is_completed, false);
    });

    it('6.2 in-progress course: resumes the incomplete lesson that was touched', async () => {
      // Start lesson 11
      await updateLessonProgress(10, 1, 11, { last_position_seconds: 300 });

      const res = await resumeCourseLearning(10, 1);
      assert.strictEqual(res.resume_lesson.id, 11);
      assert.strictEqual(res.resume_lesson.last_position_seconds, 300);
      assert.strictEqual(res.previous_lesson.id, 10);
      assert.strictEqual(res.next_lesson.id, 12);
    });

    it('6.3 partially completed course: advances to the next incomplete lesson in display order', async () => {
      // Complete lesson 10 and 11
      await completeLesson(10, 1, 10);
      await completeLesson(10, 1, 11);

      const res = await resumeCourseLearning(10, 1);
      assert.strictEqual(res.resume_lesson.id, 12); // Next incomplete lesson
      assert.strictEqual(res.previous_lesson.id, 11);
      assert.strictEqual(res.next_lesson, null); // Last lesson in course
    });

    it('6.4 fully completed course: returns completed state with review recommendation', async () => {
      // Complete all 3 lessons
      await completeLesson(10, 1, 10);
      await completeLesson(10, 1, 11);
      await completeLesson(10, 1, 12);

      const res = await resumeCourseLearning(10, 1);
      assert.strictEqual(res.can_resume, true);
      assert.strictEqual(res.is_completed, true);
      assert.strictEqual(res.progress_percentage, 100);
      assert.strictEqual(res.resume_lesson.id, 10); // First lesson for review
    });

    it('6.5 course with 0 lessons: returns can_resume = false gracefully', async () => {
      const res = await resumeCourseLearning(10, 5); // Course 5 has 0 lessons
      assert.strictEqual(res.can_resume, false);
      assert.match(res.message, /no lessons/i);
    });
  });

  // =========================================================================
  // 7. Student Learning Dashboard (getStudentLearningDashboard)
  // =========================================================================
  describe('7. Student Learning Dashboard (getStudentLearningDashboard)', () => {
    it('7.1 aggregates enrollment statistics and course segregation accurately', async () => {
      // Complete 1 lesson in Course 1
      await completeLesson(10, 1, 10);

      const dash = await getStudentLearningDashboard(10);
      assert.ok(dash.summary);
      assert.strictEqual(dash.summary.total_enrolled, 5);
      assert.ok(dash.summary.completed_count >= 1); // Course 2 is completed
      assert.ok(dash.summary.in_progress_count >= 1); // Course 1 is in progress
      assert.ok(dash.continue_learning.length > 0);
      assert.ok(dash.completed_courses.length > 0);
    });

    it('7.2 handles student with zero enrollments safely', async () => {
      const dash = await getStudentLearningDashboard(999); // No enrollments
      assert.strictEqual(dash.summary.total_enrolled, 0);
      assert.strictEqual(dash.summary.in_progress_count, 0);
      assert.strictEqual(dash.summary.completed_count, 0);
      assert.strictEqual(dash.summary.total_lessons_completed, 0);
      assert.deepStrictEqual(dash.continue_learning, []);
      assert.deepStrictEqual(dash.completed_courses, []);
    });
  });

  // =========================================================================
  // 8. Learning Activity History & User Isolation
  // =========================================================================
  describe('8. Learning Activity History & User Isolation', () => {
    it('8.1 retrieves paginated activity logs for authenticated user', async () => {
      // User 10 actions
      await startLesson(10, 1, 10);
      await updateLessonProgress(10, 1, 10, { last_position_seconds: 50 });
      await completeLesson(10, 1, 10);

      const history = await getStudentLearningHistory(10, { page: 1, limit: 10 });
      assert.ok(history.total >= 3);
      assert.strictEqual(history.page, 1);
      assert.strictEqual(history.limit, 10);
      assert.ok(history.items.length >= 3);
      assert.strictEqual(history.items[0].action, 'lesson_complete'); // Latest first
    });

    it('8.2 enforces strict user isolation: User 20 cannot see User 10 activity logs', async () => {
      // User 10 generates activity
      await completeLesson(10, 1, 10);

      // Query User 20 history
      const user20History = await getStudentLearningHistory(20);
      assert.strictEqual(user20History.total, 0);
      assert.deepStrictEqual(user20History.items, []);
    });

    it('8.3 filters activity logs by course_id and action', async () => {
      await startLesson(10, 1, 10);
      await completeLesson(10, 1, 10);

      const filteredByCourse = await getStudentLearningHistory(10, { course_id: 1 });
      assert.ok(filteredByCourse.items.every((a) => a.course_id === 1));

      const filteredByAction = await getStudentLearningHistory(10, { action: 'lesson_complete' });
      assert.ok(filteredByAction.items.every((a) => a.action === 'lesson_complete'));
    });
  });

  // =========================================================================
  // 9. Controller Handlers & Error Handling Integration
  // =========================================================================
  describe('9. Controller Handlers & Error Handling Integration', () => {
    function createMockRes() {
      const res = {
        statusCode: 200,
        payload: null,
        status: (code) => {
          res.statusCode = code;
          return res;
        },
        json: (data) => {
          res.payload = data;
          return data;
        },
      };
      return res;
    }

    it('9.1 startCourse controller: returns 200 and course overview', async () => {
      const req = {
        params: { id: '1' },
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.startCourse(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.strictEqual(res.payload.data.course_id, 1);
      assert.strictEqual(res.payload.data.status, 'in_progress');
    });

    it('9.2 getCourseProgress controller: returns 200 with progress breakdown', async () => {
      const req = {
        params: { id: '1' },
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.getCourseProgress(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.data.modules);
    });

    it('9.3 resumeCourseLearning controller: returns 200 with resume lesson', async () => {
      const req = {
        params: { id: '1' },
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.resumeCourseLearning(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.data.resume_lesson);
    });

    it('9.4 updateLessonProgress controller: saves progress and returns 200', async () => {
      const req = {
        params: { id: '1', lessonId: '10' },
        body: { last_position_seconds: 180 },
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.updateLessonProgress(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.strictEqual(res.payload.data.last_position_seconds, 180);
    });

    it('9.5 completeLesson controller: completes lesson and returns 200', async () => {
      const req = {
        params: { id: '1', lessonId: '10' },
        body: {},
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.completeLesson(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.strictEqual(res.payload.data.completed, true);
    });

    it('9.6 getStudentLearningDashboard controller: returns 200 with stats', async () => {
      const req = {
        query: { recent_limit: 5 },
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.getStudentLearningDashboard(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.data.summary);
    });

    it('9.7 getStudentLearningHistory controller: returns 200 with pagination', async () => {
      const req = {
        query: { page: 1, limit: 10 },
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.getStudentLearningHistory(req, res, () => {});
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.pagination);
    });

    it('9.8 error propagation: unauthorized enrollment attempt returns 403 error response', async () => {
      const req = {
        params: { id: '999' }, // Not enrolled
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.getCourseProgress(req, res, () => {});
      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.payload.success, false);
      assert.match(res.payload.message, /not enrolled/i);
    });
  });
});
