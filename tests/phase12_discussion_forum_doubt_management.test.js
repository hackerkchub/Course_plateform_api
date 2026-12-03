import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setMockPool, closePool } from '../src/config/db.js';
import {
  threadIdParamSchema,
  replyIdParamSchema,
  createThreadSchema,
  updateThreadSchema,
  createReplySchema,
  updateReplySchema,
  acceptAnswerSchema,
  reportSchema,
  discussionListQuerySchema,
} from '../src/modules/discussions/discussion.validation.js';
import {
  createThread,
  getThreadDetails,
  listThreads,
  updateThread,
  deleteThread,
  pinThread,
  updateThreadStatus,
  createReply,
  updateReply,
  deleteReply,
  acceptAnswer,
  reopenThread,
  toggleThreadUpvote,
  toggleReplyUpvote,
  reportContent,
  moderateThread,
  moderateReply,
  listReports,
  reviewReport,
  getCourseDiscussionAnalytics,
  getInstructorDiscussionAnalytics,
  getStudentDiscussionAnalytics,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/discussions/discussion.service.js';
import * as controller from '../src/modules/discussions/discussion.controller.js';

describe('Phase 12: Discussion Forum & Doubt Management Test Suite', () => {

  // Mock Fixtures
  let mockThreads = [];
  let mockReplies = [];
  let mockReports = [];
  let mockUpvotes = [];
  let mockCourses = [];
  let mockLessons = [];
  let mockAssignments = [];
  let mockEnrollments = [];

  function resetMockState() {
    mockThreads = [];
    mockReplies = [];
    mockReports = [];
    mockUpvotes = [];

    // Course 1: Owned by Instructor 50 (published)
    // Course 2: Owned by Instructor 60 (published)
    // Course 3: Owned by Instructor 70 (draft/unpublished)
    mockCourses = [
      { id: 1, title: 'Full Stack JavaScript Mastery', is_published: 1, status: 'published', instructor_id: 50 },
      { id: 2, title: 'Python for Data Science', is_published: 1, status: 'published', instructor_id: 60 },
      { id: 3, title: 'Unpublished Go Deep Dive', is_published: 0, status: 'draft', instructor_id: 70 },
    ];

    // Lessons
    // Lesson 10 & 11 belong to Course 1
    // Lesson 20 belongs to Course 2
    mockLessons = [
      { id: 10, course_id: 1, title: 'Event Loop & Promises' },
      { id: 11, course_id: 1, title: 'Express Middleware Internals' },
      { id: 20, course_id: 2, title: 'Pandas DataFrames' },
    ];

    // Assignments
    // Assignment 100 belongs to Course 1
    // Assignment 200 belongs to Course 2
    mockAssignments = [
      { id: 100, course_id: 1, title: 'Full Stack Capstone' },
      { id: 200, course_id: 2, title: 'Data Cleaning Script' },
    ];

    // Enrollments:
    // Student 100 enrolled in Course 1 (active) & Course 2 (active)
    // Student 200 enrolled in Course 1 (cancelled)
    // Student 300 enrolled in Course 2 (active)
    mockEnrollments = [
      { user_id: 100, course_id: 1, enrollment_status: 'active', access_expires_at: null },
      { user_id: 100, course_id: 2, enrollment_status: 'active', access_expires_at: null },
      { user_id: 200, course_id: 1, enrollment_status: 'cancelled', access_expires_at: null },
      { user_id: 300, course_id: 2, enrollment_status: 'active', access_expires_at: null },
    ];

    // Pre-populate some threads
    mockThreads = [
      {
        id: 1,
        course_id: 1,
        module_id: 101,
        lesson_id: 10,
        assignment_id: null,
        user_id: 100,
        thread_type: 'doubt',
        title: 'How does microtask queue prioritize promises in Node.js?',
        body: 'I am observing that process.nextTick runs before Promise.then callbacks. Can someone explain the exact phase order?',
        tags: ['javascript', 'event-loop', 'async'],
        status: 'open',
        is_pinned: 0,
        is_locked: 0,
        view_count: 5,
        reply_count: 0,
        upvote_count: 2,
        accepted_reply_id: null,
        moderation_status: 'approved',
        moderated_by: null,
        moderation_reason: null,
        created_at: new Date(Date.now() - 3600000).toISOString(),
        updated_at: new Date(Date.now() - 3600000).toISOString(),
        deleted_at: null,
        creator_name: 'Alice Student',
        creator_role: 'student',
        course_title: 'Full Stack JavaScript Mastery',
        lesson_title: 'Event Loop & Promises',
        assignment_title: null,
      },
      {
        id: 2,
        course_id: 1,
        module_id: null,
        lesson_id: null,
        assignment_id: 100,
        user_id: 100,
        thread_type: 'assignment',
        title: 'Capstone rubric question on JWT tokens',
        body: 'Should we store JWT in cookies or authorization headers for the capstone submission?',
        tags: ['capstone', 'security'],
        status: 'open',
        is_pinned: 0,
        is_locked: 0,
        view_count: 10,
        reply_count: 1,
        upvote_count: 1,
        accepted_reply_id: null,
        moderation_status: 'approved',
        moderated_by: null,
        created_at: new Date(Date.now() - 7200000).toISOString(),
        updated_at: new Date(Date.now() - 7200000).toISOString(),
        deleted_at: null,
        creator_name: 'Alice Student',
        creator_role: 'student',
        course_title: 'Full Stack JavaScript Mastery',
        lesson_title: null,
        assignment_title: 'Full Stack Capstone',
      },
    ];

    mockReplies = [
      {
        id: 1,
        thread_id: 2,
        user_id: 100,
        body: 'Following up, I saw the instructions say HTTP-only cookies are preferred.',
        is_instructor_reply: 0,
        is_accepted_answer: 0,
        upvote_count: 0,
        moderation_status: 'approved',
        created_at: new Date(Date.now() - 3600000).toISOString(),
        updated_at: new Date(Date.now() - 3600000).toISOString(),
        deleted_at: null,
        author_name: 'Alice Student',
        author_role: 'student',
      },
    ];
  }

  // Mock Repository Implementation
  const mockRepo = {
    isInstructorAuthorizedForCourse: async (userId, userRole, courseId) => {
      if (['admin', 'super_admin'].includes(userRole)) return true;
      const course = mockCourses.find((c) => c.id === Number(courseId));
      return !!(course && course.instructor_id === Number(userId));
    },

    isStudentEnrolledInCourse: async (userId, courseId) => {
      const enrollment = mockEnrollments.find(
        (e) => e.user_id === Number(userId) && e.course_id === Number(courseId)
      );
      if (!enrollment) return { enrolled: false, reason: 'not_enrolled' };
      if (enrollment.enrollment_status === 'cancelled') return { enrolled: false, reason: 'cancelled' };
      return { enrolled: true, status: enrollment.enrollment_status };
    },

    isCoursePublished: async (courseId) => {
      const course = mockCourses.find((c) => c.id === Number(courseId));
      if (!course) return { exists: false, published: false };
      return { exists: true, published: course.is_published === 1, title: course.title };
    },

    isLessonInCourse: async (lessonId, courseId) => {
      const lesson = mockLessons.find(
        (l) => l.id === Number(lessonId) && l.course_id === Number(courseId)
      );
      return !!lesson;
    },

    isAssignmentInCourse: async (assignmentId, courseId) => {
      const assignment = mockAssignments.find(
        (a) => a.id === Number(assignmentId) && a.course_id === Number(courseId)
      );
      return !!assignment;
    },

    getInstructorAssignedCourseIds: async (instructorId) => {
      return mockCourses
        .filter((c) => c.instructor_id === Number(instructorId))
        .map((c) => c.id);
    },

    getStudentEnrolledCourseIds: async (studentId) => {
      return mockEnrollments
        .filter((e) => e.user_id === Number(studentId) && e.enrollment_status === 'active')
        .map((e) => e.course_id);
    },

    createThread: async (threadData) => {
      const id = mockThreads.length + 1;
      const course = mockCourses.find((c) => c.id === Number(threadData.course_id));
      const newThread = {
        id,
        course_id: Number(threadData.course_id),
        module_id: threadData.module_id || null,
        lesson_id: threadData.lesson_id || null,
        assignment_id: threadData.assignment_id || null,
        user_id: Number(threadData.user_id),
        thread_type: threadData.thread_type || 'doubt',
        title: threadData.title,
        body: threadData.body,
        tags: threadData.tags || [],
        status: threadData.status || 'open',
        is_pinned: threadData.is_pinned ? 1 : 0,
        is_locked: threadData.is_locked ? 1 : 0,
        view_count: 0,
        reply_count: 0,
        upvote_count: 0,
        accepted_reply_id: null,
        moderation_status: 'approved',
        moderated_by: null,
        moderation_reason: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
        creator_name: 'Test User',
        creator_role: 'student',
        course_title: course ? course.title : 'Course',
      };
      mockThreads.push(newThread);
      return id;
    },

    getThreadById: async (threadId) => {
      const t = mockThreads.find((x) => x.id === Number(threadId) && !x.deleted_at);
      return t ? { ...t } : null;
    },

    updateThread: async (threadId, updates) => {
      const idx = mockThreads.findIndex((x) => x.id === Number(threadId) && !x.deleted_at);
      if (idx === -1) return false;
      mockThreads[idx] = {
        ...mockThreads[idx],
        ...updates,
        updated_at: new Date().toISOString(),
      };
      return true;
    },

    softDeleteThread: async (threadId) => {
      const t = mockThreads.find((x) => x.id === Number(threadId) && !x.deleted_at);
      if (!t) return false;
      t.deleted_at = new Date().toISOString();
      return true;
    },

    incrementViewCount: async (threadId) => {
      const t = mockThreads.find((x) => x.id === Number(threadId) && !x.deleted_at);
      if (t) t.view_count += 1;
    },

    listThreads: async (filters = {}) => {
      let result = mockThreads.filter((t) => !t.deleted_at);

      if (filters.course_id) {
        result = result.filter((t) => t.course_id === Number(filters.course_id));
      } else if (filters.course_ids && filters.course_ids.length > 0) {
        result = result.filter((t) => filters.course_ids.includes(t.course_id));
      }

      if (filters.lesson_id) {
        result = result.filter((t) => t.lesson_id === Number(filters.lesson_id));
      }
      if (filters.assignment_id) {
        result = result.filter((t) => t.assignment_id === Number(filters.assignment_id));
      }
      if (filters.thread_type && filters.thread_type !== 'all') {
        result = result.filter((t) => t.thread_type === filters.thread_type);
      }
      if (filters.status && filters.status !== 'all') {
        result = result.filter((t) => t.status === filters.status);
      }
      if (filters.unanswered_only) {
        result = result.filter((t) => t.reply_count === 0);
      }
      if (filters.user_id) {
        result = result.filter((t) => t.user_id === Number(filters.user_id));
      }
      if (filters.exclude_hidden) {
        result = result.filter((t) => t.moderation_status !== 'hidden');
      }
      if (filters.search) {
        const q = filters.search.toLowerCase();
        result = result.filter((t) => t.title.toLowerCase().includes(q) || t.body.toLowerCase().includes(q));
      }
      if (filters.tag) {
        result = result.filter((t) => t.tags && t.tags.includes(filters.tag));
      }

      // Sort
      result.sort((a, b) => b.is_pinned - a.is_pinned);
      return result;
    },

    countThreads: async (filters = {}) => {
      const list = await mockRepo.listThreads(filters);
      return list.length;
    },

    createReply: async (replyData) => {
      const id = mockReplies.length + 1;
      const newReply = {
        id,
        thread_id: Number(replyData.thread_id),
        user_id: Number(replyData.user_id),
        body: replyData.body,
        is_instructor_reply: replyData.is_instructor_reply ? 1 : 0,
        is_accepted_answer: 0,
        upvote_count: 0,
        moderation_status: 'approved',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
        author_name: replyData.is_instructor_reply ? 'Instructor Bob' : 'Student Alice',
        author_role: replyData.is_instructor_reply ? 'instructor' : 'student',
      };
      mockReplies.push(newReply);

      const thread = mockThreads.find((t) => t.id === Number(replyData.thread_id));
      if (thread) {
        thread.reply_count += 1;
        thread.updated_at = new Date().toISOString();
      }
      return id;
    },

    getReplyById: async (replyId) => {
      const r = mockReplies.find((x) => x.id === Number(replyId) && !x.deleted_at);
      return r ? { ...r } : null;
    },

    listRepliesForThread: async (threadId, options = {}) => {
      return mockReplies.filter(
        (r) =>
          r.thread_id === Number(threadId) &&
          !r.deleted_at &&
          (!options.exclude_hidden || r.moderation_status !== 'hidden')
      );
    },

    updateReply: async (replyId, updates) => {
      const idx = mockReplies.findIndex((x) => x.id === Number(replyId) && !x.deleted_at);
      if (idx === -1) return false;
      mockReplies[idx] = {
        ...mockReplies[idx],
        ...updates,
        updated_at: new Date().toISOString(),
      };
      return true;
    },

    softDeleteReply: async (replyId, threadId) => {
      const r = mockReplies.find((x) => x.id === Number(replyId) && !x.deleted_at);
      if (!r) return false;
      r.deleted_at = new Date().toISOString();

      const thread = mockThreads.find((t) => t.id === Number(threadId));
      if (thread) {
        thread.reply_count = Math.max(0, thread.reply_count - 1);
        if (thread.accepted_reply_id === Number(replyId)) {
          thread.accepted_reply_id = null;
        }
      }
      return true;
    },

    setAcceptedAnswer: async (threadId, replyId) => {
      mockReplies.forEach((r) => {
        if (r.thread_id === Number(threadId)) r.is_accepted_answer = 0;
      });
      const target = mockReplies.find((r) => r.id === Number(replyId));
      if (target) target.is_accepted_answer = 1;

      const thread = mockThreads.find((t) => t.id === Number(threadId));
      if (thread) {
        thread.accepted_reply_id = Number(replyId);
        thread.status = 'resolved';
        thread.updated_at = new Date().toISOString();
      }
      return true;
    },

    clearAcceptedAnswer: async (threadId, newStatus = 'reopened') => {
      mockReplies.forEach((r) => {
        if (r.thread_id === Number(threadId)) r.is_accepted_answer = 0;
      });
      const thread = mockThreads.find((t) => t.id === Number(threadId));
      if (thread) {
        thread.accepted_reply_id = null;
        thread.status = newStatus;
        thread.updated_at = new Date().toISOString();
      }
      return true;
    },

    toggleThreadUpvote: async (userId, threadId) => {
      const idx = mockUpvotes.findIndex(
        (u) => u.user_id === Number(userId) && u.thread_id === Number(threadId)
      );
      const thread = mockThreads.find((t) => t.id === Number(threadId));
      if (idx !== -1) {
        mockUpvotes.splice(idx, 1);
        if (thread) thread.upvote_count = Math.max(0, thread.upvote_count - 1);
        return { upvoted: false };
      } else {
        mockUpvotes.push({ user_id: Number(userId), thread_id: Number(threadId) });
        if (thread) thread.upvote_count += 1;
        return { upvoted: true };
      }
    },

    toggleReplyUpvote: async (userId, replyId) => {
      const idx = mockUpvotes.findIndex(
        (u) => u.user_id === Number(userId) && u.reply_id === Number(replyId)
      );
      const reply = mockReplies.find((r) => r.id === Number(replyId));
      if (idx !== -1) {
        mockUpvotes.splice(idx, 1);
        if (reply) reply.upvote_count = Math.max(0, reply.upvote_count - 1);
        return { upvoted: false };
      } else {
        mockUpvotes.push({ user_id: Number(userId), reply_id: Number(replyId) });
        if (reply) reply.upvote_count += 1;
        return { upvoted: true };
      }
    },

    createReport: async (reportData) => {
      const id = mockReports.length + 1;
      mockReports.push({
        id,
        reporter_id: Number(reportData.reporter_id),
        thread_id: reportData.thread_id ? Number(reportData.thread_id) : null,
        reply_id: reportData.reply_id ? Number(reportData.reply_id) : null,
        reason: reportData.reason,
        details: reportData.details || null,
        status: 'pending',
        created_at: new Date().toISOString(),
      });
      return id;
    },

    getExistingReport: async (reporterId, threadId, replyId) => {
      return (
        mockReports.find(
          (r) =>
            r.reporter_id === Number(reporterId) &&
            ((threadId && r.thread_id === Number(threadId)) ||
              (replyId && r.reply_id === Number(replyId)))
        ) || null
      );
    },

    listReports: async (filters = {}) => {
      let result = [...mockReports];
      if (filters.status && filters.status !== 'all') {
        result = result.filter((r) => r.status === filters.status);
      }
      return result;
    },

    countReports: async (filters = {}) => {
      const list = await mockRepo.listReports(filters);
      return list.length;
    },

    getReportById: async (reportId) => {
      return mockReports.find((r) => r.id === Number(reportId)) || null;
    },

    updateReportStatus: async (reportId, status, reviewedBy, notes) => {
      const r = mockReports.find((x) => x.id === Number(reportId));
      if (!r) return false;
      r.status = status;
      r.reviewed_by = Number(reviewedBy);
      r.review_notes = notes;
      return true;
    },

    moderateThread: async (threadId, status, moderatedBy, reason) => {
      const t = mockThreads.find((x) => x.id === Number(threadId));
      if (!t) return false;
      t.moderation_status = status;
      t.moderated_by = Number(moderatedBy);
      t.moderation_reason = reason;
      return true;
    },

    moderateReply: async (replyId, status, moderatedBy, reason) => {
      const r = mockReplies.find((x) => x.id === Number(replyId));
      if (!r) return false;
      r.moderation_status = status;
      r.moderated_by = Number(moderatedBy);
      r.moderation_reason = reason;
      return true;
    },

    getCourseDiscussionAnalytics: async (courseId) => {
      const threads = mockThreads.filter(
        (t) => t.course_id === Number(courseId) && !t.deleted_at
      );
      const total = threads.length;
      const open = threads.filter((t) => t.status === 'open').length;
      const answered = threads.filter((t) => t.status === 'answered').length;
      const resolved = threads.filter((t) => t.status === 'resolved').length;
      const closed = threads.filter((t) => t.status === 'closed').length;
      const unanswered = threads.filter((t) => t.reply_count === 0).length;
      const totalReplies = threads.reduce((acc, t) => acc + t.reply_count, 0);

      return {
        course_id: Number(courseId),
        total_threads: total,
        open_threads: open,
        answered_threads: answered,
        resolved_threads: resolved,
        closed_threads: closed,
        unanswered_threads: unanswered,
        total_replies: totalReplies,
        resolution_rate_percentage: total > 0 ? Number(((resolved / total) * 100).toFixed(2)) : 0,
      };
    },

    getInstructorDiscussionAnalytics: async (instructorId, assignedIds = []) => {
      const threads = mockThreads.filter(
        (t) => assignedIds.includes(t.course_id) && !t.deleted_at
      );
      const instructorReplies = mockReplies.filter(
        (r) => r.user_id === Number(instructorId) && r.is_instructor_reply === 1
      ).length;

      return {
        instructor_id: Number(instructorId),
        assigned_course_count: assignedIds.length,
        total_threads_in_courses: threads.length,
        unanswered_threads: threads.filter((t) => t.reply_count === 0).length,
        resolved_threads_count: threads.filter((t) => t.status === 'resolved').length,
        instructor_replies_count: instructorReplies,
      };
    },

    getStudentDiscussionAnalytics: async (studentId) => {
      const threads = mockThreads.filter(
        (t) => t.user_id === Number(studentId) && !t.deleted_at
      );
      const replies = mockReplies.filter(
        (r) => r.user_id === Number(studentId) && !r.deleted_at
      );

      return {
        student_id: Number(studentId),
        threads_created: threads.length,
        doubts_resolved: threads.filter((t) => t.status === 'resolved').length,
        upvotes_received: threads.reduce((acc, t) => acc + t.upvote_count, 0),
        replies_count: replies.length,
        accepted_answers_count: replies.filter((r) => r.is_accepted_answer === 1).length,
      };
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

  // ---------------------------------------------------------------------------
  // 1. Zod Validation Schemas
  // ---------------------------------------------------------------------------
  describe('1. Zod Validation Schemas (discussion.validation.js)', () => {
    it('1.1 createThreadSchema validates required fields and sensible defaults', () => {
      const valid = createThreadSchema.parse({
        course_id: 1,
        title: 'How to handle unhandled rejections?',
        body: 'When working with async await in Node 18, unhandled rejections crash the process.',
        tags: ['async', 'nodejs'],
      });
      assert.equal(valid.course_id, 1);
      assert.equal(valid.thread_type, 'doubt');
      assert.equal(valid.tags.length, 2);
    });

    it('1.2 createThreadSchema rejects invalid thread_type or short titles/bodies', () => {
      assert.throws(
        () =>
          createThreadSchema.parse({
            course_id: 1,
            thread_type: 'invalid_type',
            title: 'Hi',
            body: 'Short',
          }),
        /Title must be at least 3 characters/
      );
    });

    it('1.3 createReplySchema validates body length constraints', () => {
      const valid = createReplySchema.parse({ body: 'You can use process.on("unhandledRejection")' });
      assert.ok(valid.body);

      assert.throws(() => createReplySchema.parse({ body: 'a' }), /Reply body must be at least 2 characters/);
    });

    it('1.4 acceptAnswerSchema requires a positive integer reply_id', () => {
      const valid = acceptAnswerSchema.parse({ reply_id: '42' });
      assert.equal(valid.reply_id, 42);

      assert.throws(() => acceptAnswerSchema.parse({ reply_id: -5 }), /reply_id must be a positive integer/);
    });

    it('1.5 reportSchema validates report reasons and rejects unknown categories', () => {
      const valid = reportSchema.parse({ reason: 'spam', details: 'Automated spam message' });
      assert.equal(valid.reason, 'spam');

      assert.throws(() => reportSchema.parse({ reason: 'hate_speech' }), /Invalid enum value/);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Thread Creation & Access Isolation
  // ---------------------------------------------------------------------------
  describe('2. Thread Creation & Access Isolation', () => {
    it('2.1 enrolled student can create a doubt thread in their course', async () => {
      const thread = await createThread(100, 'student', {
        course_id: 1,
        lesson_id: 10,
        title: 'Understanding V8 microtask checkpoint',
        body: 'Can someone explain when the microtask checkpoint runs during async await?',
        tags: ['v8', 'promises'],
      });

      assert.ok(thread);
      assert.equal(thread.course_id, 1);
      assert.equal(thread.status, 'open');
      assert.equal(thread.view_count, 0);
      assert.equal(thread.reply_count, 0);
    });

    it('2.2 blocks non-enrolled student from creating a thread (403)', async () => {
      await assert.rejects(
        () =>
          createThread(300, 'student', {
            course_id: 1, // Student 300 only enrolled in Course 2
            title: 'Attempting cross-course question',
            body: 'Will this unauthorized thread be rejected by the security layer?',
          }),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /actively enrolled/);
          return true;
        }
      );
    });

    it('2.3 blocks student with cancelled enrollment from creating a thread (403)', async () => {
      await assert.rejects(
        () =>
          createThread(200, 'student', {
            course_id: 1, // Student 200 has cancelled enrollment
            title: 'Cancelled student question',
            body: 'Should be rejected due to cancelled enrollment status.',
          }),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /cancelled/);
          return true;
        }
      );
    });

    it('2.4 blocks student from creating thread in unpublished draft course (403)', async () => {
      await assert.rejects(
        () =>
          createThread(100, 'student', {
            course_id: 3, // Course 3 is draft/unpublished
            title: 'Draft course question',
            body: 'Should be rejected because course is unpublished.',
          }),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /not published/);
          return true;
        }
      );
    });

    it('2.5 validates that lesson_id belongs to the specified course; rejects cross-course lesson (400)', async () => {
      await assert.rejects(
        () =>
          createThread(100, 'student', {
            course_id: 1,
            lesson_id: 20, // Lesson 20 belongs to Course 2!
            title: 'Mismatched lesson question',
            body: 'Lesson 20 belongs to Python Data Science, not JS Mastery.',
          }),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Lesson does not belong to this course/);
          return true;
        }
      );
    });

    it('2.6 validates that assignment_id belongs to the specified course; rejects cross-course assignment (400)', async () => {
      await assert.rejects(
        () =>
          createThread(100, 'student', {
            course_id: 1,
            assignment_id: 200, // Assignment 200 belongs to Course 2!
            title: 'Mismatched assignment question',
            body: 'Assignment 200 belongs to Course 2.',
          }),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Assignment does not belong to this course/);
          return true;
        }
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Thread Details, Discovery & Filtering
  // ---------------------------------------------------------------------------
  describe('3. Thread Details, Discovery & Filtering', () => {
    it('3.1 retrieves thread details, increments view count, and loads replies', async () => {
      const details = await getThreadDetails(1, 100, 'student');
      assert.ok(details.thread);
      assert.equal(details.thread.id, 1);
      assert.equal(details.thread.view_count, 6); // 5 + 1
      assert.ok(Array.isArray(details.replies));
    });

    it('3.2 lists threads scoped to student enrolled courses', async () => {
      const res = await listThreads(100, 'student', { sort: 'recent' });
      assert.ok(Array.isArray(res.threads));
      assert.equal(res.threads.length, 2);
    });

    it('3.3 filters unanswered threads when unansweredOnly is specified', async () => {
      const res = await listThreads(100, 'student', { unansweredOnly: true });
      assert.equal(res.threads.length, 1);
      assert.equal(res.threads[0].id, 1); // Thread 1 has 0 replies
    });

    it('3.4 keyword search finds matching threads by title and body', async () => {
      const res = await listThreads(100, 'student', { search: 'microtask' });
      assert.equal(res.threads.length, 1);
      assert.equal(res.threads[0].id, 1);
    });

    it('3.5 tag filter retrieves threads matching specific tag', async () => {
      const res = await listThreads(100, 'student', { tag: 'security' });
      assert.equal(res.threads.length, 1);
      assert.equal(res.threads[0].id, 2);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Thread Updates, Status Lifecycle & Soft Delete
  // ---------------------------------------------------------------------------
  describe('4. Thread Updates, Status Lifecycle & Soft Delete', () => {
    it('4.1 creator can update their thread title and body', async () => {
      const updated = await updateThread(1, 100, 'student', {
        title: 'Updated title on Node.js event loop queues',
        body: 'Updated body with more context on timer phases.',
      });
      assert.equal(updated.title, 'Updated title on Node.js event loop queues');
    });

    it('4.2 non-creator student cannot update someone else thread (403)', async () => {
      await assert.rejects(
        () =>
          updateThread(1, 300, 'student', {
            title: 'Hacked title',
          }),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /only edit your own/);
          return true;
        }
      );
    });

    it('4.3 instructor can pin a discussion thread', async () => {
      const res = await pinThread(1, 50, 'instructor', true);
      assert.equal(res.success, true);
      const t = await mockRepo.getThreadById(1);
      assert.equal(t.is_pinned, 1);
    });

    it('4.4 creator or instructor can update thread status (open -> closed)', async () => {
      const res = await updateThreadStatus(1, 100, 'student', 'closed');
      assert.equal(res.status, 'closed');
    });

    it('4.5 creator or instructor can soft-delete a thread', async () => {
      const res = await deleteThread(1, 100, 'student');
      assert.equal(res.success, true);

      // Verify soft deletion
      const check = await mockRepo.getThreadById(1);
      assert.equal(check, null);
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Replies & Instructor Answers
  // ---------------------------------------------------------------------------
  describe('5. Replies & Instructor Answers', () => {
    it('5.1 enrolled student can post a reply to an active thread', async () => {
      const reply = await createReply(1, 100, 'student', {
        body: 'I read that nextTick is technically not part of libuv event loop.',
      });
      assert.ok(reply);
      assert.equal(reply.thread_id, 1);
      assert.equal(reply.is_instructor_reply, 0);

      // Verify thread reply count incremented
      const t = await mockRepo.getThreadById(1);
      assert.equal(t.reply_count, 1);
    });

    it('5.2 rejects replying to a closed thread (400)', async () => {
      await updateThreadStatus(1, 100, 'student', 'closed');

      await assert.rejects(
        () =>
          createReply(1, 100, 'student', {
            body: 'Trying to reply to closed thread',
          }),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /closed or locked/);
          return true;
        }
      );
    });

    it('5.3 instructor reply is marked with is_instructor_reply = 1 and auto-transitions thread to answered', async () => {
      const reply = await createReply(1, 50, 'instructor', {
        body: 'Official answer: process.nextTick is processed immediately after the current operation finishes.',
      });

      assert.equal(reply.is_instructor_reply, 1);

      // Thread status should auto-transition from open -> answered
      const t = await mockRepo.getThreadById(1);
      assert.equal(t.status, 'answered');
    });

    it('5.4 reply author can edit their own reply; others are blocked (403)', async () => {
      const updated = await updateReply(1, 100, 'student', {
        body: 'Edited reply content clarifying cookies preference.',
      });
      assert.equal(updated.body, 'Edited reply content clarifying cookies preference.');

      await assert.rejects(
        () => updateReply(1, 300, 'student', { body: 'Unauthorized edit' }),
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('5.5 author or instructor can soft-delete a reply, decrementing reply_count', async () => {
      const res = await deleteReply(1, 100, 'student');
      assert.equal(res.success, true);

      const check = await mockRepo.getReplyById(1);
      assert.equal(check, null);

      const t = await mockRepo.getThreadById(2);
      assert.equal(t.reply_count, 0); // Decremented
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Accepted Answer System & Doubt Resolution
  // ---------------------------------------------------------------------------
  describe('6. Accepted Answer System & Doubt Resolution', () => {
    it('6.1 thread creator can accept an answer, marking thread as resolved', async () => {
      const res = await acceptAnswer(2, 1, 100, 'student');
      assert.equal(res.success, true);
      assert.equal(res.accepted_reply_id, 1);

      const t = await mockRepo.getThreadById(2);
      assert.equal(t.status, 'resolved');
      assert.equal(t.accepted_reply_id, 1);

      const r = await mockRepo.getReplyById(1);
      assert.equal(r.is_accepted_answer, 1);
    });

    it('6.2 course instructor or admin can also mark an accepted answer', async () => {
      const res = await acceptAnswer(2, 1, 50, 'instructor');
      assert.equal(res.success, true);
    });

    it('6.3 unrelated student cannot accept answers on someone else thread (403)', async () => {
      await assert.rejects(
        () => acceptAnswer(2, 1, 300, 'student'),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /creator or course instructor/);
          return true;
        }
      );
    });

    it('6.4 rejects accepting a reply that belongs to a different thread (400)', async () => {
      // Reply 1 belongs to Thread 2, trying to accept for Thread 1
      await assert.rejects(
        () => acceptAnswer(1, 1, 100, 'student'),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /does not belong to the specified thread/);
          return true;
        }
      );
    });

    it('6.5 reopening thread clears accepted answer and updates status to reopened', async () => {
      await acceptAnswer(2, 1, 100, 'student');

      const reopenRes = await reopenThread(2, 100, 'student', 'I still have doubts on token expiry');
      assert.equal(reopenRes.success, true);
      assert.equal(reopenRes.status, 'reopened');

      const t = await mockRepo.getThreadById(2);
      assert.equal(t.status, 'reopened');
      assert.equal(t.accepted_reply_id, null);

      const r = await mockRepo.getReplyById(1);
      assert.equal(r.is_accepted_answer, 0);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Helpful / Upvote System
  // ---------------------------------------------------------------------------
  describe('7. Helpful / Upvote System', () => {
    it('7.1 enrolled student can toggle upvote on a thread', async () => {
      // Thread 1 initial upvote_count is 2
      const firstVote = await toggleThreadUpvote(1, 100, 'student');
      assert.equal(firstVote.upvoted, true);

      const t1 = await mockRepo.getThreadById(1);
      assert.equal(t1.upvote_count, 3);

      // Second vote toggles it off
      const secondVote = await toggleThreadUpvote(1, 100, 'student');
      assert.equal(secondVote.upvoted, false);

      const t2 = await mockRepo.getThreadById(1);
      assert.equal(t2.upvote_count, 2);
    });

    it('7.2 student can toggle upvote on a reply', async () => {
      const res1 = await toggleReplyUpvote(1, 100, 'student');
      assert.equal(res1.upvoted, true);

      const r1 = await mockRepo.getReplyById(1);
      assert.equal(r1.upvote_count, 1);

      const res2 = await toggleReplyUpvote(1, 100, 'student');
      assert.equal(res2.upvoted, false);

      const r2 = await mockRepo.getReplyById(1);
      assert.equal(r2.upvote_count, 0);
    });
  });

  // ---------------------------------------------------------------------------
  // 8. Moderation & Reporting
  // ---------------------------------------------------------------------------
  describe('8. Moderation & Reporting', () => {
    it('8.1 student can report an inappropriate thread or reply', async () => {
      const res = await reportContent(100, {
        thread_id: 1,
        reason: 'spam',
        details: 'Self promotion spam content',
      });
      assert.equal(res.success, true);
      assert.ok(res.report_id);
    });

    it('8.2 rejects duplicate report by same user on same content (409)', async () => {
      await reportContent(100, { thread_id: 1, reason: 'spam' });

      await assert.rejects(
        () => reportContent(100, { thread_id: 1, reason: 'harassment' }),
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /already submitted a report/);
          return true;
        }
      );
    });

    it('8.3 course instructor or admin can hide inappropriate thread with moderation reason', async () => {
      const res = await moderateThread(1, 50, 'instructor', 'hidden', 'Violates community guidelines');
      assert.equal(res.success, true);

      const t = await mockRepo.getThreadById(1);
      assert.equal(t.moderation_status, 'hidden');
    });

    it('8.4 hidden thread is inaccessible to third-party student (404)', async () => {
      await moderateThread(1, 50, 'instructor', 'hidden', 'Inappropriate content');

      // Student 300 (or non-owner student) attempting to read
      await assert.rejects(
        () => getThreadDetails(1, 300, 'student'),
        (err) => {
          assert.equal(err.statusCode, 404);
          assert.match(err.message, /hidden by moderators/);
          return true;
        }
      );

      // Thread owner (Student 100) can still access their own thread
      const ownerView = await getThreadDetails(1, 100, 'student');
      assert.ok(ownerView.thread);
    });

    it('8.5 admin can list moderation reports and review them', async () => {
      await reportContent(100, { thread_id: 1, reason: 'misinformation' });

      const list = await listReports('admin', { status: 'pending' });
      assert.equal(list.reports.length, 1);

      const reviewRes = await reviewReport(1, 999, 'admin', 'action_taken', 'Thread hidden');
      assert.equal(reviewRes.success, true);
    });
  });

  // ---------------------------------------------------------------------------
  // 9. Discussion Analytics
  // ---------------------------------------------------------------------------
  describe('9. Discussion Analytics', () => {
    it('9.1 course discussion analytics returns resolution rates and status counts', async () => {
      const stats = await getCourseDiscussionAnalytics(1, 100, 'student');
      assert.equal(stats.course_id, 1);
      assert.equal(stats.total_threads, 2);
      assert.equal(stats.open_threads, 2);
      assert.equal(stats.unanswered_threads, 1);
    });

    it('9.2 instructor discussion analytics summarizes assigned course performance', async () => {
      const stats = await getInstructorDiscussionAnalytics(50, 50, 'instructor');
      assert.equal(stats.instructor_id, 50);
      assert.equal(stats.assigned_course_count, 1);
      assert.equal(stats.total_threads_in_courses, 2);
    });

    it('9.3 student discussion analytics returns personal threads and doubts resolved', async () => {
      const stats = await getStudentDiscussionAnalytics(100, 100, 'student');
      assert.equal(stats.student_id, 100);
      assert.equal(stats.threads_created, 2);
      assert.equal(stats.replies_count, 1);
    });
  });

  // ---------------------------------------------------------------------------
  // 10. Controller Handlers Integration
  // ---------------------------------------------------------------------------
  describe('10. Controller Handlers Integration', () => {
    it('10.1 createThread controller returns 201 with created thread', async () => {
      const req = {
        user: { id: 100, role: 'student' },
        body: {
          course_id: 1,
          title: 'Controller test question',
          body: 'Testing controller creation through Express wrapper.',
        },
      };

      let statusCode = null;
      let responseBody = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (payload) => {
              responseBody = payload;
              return payload;
            },
          };
        },
      };

      await controller.createThread(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusCode, 201);
      assert.equal(responseBody.success, true);
      assert.equal(responseBody.data.title, 'Controller test question');
    });

    it('10.2 createReply controller returns 201 with created reply', async () => {
      const req = {
        user: { id: 100, role: 'student' },
        params: { threadId: 1 },
        body: { body: 'Reply through controller' },
      };

      let statusCode = null;
      let responseBody = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (payload) => {
              responseBody = payload;
              return payload;
            },
          };
        },
      };

      await controller.createReply(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusCode, 201);
      assert.equal(responseBody.success, true);
      assert.equal(responseBody.data.body, 'Reply through controller');
    });

    it('10.3 acceptAnswer controller returns 200 with resolved status', async () => {
      const req = {
        user: { id: 100, role: 'student' },
        params: { threadId: 2 },
        body: { reply_id: 1 },
      };

      let statusCode = null;
      let responseBody = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return {
            json: (payload) => {
              responseBody = payload;
              return payload;
            },
          };
        },
      };

      await controller.acceptAnswer(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusCode, 200);
      assert.equal(responseBody.success, true);
      assert.equal(responseBody.data.accepted_reply_id, 1);
    });

    it('10.4 controller error handling delegates error with status to next middleware', async () => {
      const req = {
        user: { id: 300, role: 'student' },
        body: { course_id: 1, title: 'Unauthorized', body: 'Valid body text but not enrolled' },
      };

      let passedError = null;
      const next = (err) => {
        passedError = err;
      };

      await controller.createThread(req, {}, next);
      assert.ok(passedError);
      assert.equal(passedError.statusCode, 403);
    });
  });
});
