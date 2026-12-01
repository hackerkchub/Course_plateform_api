import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  createModuleSchema,
  updateModuleSchema,
  reorderModulesSchema,
  createLessonSchema,
  updateLessonSchema,
  reorderLessonsSchema,
  upsertVideoMetadataSchema,
  createLessonContentSchema,
  createResourceSchema,
  saveVideoProgressSchema,
} from '../src/modules/content-delivery/content-delivery.validation.js';
import {
  createModule,
  updateModule,
  deleteModule,
  reorderModules,
  listModulesForCourse,
  createLesson,
  updateLesson,
  deleteLesson,
  reorderLessons,
  listLessonsForModule,
  upsertVideoMetadata,
  getVideoMetadata,
  createLessonContent,
  updateLessonContent,
  deleteLessonContent,
  listLessonContents,
  createResource,
  updateResource,
  deleteResource,
  listResources,
  getSecureResourceDownload,
  saveVideoProgress,
  completeLesson,
  getStudentCourseCurriculum,
  getLessonDetails,
  getCourseContentAnalytics,
  getLessonAnalytics,
  _setActiveRepo,
  _resetRepo,
  ContentDeliveryServiceError,
} from '../src/modules/content-delivery/content-delivery.service.js';
import * as controller from '../src/modules/content-delivery/content-delivery.controller.js';

describe('Phase 14: Course Content Delivery & Video Learning Test Suite', () => {
  // In-Memory Mock Fixtures
  let mockCourses = [];
  let mockModules = [];
  let mockLessons = [];
  let mockVideoMetadata = [];
  let mockContents = [];
  let mockResources = [];
  let mockVideoProgress = [];
  let mockLessonProgress = [];
  let mockEnrollments = [];
  let mockActivityLogs = [];

  function resetMockState() {
    mockCourses = [
      { id: 1, title: 'Full Stack Web Development', instructor_id: 10, is_published: 1 },
      { id: 2, title: 'Advanced Machine Learning', instructor_id: 20, is_published: 1 },
    ];

    mockModules = [
      { id: 101, course_id: 1, title: 'Introduction to Node.js', description: 'Core basics', display_order: 1, is_published: 1 },
      { id: 102, course_id: 1, title: 'Express & Middleware', description: 'Web servers', display_order: 2, is_published: 1 },
    ];

    mockLessons = [
      {
        id: 1001,
        module_id: 101,
        course_id: 1,
        title: 'Node.js Architecture Overview',
        description: 'V8 and Libuv',
        lesson_type: 'video',
        content_url: 'https://cdn.example.com/videos/lesson1.mp4',
        duration_seconds: 600,
        is_preview: 1,
        is_published: 1,
        display_order: 1,
      },
      {
        id: 1002,
        module_id: 101,
        course_id: 1,
        title: 'Event Loop Deep Dive',
        description: 'Phases of event loop',
        lesson_type: 'video',
        content_url: 'https://cdn.example.com/videos/lesson2.mp4',
        duration_seconds: 1200,
        is_preview: 0,
        is_published: 1,
        display_order: 2,
      },
      {
        id: 1003,
        module_id: 102,
        course_id: 1,
        title: 'Building Middleware Guide',
        description: 'Custom middleware in Express',
        lesson_type: 'article',
        content_url: null,
        duration_seconds: 300,
        is_preview: 0,
        is_published: 1,
        display_order: 1,
      },
    ];

    mockVideoMetadata = [
      {
        lesson_id: 1001,
        provider: 'youtube',
        video_key: 'abc123xyz',
        playback_url: 'https://www.youtube.com/watch?v=abc123xyz',
        thumbnail_url: 'https://img.youtube.com/vi/abc123xyz/0.jpg',
        duration_seconds: 600,
        captions_url: 'https://cdn.example.com/captions/en.vtt',
        captions_language: 'en',
        resolution: '1080p',
        completion_threshold_percentage: 80.0,
      },
      {
        lesson_id: 1002,
        provider: 'custom',
        video_key: 'hls-stream-1002',
        playback_url: 'https://cdn.example.com/hls/lesson2/master.m3u8',
        thumbnail_url: null,
        duration_seconds: 1200,
        captions_url: null,
        captions_language: 'en',
        resolution: '1080p',
        completion_threshold_percentage: 80.0,
      },
    ];

    mockContents = [
      {
        id: 501,
        lesson_id: 1001,
        content_type: 'article',
        title: 'Architecture Diagram Notes',
        body: '# V8 Architecture Overview\nLibuv event queue handles I/O.',
        is_required: 1,
        display_order: 1,
        is_published: 1,
      },
    ];

    mockResources = [
      {
        id: 701,
        lesson_id: 1001,
        title: 'Lecture Slides PDF',
        resource_type: 'pdf',
        file_name: 'lecture-01.pdf',
        file_path: 'materials/lecture-01.pdf',
        file_size_bytes: 204800,
        mime_type: 'application/pdf',
        external_url: null,
        is_downloadable: 1,
        display_order: 1,
      },
      {
        id: 702,
        lesson_id: 1001,
        title: 'Official Node Docs',
        resource_type: 'link',
        file_name: null,
        file_path: null,
        file_size_bytes: 0,
        mime_type: null,
        external_url: 'https://nodejs.org/docs',
        is_downloadable: 1,
        display_order: 2,
      },
    ];

    mockEnrollments = [
      { id: 1, user_id: 100, course_id: 1, enrollment_status: 'active', access_expires_at: null },
      { id: 2, user_id: 200, course_id: 1, enrollment_status: 'expired', access_expires_at: '2020-01-01' },
      { id: 3, user_id: 300, course_id: 2, enrollment_status: 'active', access_expires_at: null },
    ];

    mockVideoProgress = [];
    mockLessonProgress = [];
    mockActivityLogs = [];
  }

  // Create Mock Repository
  const mockRepo = {
    async isInstructorAuthorizedForCourse(userId, userRole, courseId) {
      if (['admin', 'super_admin'].includes(userRole)) return true;
      const c = mockCourses.find((x) => x.id === Number(courseId));
      return c && c.instructor_id === Number(userId);
    },

    async isStudentEnrolledInCourse(userId, courseId) {
      const enr = mockEnrollments.find(
        (x) => x.user_id === Number(userId) && x.course_id === Number(courseId)
      );
      if (!enr) return { enrolled: false, reason: 'not_enrolled' };
      if (enr.enrollment_status === 'expired') return { enrolled: false, reason: 'expired' };
      if (enr.enrollment_status === 'cancelled') return { enrolled: false, reason: 'cancelled' };
      return { enrolled: true, status: enr.enrollment_status, batch_id: null };
    },

    async getLessonWithCourseInfo(lessonId) {
      const lesson = mockLessons.find((l) => l.id === Number(lessonId));
      if (!lesson) return null;
      const mod = mockModules.find((m) => m.id === lesson.module_id);
      const course = mockCourses.find((c) => c.id === (mod ? mod.course_id : lesson.course_id));
      return {
        lesson_id: lesson.id,
        lesson_title: lesson.title,
        lesson_description: lesson.description,
        lesson_type: lesson.lesson_type,
        content_url: lesson.content_url,
        duration_seconds: lesson.duration_seconds,
        is_preview: Boolean(lesson.is_preview),
        lesson_is_published: lesson.is_published,
        lesson_display_order: lesson.display_order,
        module_id: mod ? mod.id : lesson.module_id,
        module_title: mod ? mod.title : 'Module',
        module_is_published: mod ? mod.is_published : 1,
        course_id: course ? course.id : 1,
        course_name: course ? course.title : 'Course',
        course_instructor_id: course ? course.instructor_id : 10,
        course_is_published: course ? course.is_published : 1,
      };
    },

    async getModuleById(moduleId) {
      const mod = mockModules.find((m) => m.id === Number(moduleId));
      if (!mod) return null;
      const c = mockCourses.find((x) => x.id === mod.course_id);
      return { ...mod, course_name: c?.title, instructor_id: c?.instructor_id };
    },

    async getLessonById(lessonId) {
      const lesson = mockLessons.find((l) => l.id === Number(lessonId));
      if (!lesson) return null;
      const mod = mockModules.find((m) => m.id === lesson.module_id);
      return { ...lesson, course_id: mod?.course_id || lesson.course_id };
    },

    async createModule(courseId, data) {
      const newId = 100 + mockModules.length + 1;
      const m = {
        id: newId,
        course_id: Number(courseId),
        title: data.title,
        description: data.description || null,
        display_order: data.display_order || mockModules.length + 1,
        is_published: data.is_published !== undefined ? (data.is_published ? 1 : 0) : 1,
      };
      mockModules.push(m);
      return newId;
    },

    async updateModule(moduleId, updates) {
      const mod = mockModules.find((m) => m.id === Number(moduleId));
      if (!mod) return false;
      Object.assign(mod, updates);
      return true;
    },

    async deleteModule(moduleId) {
      const idx = mockModules.findIndex((m) => m.id === Number(moduleId));
      if (idx !== -1) {
        mockModules.splice(idx, 1);
        return true;
      }
      return false;
    },

    async reorderModules(courseId, moduleIds) {
      moduleIds.forEach((id, index) => {
        const mod = mockModules.find((m) => m.id === Number(id));
        if (mod) mod.display_order = index + 1;
      });
      return true;
    },

    async listModulesForCourse(courseId, includeUnpublished = false) {
      return mockModules.filter(
        (m) => m.course_id === Number(courseId) && (includeUnpublished || m.is_published === 1)
      );
    },

    async createLesson(moduleId, data) {
      const newId = 1000 + mockLessons.length + 1;
      const mod = mockModules.find((m) => m.id === Number(moduleId));
      const l = {
        id: newId,
        module_id: Number(moduleId),
        course_id: mod ? mod.course_id : 1,
        title: data.title,
        description: data.description || null,
        lesson_type: data.lesson_type || 'video',
        content_url: data.content_url || null,
        duration_seconds: data.duration_seconds || 0,
        is_preview: data.is_preview ? 1 : 0,
        is_published: data.is_published !== undefined ? (data.is_published ? 1 : 0) : 1,
        display_order: data.display_order || mockLessons.length + 1,
      };
      mockLessons.push(l);
      return newId;
    },

    async updateLesson(lessonId, updates) {
      const lesson = mockLessons.find((l) => l.id === Number(lessonId));
      if (!lesson) return false;
      Object.assign(lesson, updates);
      return true;
    },

    async deleteLesson(lessonId) {
      const idx = mockLessons.findIndex((l) => l.id === Number(lessonId));
      if (idx !== -1) {
        mockLessons.splice(idx, 1);
        return true;
      }
      return false;
    },

    async reorderLessons(moduleId, lessonIds) {
      lessonIds.forEach((id, index) => {
        const lesson = mockLessons.find((l) => l.id === Number(id));
        if (lesson) lesson.display_order = index + 1;
      });
      return true;
    },

    async listLessonsForModule(moduleId, includeUnpublished = false) {
      return mockLessons.filter(
        (l) => l.module_id === Number(moduleId) && (includeUnpublished || l.is_published === 1)
      );
    },

    async upsertVideoMetadata(lessonId, data) {
      let meta = mockVideoMetadata.find((v) => v.lesson_id === Number(lessonId));
      if (meta) {
        Object.assign(meta, data);
      } else {
        meta = { lesson_id: Number(lessonId), ...data };
        mockVideoMetadata.push(meta);
      }
      const l = mockLessons.find((x) => x.id === Number(lessonId));
      if (l && data.duration_seconds) l.duration_seconds = Number(data.duration_seconds);
      return meta;
    },

    async getVideoMetadata(lessonId) {
      return mockVideoMetadata.find((v) => v.lesson_id === Number(lessonId)) || null;
    },

    async createLessonContent(lessonId, data) {
      const newId = 500 + mockContents.length + 1;
      const c = { id: newId, lesson_id: Number(lessonId), ...data };
      mockContents.push(c);
      return newId;
    },

    async updateLessonContent(contentId, updates) {
      const c = mockContents.find((x) => x.id === Number(contentId));
      if (!c) return false;
      Object.assign(c, updates);
      return true;
    },

    async deleteLessonContent(contentId) {
      const idx = mockContents.findIndex((x) => x.id === Number(contentId));
      if (idx !== -1) {
        mockContents.splice(idx, 1);
        return true;
      }
      return false;
    },

    async listLessonContents(lessonId, includeUnpublished = false) {
      return mockContents.filter(
        (c) => c.lesson_id === Number(lessonId) && (includeUnpublished || c.is_published !== 0)
      );
    },

    async createResource(lessonId, data) {
      const newId = 700 + mockResources.length + 1;
      const r = { id: newId, lesson_id: Number(lessonId), ...data };
      mockResources.push(r);
      return newId;
    },

    async getResourceById(resourceId) {
      return mockResources.find((r) => r.id === Number(resourceId)) || null;
    },

    async updateResource(resourceId, updates) {
      const r = mockResources.find((x) => x.id === Number(resourceId));
      if (!r) return false;
      Object.assign(r, updates);
      return true;
    },

    async deleteResource(resourceId) {
      const idx = mockResources.findIndex((x) => x.id === Number(resourceId));
      if (idx !== -1) {
        mockResources.splice(idx, 1);
        return true;
      }
      return false;
    },

    async listResourcesForLesson(lessonId) {
      return mockResources.filter((r) => r.lesson_id === Number(lessonId));
    },

    async getVideoProgress(userId, lessonId) {
      return (
        mockVideoProgress.find(
          (p) => p.user_id === Number(userId) && p.lesson_id === Number(lessonId)
        ) || null
      );
    },

    async upsertVideoProgress(userId, lessonId, progressData) {
      let p = mockVideoProgress.find(
        (x) => x.user_id === Number(userId) && x.lesson_id === Number(lessonId)
      );
      if (p) {
        Object.assign(p, progressData);
      } else {
        p = { user_id: Number(userId), lesson_id: Number(lessonId), ...progressData };
        mockVideoProgress.push(p);
      }

      // Sync Phase 6 progress
      let lp = mockLessonProgress.find(
        (x) => x.user_id === Number(userId) && x.lesson_id === Number(lessonId)
      );
      if (lp) {
        if (progressData.is_completed) lp.completed = 1;
        lp.last_position_seconds = progressData.last_position_seconds;
      } else {
        mockLessonProgress.push({
          user_id: Number(userId),
          lesson_id: Number(lessonId),
          completed: progressData.is_completed ? 1 : 0,
          last_position_seconds: progressData.last_position_seconds,
        });
      }

      return p;
    },

    async markLessonProgressCompleted(userId, lessonId, position = 0) {
      let lp = mockLessonProgress.find(
        (x) => x.user_id === Number(userId) && x.lesson_id === Number(lessonId)
      );
      if (lp) {
        lp.completed = 1;
        lp.last_position_seconds = position;
      } else {
        mockLessonProgress.push({
          user_id: Number(userId),
          lesson_id: Number(lessonId),
          completed: 1,
          last_position_seconds: position,
        });
      }

      let lvp = mockVideoProgress.find(
        (x) => x.user_id === Number(userId) && x.lesson_id === Number(lessonId)
      );
      if (lvp) {
        lvp.is_completed = 1;
        lvp.watch_percentage = 100.0;
      } else {
        mockVideoProgress.push({
          user_id: Number(userId),
          lesson_id: Number(lessonId),
          is_completed: 1,
          watch_percentage: 100.0,
          watched_seconds: position,
          last_position_seconds: position,
          completed_at: new Date(),
        });
      }
      return true;
    },

    async checkAndUpdateCourseCompletion(userId, courseId) {
      const courseLessons = mockLessons.filter((l) => l.course_id === Number(courseId) && l.is_published);
      const totalLessons = courseLessons.length;
      const completedCount = courseLessons.filter((l) => {
        const prog = mockLessonProgress.find((p) => p.user_id === Number(userId) && p.lesson_id === l.id);
        return prog && prog.completed === 1;
      }).length;

      const isCompleted = totalLessons > 0 && completedCount >= totalLessons;
      if (isCompleted) {
        const enr = mockEnrollments.find(
          (e) => e.user_id === Number(userId) && e.course_id === Number(courseId)
        );
        if (enr && enr.enrollment_status === 'active') {
          enr.enrollment_status = 'completed';
          enr.completed_at = new Date();
        }
      }

      return { is_completed: isCompleted, total_lessons: totalLessons, completed_lessons: completedCount };
    },

    async recordLearningActivity(data) {
      mockActivityLogs.push(data);
    },

    async getStudentCourseCurriculum(userId, courseId) {
      const mods = mockModules.filter((m) => m.course_id === Number(courseId) && m.is_published);
      const lessons = mockLessons.filter((l) => l.course_id === Number(courseId) && l.is_published);

      const curriculum = mods.map((m) => {
        const mLessons = lessons.filter((l) => l.module_id === m.id);
        return {
          id: m.id,
          title: m.title,
          description: m.description,
          display_order: m.display_order,
          lessons: mLessons.map((l) => {
            const prog = mockLessonProgress.find((p) => p.user_id === Number(userId) && p.lesson_id === l.id);
            const vprog = mockVideoProgress.find((p) => p.user_id === Number(userId) && p.lesson_id === l.id);
            return {
              id: l.id,
              title: l.title,
              lesson_type: l.lesson_type,
              duration_seconds: l.duration_seconds,
              is_preview: Boolean(l.is_preview),
              is_completed: prog ? Boolean(prog.completed) : false,
              last_position_seconds: vprog ? vprog.last_position_seconds : 0,
              watch_percentage: vprog ? Number(vprog.watch_percentage) : 0,
            };
          }),
        };
      });

      const totalLessons = lessons.length;
      const completedLessons = lessons.filter((l) => {
        const prog = mockLessonProgress.find((p) => p.user_id === Number(userId) && p.lesson_id === l.id);
        return prog && prog.completed === 1;
      }).length;

      return {
        course_id: Number(courseId),
        total_lessons: totalLessons,
        completed_lessons: completedLessons,
        progress_percentage: totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
        curriculum,
      };
    },

    async getCourseContentAnalytics(courseId) {
      const mods = mockModules.filter((m) => m.course_id === Number(courseId));
      const lessons = mockLessons.filter((l) => l.course_id === Number(courseId));
      const totalDuration = lessons.reduce((acc, l) => acc + (l.duration_seconds || 0), 0);

      return {
        course_id: Number(courseId),
        total_modules: mods.length,
        total_lessons: lessons.length,
        total_video_duration_minutes: Math.round(totalDuration / 60),
        lessons: lessons.map((l) => {
          const lProgresses = mockVideoProgress.filter((p) => p.lesson_id === l.id);
          const completions = lProgresses.filter((p) => p.is_completed).length;
          const avgPct =
            lProgresses.length > 0
              ? lProgresses.reduce((acc, p) => acc + (p.watch_percentage || 0), 0) / lProgresses.length
              : 0;
          return {
            lesson_id: l.id,
            title: l.title,
            lesson_type: l.lesson_type,
            duration_seconds: l.duration_seconds,
            unique_viewers: lProgresses.length,
            completions,
            avg_watch_percentage: Number(avgPct.toFixed(1)),
            avg_watched_seconds: 0,
          };
        }),
      };
    },

    async getLessonAnalytics(lessonId) {
      const lProgresses = mockVideoProgress.filter((p) => p.lesson_id === Number(lessonId));
      const completions = lProgresses.filter((p) => p.is_completed).length;
      const avgPct =
        lProgresses.length > 0
          ? lProgresses.reduce((acc, p) => acc + (p.watch_percentage || 0), 0) / lProgresses.length
          : 0;

      return {
        lesson_id: Number(lessonId),
        total_viewers: lProgresses.length,
        total_completions: completions,
        avg_watch_percentage: Number(avgPct.toFixed(1)),
        avg_watched_seconds: 0,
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

  // =========================================================================
  // 1. Validation Schema Unit Tests
  // =========================================================================

  describe('1. Validation Schemas', () => {
    it('1.1 should validate valid createModule payload', () => {
      const valid = createModuleSchema.parse({
        title: 'Advanced Microservices',
        description: 'Building microservices with gRPC and Kafka',
        display_order: 3,
      });
      assert.strictEqual(valid.title, 'Advanced Microservices');
      assert.strictEqual(valid.display_order, 3);
    });

    it('1.2 should reject createModule payload with title < 3 chars', () => {
      assert.throws(() => {
        createModuleSchema.parse({ title: 'AB' });
      });
    });

    it('1.3 should validate reorderModules payload array', () => {
      const valid = reorderModulesSchema.parse({ module_ids: [102, 101] });
      assert.deepStrictEqual(valid.module_ids, [102, 101]);
    });

    it('1.4 should reject empty module_ids array', () => {
      assert.throws(() => {
        reorderModulesSchema.parse({ module_ids: [] });
      });
    });

    it('1.5 should validate createLesson with defaults', () => {
      const valid = createLessonSchema.parse({
        module_id: 101,
        title: 'Async/Await Internals',
        duration_seconds: '450',
      });
      assert.strictEqual(valid.lesson_type, 'video');
      assert.strictEqual(valid.duration_seconds, 450);
      assert.strictEqual(valid.is_preview, false);
    });

    it('1.6 should reject negative duration_seconds in createLesson', () => {
      assert.throws(() => {
        createLessonSchema.parse({
          module_id: 101,
          title: 'Invalid Duration Lesson',
          duration_seconds: -10,
        });
      });
    });

    it('1.7 should validate upsertVideoMetadata with valid provider and threshold', () => {
      const valid = upsertVideoMetadataSchema.parse({
        provider: 'cloudflare_stream',
        playback_url: 'https://videodelivery.net/cf-uuid-test/manifest/video.m3u8',
        duration_seconds: 900,
        completion_threshold_percentage: 85.0,
      });
      assert.strictEqual(valid.provider, 'cloudflare_stream');
      assert.strictEqual(valid.completion_threshold_percentage, 85.0);
    });

    it('1.8 should reject invalid threshold outside 10-100%', () => {
      assert.throws(() => {
        upsertVideoMetadataSchema.parse({
          playback_url: 'https://example.com/stream.m3u8',
          duration_seconds: 500,
          completion_threshold_percentage: 5,
        });
      });
    });

    it('1.9 should validate saveVideoProgress payload', () => {
      const valid = saveVideoProgressSchema.parse({
        current_position_seconds: 120,
        interval_watched_seconds: 15,
      });
      assert.strictEqual(valid.current_position_seconds, 120);
      assert.strictEqual(valid.interval_watched_seconds, 15);
    });
  });

  // =========================================================================
  // 2. Module Management Tests
  // =========================================================================

  describe('2. Module Management', () => {
    it('2.1 should allow authorized instructor to create module', async () => {
      const mod = await createModule(10, 'instructor', 1, {
        title: 'Module 3: Database Integration',
        description: 'PostgreSQL and Prisma ORM',
      });
      assert.ok(mod);
      assert.strictEqual(mod.title, 'Module 3: Database Integration');
      assert.strictEqual(mod.course_id, 1);
    });

    it('2.2 should reject unauthorized instructor from creating module (403)', async () => {
      await assert.rejects(
        async () => {
          await createModule(99, 'instructor', 1, {
            title: 'Hacked Module',
          });
        },
        (err) => err instanceof ContentDeliveryServiceError && err.statusCode === 403
      );
    });

    it('2.3 should allow admin to create module regardless of instructor ownership', async () => {
      const mod = await createModule(999, 'admin', 1, {
        title: 'Admin Created Module',
      });
      assert.ok(mod);
      assert.strictEqual(mod.title, 'Admin Created Module');
    });

    it('2.4 should update module properties', async () => {
      const updated = await updateModule(10, 'instructor', 101, {
        title: 'Updated Node.js Fundamentals',
      });
      assert.strictEqual(updated.title, 'Updated Node.js Fundamentals');
    });

    it('2.5 should reorder modules in course', async () => {
      const res = await reorderModules(10, 'instructor', 1, [102, 101]);
      assert.strictEqual(res.reordered, true);
      const modules = await listModulesForCourse(10, 'instructor', 1, true);
      const mod102 = modules.find((m) => m.id === 102);
      const mod101 = modules.find((m) => m.id === 101);
      assert.strictEqual(mod102.display_order, 1);
      assert.strictEqual(mod101.display_order, 2);
    });

    it('2.6 should delete module', async () => {
      const res = await deleteModule(10, 'instructor', 102);
      assert.strictEqual(res.deleted, true);
    });
  });

  // =========================================================================
  // 3. Lesson Management Tests
  // =========================================================================

  describe('3. Lesson Management', () => {
    it('3.1 should allow authorized instructor to create lesson', async () => {
      const lesson = await createLesson(10, 'instructor', {
        module_id: 101,
        title: 'Streams and Buffers Masterclass',
        lesson_type: 'video',
        duration_seconds: 800,
      });
      assert.ok(lesson);
      assert.strictEqual(lesson.title, 'Streams and Buffers Masterclass');
      assert.strictEqual(lesson.duration_seconds, 800);
    });

    it('3.2 should reject unauthorized instructor from creating lesson (403)', async () => {
      await assert.rejects(
        async () => {
          await createLesson(88, 'instructor', {
            module_id: 101,
            title: 'Unauthorized Lesson',
          });
        },
        (err) => err instanceof ContentDeliveryServiceError && err.statusCode === 403
      );
    });

    it('3.3 should update lesson properties', async () => {
      const updated = await updateLesson(10, 'instructor', 1001, {
        title: 'Node.js Internals 2026 Edition',
        is_preview: true,
      });
      assert.strictEqual(updated.title, 'Node.js Internals 2026 Edition');
      assert.strictEqual(Boolean(updated.is_preview), true);
    });

    it('3.4 should reorder lessons within module', async () => {
      const res = await reorderLessons(10, 'instructor', 101, [1002, 1001]);
      assert.strictEqual(res.reordered, true);
      const lessons = await listLessonsForModule(10, 'instructor', 101, true);
      const l1002 = lessons.find((l) => l.id === 1002);
      const l1001 = lessons.find((l) => l.id === 1001);
      assert.strictEqual(l1002.display_order, 1);
      assert.strictEqual(l1001.display_order, 2);
    });

    it('3.5 should delete lesson', async () => {
      const res = await deleteLesson(10, 'instructor', 1003);
      assert.strictEqual(res.deleted, true);
    });
  });

  // =========================================================================
  // 4. Video Metadata & Multi-Provider Integration Tests
  // =========================================================================

  describe('4. Video Metadata Management', () => {
    it('4.1 should upsert video metadata and synchronize lesson duration', async () => {
      const meta = await upsertVideoMetadata(10, 'instructor', 1002, {
        provider: 'cloudflare_stream',
        playback_url: 'https://videodelivery.net/cf-stream-id/manifest/video.m3u8',
        duration_seconds: 1500,
        completion_threshold_percentage: 85.0,
      });
      assert.strictEqual(meta.provider, 'cloudflare_stream');
      assert.strictEqual(meta.duration_seconds, 1500);

      // Verify lesson duration was synced
      const lesson = await mockRepo.getLessonById(1002);
      assert.strictEqual(lesson.duration_seconds, 1500);
    });

    it('4.2 should allow enrolled student to get video metadata', async () => {
      const meta = await getVideoMetadata(100, 'student', 1001);
      assert.ok(meta);
      assert.strictEqual(meta.provider, 'youtube');
      assert.strictEqual(meta.playback_url, 'https://www.youtube.com/watch?v=abc123xyz');
    });

    it('4.3 should allow preview lesson video metadata even without enrollment', async () => {
      // User 999 is not enrolled, but lesson 1001 is_preview: 1
      const meta = await getVideoMetadata(999, 'student', 1001);
      assert.ok(meta);
      assert.strictEqual(meta.provider, 'youtube');
    });

    it('4.4 should reject non-preview lesson video metadata for unenrolled student (403)', async () => {
      // Lesson 1002 is not preview, user 999 is not enrolled
      await assert.rejects(
        async () => {
          await getVideoMetadata(999, 'student', 1002);
        },
        (err) => err instanceof ContentDeliveryServiceError && err.statusCode === 403
      );
    });
  });

  // =========================================================================
  // 5. Lesson Content Blocks Tests
  // =========================================================================

  describe('5. Lesson Content Blocks', () => {
    it('5.1 should add content block to lesson', async () => {
      const block = await createLessonContent(10, 'instructor', 1001, {
        content_type: 'code',
        title: 'Cluster Mode Example Script',
        body: 'const cluster = require("cluster");',
        is_required: true,
      });
      assert.ok(block);
      assert.strictEqual(block.title, 'Cluster Mode Example Script');
      assert.strictEqual(block.content_type, 'code');
    });

    it('5.2 should update content block', async () => {
      const updated = await updateLessonContent(10, 'instructor', 501, {
        title: 'Updated Diagram Notes',
      });
      assert.strictEqual(updated.title, 'Updated Diagram Notes');
    });

    it('5.3 should delete content block', async () => {
      const res = await deleteLessonContent(10, 'instructor', 501);
      assert.strictEqual(res.deleted, true);
    });

    it('5.4 should list content blocks for enrolled student', async () => {
      const contents = await listLessonContents(100, 'student', 1001);
      assert.ok(Array.isArray(contents));
      assert.strictEqual(contents.length, 1);
    });
  });

  // =========================================================================
  // 6. Downloadable Resources & Security Tests
  // =========================================================================

  describe('6. Downloadable Resources & Path Traversal Security', () => {
    it('6.1 should allow instructor to attach resource to lesson', async () => {
      const res = await createResource(10, 'instructor', 1001, {
        title: 'Cheat Sheet PDF',
        resource_type: 'pdf',
        file_name: 'cheatsheet.pdf',
        file_path: 'materials/cheatsheet.pdf',
        file_size_bytes: 10240,
        mime_type: 'application/pdf',
        is_downloadable: true,
      });
      assert.ok(res);
      assert.strictEqual(res.title, 'Cheat Sheet PDF');
    });

    it('6.2 should return redirect for external URL resource', async () => {
      const download = await getSecureResourceDownload(100, 'student', 1001, 702);
      assert.strictEqual(download.type, 'redirect');
      assert.strictEqual(download.url, 'https://nodejs.org/docs');
    });

    it('6.3 should return file object for valid uploaded resource', async () => {
      const download = await getSecureResourceDownload(100, 'student', 1001, 701);
      assert.strictEqual(download.type, 'file');
      assert.strictEqual(download.fileName, 'lecture-01.pdf');
      assert.ok(download.filePath.includes('lecture-01.pdf'));
    });

    it('6.4 should reject unenrolled student from downloading resource (403)', async () => {
      await assert.rejects(
        async () => {
          await getSecureResourceDownload(999, 'student', 1002, 701);
        },
        (err) => err instanceof ContentDeliveryServiceError && err.statusCode === 403
      );
    });

    it('6.5 should block path traversal attempt in file_path with 400 error', async () => {
      // Inject malicious path into mock resource
      mockResources.push({
        id: 799,
        lesson_id: 1001,
        title: 'Malicious Path',
        file_name: 'hack.txt',
        file_path: '../../etc/passwd',
        is_downloadable: 1,
      });

      await assert.rejects(
        async () => {
          await getSecureResourceDownload(100, 'student', 1001, 799);
        },
        (err) =>
          err instanceof ContentDeliveryServiceError &&
          err.statusCode === 400 &&
          err.message.includes('traversal')
      );
    });

    it('6.6 should reject download when resource is marked not downloadable (403)', async () => {
      mockResources.push({
        id: 798,
        lesson_id: 1001,
        title: 'Restricted Resource',
        file_name: 'internal.pdf',
        file_path: 'materials/internal.pdf',
        is_downloadable: 0,
      });

      await assert.rejects(
        async () => {
          await getSecureResourceDownload(100, 'student', 1001, 798);
        },
        (err) =>
          err instanceof ContentDeliveryServiceError &&
          err.statusCode === 403 &&
          err.message.includes('not permitted')
      );
    });
  });

  // =========================================================================
  // 7. Video Playback Heartbeat & Anti-Cheat Progress Tests
  // =========================================================================

  describe('7. Video Playback Progress & Anti-Cheat Tracking', () => {
    it('7.1 should record initial playback progress heartbeat', async () => {
      // Lesson 1001 duration = 600 seconds
      const prog = await saveVideoProgress(100, 'student', 1001, {
        current_position_seconds: 30,
        interval_watched_seconds: 30,
      });

      assert.strictEqual(prog.lesson_id, 1001);
      assert.strictEqual(prog.last_position_seconds, 30);
      assert.strictEqual(prog.watched_seconds, 30);
      assert.strictEqual(prog.watch_percentage, 5.0); // (30 / 600) * 100 = 5%
      assert.strictEqual(prog.is_completed, false);
    });

    it('7.2 should prevent forward-seeking cheat (watched_seconds only increments by interval)', async () => {
      // User seeks ahead to second 500, but interval reported is only 10s
      await saveVideoProgress(100, 'student', 1001, {
        current_position_seconds: 50,
        interval_watched_seconds: 50,
      });

      const prog = await saveVideoProgress(100, 'student', 1001, {
        current_position_seconds: 500, // Skipped to 500
        interval_watched_seconds: 10,  // Only actually watched 10s
      });

      assert.strictEqual(prog.last_position_seconds, 500);
      assert.strictEqual(prog.watched_seconds, 60); // 50 + 10 = 60s
      assert.strictEqual(prog.watch_percentage, 10.0); // 60 / 600 = 10%
      assert.strictEqual(prog.is_completed, false);
    });

    it('7.3 should clamp current_position to video duration', async () => {
      // Lesson 1001 duration is 600 seconds
      const prog = await saveVideoProgress(100, 'student', 1001, {
        current_position_seconds: 9999, // Out of bounds
        interval_watched_seconds: 20,
      });

      assert.strictEqual(prog.last_position_seconds, 600);
    });

    it('7.4 should automatically complete lesson when reaching completion threshold (80%)', async () => {
      // Lesson 1001 duration is 600s; 80% threshold = 480 seconds
      const prog = await saveVideoProgress(100, 'student', 1001, {
        current_position_seconds: 480,
        interval_watched_seconds: 485,
      });

      assert.strictEqual(prog.is_completed, true);
      assert.ok(prog.completed_at);
      assert.ok(prog.watch_percentage >= 80.0);

      // Verify Phase 6 bridge: lesson_progress marked completed
      const phase6Prog = mockLessonProgress.find(
        (p) => p.user_id === 100 && p.lesson_id === 1001
      );
      assert.ok(phase6Prog);
      assert.strictEqual(phase6Prog.completed, 1);

      // Verify activity log was recorded
      assert.ok(mockActivityLogs.some((l) => l.action === 'video_lesson_completed'));
    });

    it('7.5 should explicitly complete article/document lesson via completeLesson', async () => {
      const res = await completeLesson(100, 'student', 1003);
      assert.strictEqual(res.completed, true);

      // Verify Phase 6 progress updated
      const lp = mockLessonProgress.find((p) => p.user_id === 100 && p.lesson_id === 1003);
      assert.ok(lp);
      assert.strictEqual(lp.completed, 1);
    });
  });

  // =========================================================================
  // 8. Course Completion & Phase 8 Certification Bridge Tests
  // =========================================================================

  describe('8. Course Completion Integration', () => {
    it('8.1 should transition enrollment to completed when all lessons are finished', async () => {
      // Course 1 has 3 published lessons: 1001, 1002, 1003
      // Complete lesson 1001
      await completeLesson(100, 'student', 1001);
      let enr = mockEnrollments.find((e) => e.user_id === 100 && e.course_id === 1);
      assert.strictEqual(enr.enrollment_status, 'active');

      // Complete lesson 1002
      await completeLesson(100, 'student', 1002);
      assert.strictEqual(enr.enrollment_status, 'active');

      // Complete lesson 1003 (final lesson)
      const res = await completeLesson(100, 'student', 1003);
      assert.strictEqual(res.course_completion.is_completed, true);
      assert.strictEqual(res.course_completion.completed_lessons, 3);

      // Enrollment should now be transitioned to 'completed'
      assert.strictEqual(enr.enrollment_status, 'completed');
      assert.ok(enr.completed_at);
    });
  });

  // =========================================================================
  // 9. Curriculum Delivery & Lesson Details Tests
  // =========================================================================

  describe('9. Curriculum Delivery & Lesson Details', () => {
    it('9.1 should return structured curriculum for enrolled student', async () => {
      const curriculum = await getStudentCourseCurriculum(100, 'student', 1);
      assert.strictEqual(curriculum.course_id, 1);
      assert.strictEqual(curriculum.total_lessons, 3);
      assert.ok(Array.isArray(curriculum.curriculum));
      assert.strictEqual(curriculum.curriculum.length, 2); // 2 modules
      assert.ok(curriculum.curriculum[0].lessons.length > 0);
    });

    it('9.2 should reject unenrolled student from retrieving curriculum (403)', async () => {
      await assert.rejects(
        async () => {
          await getStudentCourseCurriculum(999, 'student', 1);
        },
        (err) => err instanceof ContentDeliveryServiceError && err.statusCode === 403
      );
    });

    it('9.3 should return composite lesson details with video metadata, contents, and resources', async () => {
      const details = await getLessonDetails(100, 'student', 1001);
      assert.strictEqual(details.lesson_id, 1001);
      assert.strictEqual(details.title, 'Node.js Architecture Overview');
      assert.ok(details.video_metadata);
      assert.strictEqual(details.video_metadata.provider, 'youtube');
      assert.ok(Array.isArray(details.contents));
      assert.ok(Array.isArray(details.resources));
    });
  });

  // =========================================================================
  // 10. Content & Video Analytics Tests
  // =========================================================================

  describe('10. Content Analytics', () => {
    it('10.1 should return course-level content analytics for instructor', async () => {
      const analytics = await getCourseContentAnalytics(10, 'instructor', 1);
      assert.strictEqual(analytics.course_id, 1);
      assert.strictEqual(analytics.total_modules, 2);
      assert.strictEqual(analytics.total_lessons, 3);
      assert.strictEqual(analytics.total_video_duration_minutes, 35); // (600+1200+300)/60 = 35 mins
    });

    it('10.2 should return lesson-level video analytics', async () => {
      // Simulate progress for 2 users on lesson 1001
      await saveVideoProgress(100, 'student', 1001, {
        current_position_seconds: 490,
        interval_watched_seconds: 490,
      });

      const analytics = await getLessonAnalytics(10, 'instructor', 1001);
      assert.strictEqual(analytics.lesson_id, 1001);
      assert.strictEqual(analytics.total_viewers, 1);
      assert.strictEqual(analytics.total_completions, 1);
    });
  });

  // =========================================================================
  // 11. Controller Handlers Smoke Tests
  // =========================================================================

  describe('11. Controller Smoke Tests', () => {
    function createMockRes() {
      return {
        statusCode: 200,
        body: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          this.body = data;
          return this;
        },
        redirect(url) {
          this.redirectUrl = url;
          return this;
        },
        download(filePath, fileName) {
          this.downloadPath = filePath;
          this.downloadName = fileName;
          return this;
        },
      };
    }

    it('11.1 should create module via controller', async () => {
      const req = {
        user: { id: 10, role: 'instructor' },
        params: { courseId: '1' },
        body: { title: 'Controller Test Module' },
      };
      const res = createMockRes();
      await controller.createModule(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.title, 'Controller Test Module');
    });

    it('11.2 should create lesson via controller', async () => {
      const req = {
        user: { id: 10, role: 'instructor' },
        body: {
          module_id: 101,
          title: 'Controller Test Lesson',
          duration_seconds: 400,
        },
      };
      const res = createMockRes();
      await controller.createLesson(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.title, 'Controller Test Lesson');
    });

    it('11.3 should save video progress via controller', async () => {
      const req = {
        user: { id: 100, role: 'student' },
        params: { lessonId: '1001' },
        body: {
          current_position_seconds: 150,
          interval_watched_seconds: 20,
        },
        ip: '127.0.0.1',
      };
      const res = createMockRes();
      await controller.saveVideoProgress(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.lesson_id, 1001);
    });

    it('11.4 should redirect for external resource download via controller', async () => {
      const req = {
        user: { id: 100, role: 'student' },
        params: { lessonId: '1001', resourceId: '702' },
      };
      const res = createMockRes();
      await controller.downloadResource(req, res, (err) => {
        if (err) throw err;
      });

      assert.strictEqual(res.redirectUrl, 'https://nodejs.org/docs');
    });
  });
});
