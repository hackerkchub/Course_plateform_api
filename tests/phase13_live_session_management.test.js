import { describe, it, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setMockPool, closePool } from '../src/config/db.js';
import {
  sessionIdParamSchema,
  createSessionSchema,
  updateSessionSchema,
  rescheduleSessionSchema,
  cancelSessionSchema,
  updateRecordingSchema,
  correctAttendanceSchema,
  sessionListQuerySchema,
} from '../src/modules/live-sessions/live-session.validation.js';
import {
  scheduleSession,
  getSessionDetails,
  listInstructorSessions,
  listStudentSessions,
  updateSession,
  rescheduleSession,
  cancelSession,
  startSession,
  endSession,
  joinSession,
  leaveSession,
  updateRecording,
  getRecording,
  getSessionAttendance,
  getStudentAttendanceHistory,
  correctAttendance,
  getCourseSessionAnalytics,
  getInstructorSessionAnalytics,
  getStudentSessionAnalytics,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/live-sessions/live-session.service.js';
import * as controller from '../src/modules/live-sessions/live-session.controller.js';

describe('Phase 13: Live Class & Session Management Test Suite', () => {

  // Mock Fixtures
  let mockSessions = [];
  let mockAttendance = [];
  let mockAttendanceEvents = [];
  let mockCourses = [];
  let mockBatches = [];
  let mockModules = [];
  let mockLessons = [];
  let mockEnrollments = [];
  let mockLessonProgress = [];

  function resetMockState() {
    mockSessions = [];
    mockAttendance = [];
    mockAttendanceEvents = [];
    mockLessonProgress = [];

    // Course 1: Owned by Instructor 50 (published)
    // Course 2: Owned by Instructor 60 (published)
    mockCourses = [
      { id: 1, title: 'Full Stack JavaScript Mastery', is_published: 1, status: 'published', instructor_id: 50 },
      { id: 2, title: 'Python for Data Science', is_published: 1, status: 'published', instructor_id: 60 },
    ];

    // Batches
    // Batch 101 belongs to Course 1
    // Batch 201 belongs to Course 2
    mockBatches = [
      { id: 101, course_id: 1, batch_name: 'JS Evening Batch 2026' },
      { id: 102, course_id: 1, batch_name: 'JS Weekend Batch 2026' },
      { id: 201, course_id: 2, batch_name: 'Python Data Batch Alpha' },
    ];

    // Modules & Lessons
    mockModules = [
      { id: 11, course_id: 1, title: 'Node.js Concurrency' },
      { id: 21, course_id: 2, title: 'NumPy & Pandas' },
    ];

    mockLessons = [
      { id: 111, course_id: 1, module_id: 11, title: 'Live Lab: Event Loop Deep Dive' },
      { id: 211, course_id: 2, module_id: 21, title: 'Live Lab: Vectorized Computations' },
    ];

    // Enrollments
    // Student 100: Enrolled in Course 1 (Batch 101) & Course 2 (Batch 201)
    // Student 200: Enrolled in Course 1 (Batch 102)
    // Student 300: Enrolled in Course 1 (cancelled)
    // Student 400: Enrolled in Course 2 only
    mockEnrollments = [
      { user_id: 100, course_id: 1, batch_id: 101, enrollment_status: 'active', access_expires_at: null },
      { user_id: 100, course_id: 2, batch_id: 201, enrollment_status: 'active', access_expires_at: null },
      { user_id: 200, course_id: 1, batch_id: 102, enrollment_status: 'active', access_expires_at: null },
      { user_id: 300, course_id: 1, batch_id: 101, enrollment_status: 'cancelled', access_expires_at: null },
      { user_id: 400, course_id: 2, batch_id: 201, enrollment_status: 'active', access_expires_at: null },
    ];

    // Pre-populated Sessions
    const now = Date.now();
    mockSessions = [
      {
        id: 1,
        course_id: 1,
        batch_id: 101,
        module_id: 11,
        lesson_id: 111,
        instructor_id: 50,
        title: 'Node.js Event Loop Live Workshop',
        description: 'Hands-on live coding with microtasks and worker threads.',
        scheduled_start_at: new Date(now + 3600000).toISOString(), // 1 hour in future
        scheduled_end_at: new Date(now + 7200000).toISOString(), // 2 hours in future
        duration_minutes: 60,
        timezone: 'Asia/Kolkata',
        meeting_provider: 'zoom',
        meeting_url: 'https://zoom.us/j/1234567890',
        meeting_id: '1234567890',
        meeting_passcode: 'secret123',
        recording_url: null,
        recording_duration_minutes: null,
        recording_available_at: null,
        status: 'scheduled',
        cancellation_reason: null,
        max_participants: 50,
        actual_start_at: null,
        actual_end_at: null,
        created_by: 50,
        created_at: new Date(now - 86400000).toISOString(),
        updated_at: new Date(now - 86400000).toISOString(),
        course_title: 'Full Stack JavaScript Mastery',
        batch_name: 'JS Evening Batch 2026',
        instructor_name: 'Instructor Bob',
        instructor_email: 'bob@example.com',
        lesson_title: 'Live Lab: Event Loop Deep Dive',
      },
      {
        id: 2,
        course_id: 1,
        batch_id: null, // Open to all batches of course 1
        module_id: null,
        lesson_id: null,
        instructor_id: 50,
        title: 'General AMA Session',
        description: 'Open Q&A for all JavaScript learners.',
        scheduled_start_at: new Date(now - 7200000).toISOString(), // 2 hours ago
        scheduled_end_at: new Date(now - 3600000).toISOString(), // 1 hour ago
        duration_minutes: 60,
        timezone: 'Asia/Kolkata',
        meeting_provider: 'google_meet',
        meeting_url: 'https://meet.google.com/abc-defg-hij',
        meeting_id: 'abc-defg-hij',
        meeting_passcode: null,
        recording_url: 'https://storage.guidexa.com/recordings/ama-session-2.mp4',
        recording_duration_minutes: 58,
        recording_available_at: new Date(now - 1800000).toISOString(),
        status: 'completed',
        cancellation_reason: null,
        max_participants: 100,
        actual_start_at: new Date(now - 7200000).toISOString(),
        actual_end_at: new Date(now - 3600000).toISOString(),
        created_by: 50,
        created_at: new Date(now - 172800000).toISOString(),
        updated_at: new Date(now - 1800000).toISOString(),
        course_title: 'Full Stack JavaScript Mastery',
        batch_name: null,
        instructor_name: 'Instructor Bob',
        instructor_email: 'bob@example.com',
        lesson_title: null,
      },
    ];

    mockAttendance = [
      {
        id: 1,
        session_id: 2,
        user_id: 100,
        first_joined_at: new Date(now - 7100000).toISOString(),
        last_joined_at: new Date(now - 7100000).toISOString(),
        last_left_at: new Date(now - 3700000).toISOString(),
        total_duration_seconds: 3400, // ~56.6 mins of 60 mins -> 94.4%
        attendance_percentage: 94.44,
        status: 'present',
        is_manually_corrected: 0,
        corrected_by: null,
        correction_reason: null,
        created_at: new Date(now - 7100000).toISOString(),
        updated_at: new Date(now - 3700000).toISOString(),
        student_name: 'Alice Student',
        student_email: 'alice@example.com',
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
      return {
        enrolled: true,
        status: enrollment.enrollment_status,
        batch_id: enrollment.batch_id,
      };
    },

    isBatchInCourse: async (batchId, courseId) => {
      const batch = mockBatches.find(
        (b) => b.id === Number(batchId) && b.course_id === Number(courseId)
      );
      return !!batch;
    },

    isModuleInCourse: async (moduleId, courseId) => {
      const mod = mockModules.find(
        (m) => m.id === Number(moduleId) && m.course_id === Number(courseId)
      );
      return !!mod;
    },

    isLessonInCourse: async (lessonId, courseId) => {
      const lesson = mockLessons.find(
        (l) => l.id === Number(lessonId) && l.course_id === Number(courseId)
      );
      return !!lesson;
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

    createSession: async (data) => {
      const id = mockSessions.length + 1;
      const course = mockCourses.find((c) => c.id === Number(data.course_id));
      const batch = mockBatches.find((b) => b.id === Number(data.batch_id));
      const lesson = mockLessons.find((l) => l.id === Number(data.lesson_id));

      const newSession = {
        id,
        course_id: Number(data.course_id),
        batch_id: data.batch_id ? Number(data.batch_id) : null,
        module_id: data.module_id ? Number(data.module_id) : null,
        lesson_id: data.lesson_id ? Number(data.lesson_id) : null,
        instructor_id: Number(data.instructor_id),
        title: data.title,
        description: data.description || null,
        scheduled_start_at: data.scheduled_start_at,
        scheduled_end_at: data.scheduled_end_at,
        duration_minutes: Number(data.duration_minutes),
        timezone: data.timezone || 'Asia/Kolkata',
        meeting_provider: data.meeting_provider || 'custom',
        meeting_url: data.meeting_url,
        meeting_id: data.meeting_id || null,
        meeting_passcode: data.meeting_passcode || null,
        recording_url: null,
        recording_duration_minutes: null,
        recording_available_at: null,
        status: 'scheduled',
        cancellation_reason: null,
        max_participants: data.max_participants ? Number(data.max_participants) : null,
        actual_start_at: null,
        actual_end_at: null,
        created_by: Number(data.created_by),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        course_title: course ? course.title : 'Course',
        batch_name: batch ? batch.batch_name : null,
        instructor_name: 'Instructor Bob',
        lesson_title: lesson ? lesson.title : null,
      };
      mockSessions.push(newSession);
      return id;
    },

    getSessionById: async (sessionId) => {
      const s = mockSessions.find((x) => x.id === Number(sessionId));
      return s ? { ...s } : null;
    },

    updateSession: async (sessionId, updates) => {
      const idx = mockSessions.findIndex((x) => x.id === Number(sessionId));
      if (idx === -1) return false;
      mockSessions[idx] = {
        ...mockSessions[idx],
        ...updates,
        updated_at: new Date().toISOString(),
      };
      return true;
    },

    listSessions: async (filters = {}) => {
      let result = [...mockSessions];

      if (filters.course_id) {
        result = result.filter((s) => s.course_id === Number(filters.course_id));
      } else if (filters.course_ids && filters.course_ids.length > 0) {
        result = result.filter((s) => filters.course_ids.includes(s.course_id));
      }

      if (filters.batch_id) {
        result = result.filter((s) => s.batch_id === Number(filters.batch_id) || s.batch_id === null);
      }

      if (filters.instructor_id) {
        result = result.filter((s) => s.instructor_id === Number(filters.instructor_id));
      }

      if (filters.status && filters.status !== 'all') {
        result = result.filter((s) => s.status === filters.status);
      }

      if (filters.upcoming_only) {
        result = result.filter(
          (s) => ['scheduled', 'live'].includes(s.status) && new Date(s.scheduled_end_at) >= new Date()
        );
      }

      if (filters.past_only) {
        result = result.filter(
          (s) => s.status === 'completed' || new Date(s.scheduled_end_at) < new Date()
        );
      }

      return result;
    },

    countSessions: async (filters = {}) => {
      const list = await mockRepo.listSessions(filters);
      return list.length;
    },

    recordAttendanceEvent: async (eventData) => {
      const id = mockAttendanceEvents.length + 1;
      mockAttendanceEvents.push({
        id,
        session_id: Number(eventData.session_id),
        user_id: Number(eventData.user_id),
        event_type: eventData.event_type,
        event_timestamp: eventData.event_timestamp || new Date().toISOString(),
      });
      return id;
    },

    getAttendanceRecord: async (sessionId, userId) => {
      const a = mockAttendance.find(
        (x) => x.session_id === Number(sessionId) && x.user_id === Number(userId)
      );
      return a ? { ...a } : null;
    },

    upsertAttendanceOnJoin: async (sessionId, userId, joinTime) => {
      const existing = mockAttendance.find(
        (x) => x.session_id === Number(sessionId) && x.user_id === Number(userId)
      );
      if (existing) {
        existing.last_joined_at = joinTime.toISOString ? joinTime.toISOString() : joinTime;
        existing.updated_at = new Date().toISOString();
      } else {
        const id = mockAttendance.length + 1;
        mockAttendance.push({
          id,
          session_id: Number(sessionId),
          user_id: Number(userId),
          first_joined_at: joinTime.toISOString ? joinTime.toISOString() : joinTime,
          last_joined_at: joinTime.toISOString ? joinTime.toISOString() : joinTime,
          last_left_at: null,
          total_duration_seconds: 0,
          attendance_percentage: 0.0,
          status: 'partial',
          is_manually_corrected: 0,
          corrected_by: null,
          correction_reason: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
    },

    updateAttendanceOnLeave: async (
      sessionId,
      userId,
      leaveTime,
      durationIncrementSeconds,
      percentage,
      status
    ) => {
      const existing = mockAttendance.find(
        (x) => x.session_id === Number(sessionId) && x.user_id === Number(userId)
      );
      if (existing) {
        existing.last_left_at = leaveTime.toISOString ? leaveTime.toISOString() : leaveTime;
        existing.total_duration_seconds += Number(durationIncrementSeconds);
        existing.attendance_percentage = Number(percentage);
        if (!existing.is_manually_corrected) {
          existing.status = status;
        }
        existing.updated_at = new Date().toISOString();
      }
    },

    listAttendanceForSession: async (sessionId) => {
      return mockAttendance
        .filter((a) => a.session_id === Number(sessionId))
        .map((a) => ({ ...a, student_name: 'Student ' + a.user_id }));
    },

    listStudentAttendanceHistory: async (studentId, filters = {}) => {
      let result = mockAttendance.filter((a) => a.user_id === Number(studentId));
      if (filters.status) {
        result = result.filter((a) => a.status === filters.status);
      }
      return result.map((a) => {
        const s = mockSessions.find((x) => x.id === a.session_id);
        return {
          ...a,
          session_title: s ? s.title : 'Session',
          scheduled_start_at: s ? s.scheduled_start_at : null,
          course_title: s ? s.course_title : 'Course',
        };
      });
    },

    countStudentAttendanceHistory: async (studentId, filters = {}) => {
      const list = await mockRepo.listStudentAttendanceHistory(studentId, filters);
      return list.length;
    },

    correctAttendance: async (sessionId, userId, status, correctedBy, reason) => {
      const existing = mockAttendance.find(
        (x) => x.session_id === Number(sessionId) && x.user_id === Number(userId)
      );
      if (!existing) return false;
      existing.status = status;
      existing.is_manually_corrected = 1;
      existing.corrected_by = Number(correctedBy);
      existing.correction_reason = reason;
      existing.updated_at = new Date().toISOString();
      return true;
    },

    countActiveParticipantsInSession: async (sessionId) => {
      const set = new Set(
        mockAttendance
          .filter((a) => a.session_id === Number(sessionId))
          .map((a) => a.user_id)
      );
      return set.size;
    },

    getCourseSessionAnalytics: async (courseId) => {
      const sessions = mockSessions.filter((s) => s.course_id === Number(courseId));
      return {
        course_id: Number(courseId),
        total_sessions: sessions.length,
        scheduled_sessions: sessions.filter((s) => s.status === 'scheduled').length,
        live_sessions: sessions.filter((s) => s.status === 'live').length,
        completed_sessions: sessions.filter((s) => s.status === 'completed').length,
        cancelled_sessions: sessions.filter((s) => s.status === 'cancelled').length,
        recorded_sessions: sessions.filter((s) => s.recording_url !== null).length,
        unique_attendees: 1,
        average_attendance_percentage: 94.44,
      };
    },

    getInstructorSessionAnalytics: async (instructorId) => {
      const sessions = mockSessions.filter((s) => s.instructor_id === Number(instructorId));
      return {
        instructor_id: Number(instructorId),
        total_sessions_scheduled: sessions.length,
        sessions_conducted: sessions.filter((s) => s.status === 'completed').length,
        sessions_cancelled: sessions.filter((s) => s.status === 'cancelled').length,
        total_unique_students_taught: 1,
      };
    },

    getStudentSessionAnalytics: async (studentId) => {
      const att = mockAttendance.filter((a) => a.user_id === Number(studentId));
      return {
        student_id: Number(studentId),
        total_sessions_attended: att.length,
        present_sessions: att.filter((a) => a.status === 'present').length,
        partial_sessions: att.filter((a) => a.status === 'partial').length,
        absent_sessions: att.filter((a) => a.status === 'absent').length,
        total_learning_minutes: 57,
      };
    },

    markLessonCompletedForStudent: async (lessonId, userId) => {
      mockLessonProgress.push({
        lesson_id: Number(lessonId),
        user_id: Number(userId),
        completed: 1,
      });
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
  describe('1. Zod Validation Schemas (live-session.validation.js)', () => {
    it('1.1 createSessionSchema validates valid session payload and defaults', () => {
      const valid = createSessionSchema.parse({
        course_id: 1,
        title: 'Microservices Architecture with Docker',
        scheduled_start_at: '2026-11-25T14:00:00.000Z',
        scheduled_end_at: '2026-11-25T15:30:00.000Z',
        meeting_url: 'https://zoom.us/j/987654321',
      });
      assert.equal(valid.course_id, 1);
      assert.equal(valid.meeting_provider, 'custom');
      assert.equal(valid.timezone, 'Asia/Kolkata');
    });

    it('1.2 createSessionSchema rejects when scheduled_end_at <= scheduled_start_at', () => {
      assert.throws(
        () =>
          createSessionSchema.parse({
            course_id: 1,
            title: 'Invalid timing class',
            scheduled_start_at: '2026-11-25T15:00:00.000Z',
            scheduled_end_at: '2026-11-25T14:00:00.000Z',
            meeting_url: 'https://zoom.us/j/987654321',
          }),
        /scheduled_end_at must be strictly after scheduled_start_at/
      );
    });

    it('1.3 createSessionSchema rejects invalid meeting_url', () => {
      assert.throws(
        () =>
          createSessionSchema.parse({
            course_id: 1,
            title: 'Bad URL session',
            scheduled_start_at: '2026-11-25T14:00:00.000Z',
            scheduled_end_at: '2026-11-25T15:00:00.000Z',
            meeting_url: 'not-a-url',
          }),
        /meeting_url must be a valid URL/
      );
    });

    it('1.4 cancelSessionSchema requires minimum 3-character reason', () => {
      const valid = cancelSessionSchema.parse({ cancellation_reason: 'Instructor sick leave' });
      assert.equal(valid.cancellation_reason, 'Instructor sick leave');

      assert.throws(
        () => cancelSessionSchema.parse({ cancellation_reason: 'no' }),
        /cancellation_reason must be at least 3 characters/
      );
    });

    it('1.5 correctAttendanceSchema validates allowed statuses and reason', () => {
      const valid = correctAttendanceSchema.parse({
        status: 'present',
        correction_reason: 'Student experienced connectivity drop but was actively participating.',
      });
      assert.equal(valid.status, 'present');

      assert.throws(() => correctAttendanceSchema.parse({ status: 'half_day' }), /Invalid enum value/);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Instructor Scheduling & Relationships
  // ---------------------------------------------------------------------------
  describe('2. Instructor Scheduling & Relationship Verification', () => {
    it('2.1 authorized instructor creates live session linked to course and batch', async () => {
      const session = await scheduleSession(50, 'instructor', {
        course_id: 1,
        batch_id: 101,
        module_id: 11,
        lesson_id: 111,
        title: 'Advanced React Server Components Live Lab',
        description: 'Deep dive into streaming SSR and RSC.',
        scheduled_start_at: new Date(Date.now() + 86400000).toISOString(),
        scheduled_end_at: new Date(Date.now() + 90000000).toISOString(),
        duration_minutes: 60,
        meeting_provider: 'zoom',
        meeting_url: 'https://zoom.us/j/111222333',
      });

      assert.ok(session);
      assert.equal(session.course_id, 1);
      assert.equal(session.batch_id, 101);
      assert.equal(session.status, 'scheduled');
    });

    it('2.2 blocks unauthorized instructor from scheduling session for unassigned course (403)', async () => {
      await assert.rejects(
        () =>
          scheduleSession(60, 'instructor', {
            course_id: 1, // Instructor 60 owns course 2, not course 1
            title: 'Unauthorized session attempt',
            scheduled_start_at: new Date(Date.now() + 86400000).toISOString(),
            scheduled_end_at: new Date(Date.now() + 90000000).toISOString(),
            meeting_url: 'https://zoom.us/j/999',
          }),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /not authorized to manage/);
          return true;
        }
      );
    });

    it('2.3 rejects session when batch_id does not belong to the specified course (400)', async () => {
      await assert.rejects(
        () =>
          scheduleSession(50, 'instructor', {
            course_id: 1,
            batch_id: 201, // Batch 201 belongs to Course 2!
            title: 'Mismatched batch session',
            scheduled_start_at: new Date(Date.now() + 86400000).toISOString(),
            scheduled_end_at: new Date(Date.now() + 90000000).toISOString(),
            meeting_url: 'https://zoom.us/j/999',
          }),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Batch does not belong to this course/);
          return true;
        }
      );
    });

    it('2.4 rejects session when lesson_id does not belong to the specified course (400)', async () => {
      await assert.rejects(
        () =>
          scheduleSession(50, 'instructor', {
            course_id: 1,
            lesson_id: 211, // Lesson 211 belongs to Course 2!
            title: 'Mismatched lesson session',
            scheduled_start_at: new Date(Date.now() + 86400000).toISOString(),
            scheduled_end_at: new Date(Date.now() + 90000000).toISOString(),
            meeting_url: 'https://zoom.us/j/999',
          }),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Lesson does not belong to this course/);
          return true;
        }
      );
    });

    it('2.5 admin has universal permission across courses', async () => {
      const session = await scheduleSession(999, 'admin', {
        course_id: 2,
        title: 'Admin Scheduled Masterclass',
        scheduled_start_at: new Date(Date.now() + 86400000).toISOString(),
        scheduled_end_at: new Date(Date.now() + 90000000).toISOString(),
        meeting_url: 'https://meet.google.com/xyz',
      });
      assert.ok(session);
      assert.equal(session.course_id, 2);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Session Lifecycle State Machine
  // ---------------------------------------------------------------------------
  describe('3. Session Lifecycle State Machine', () => {
    it('3.1 transitions scheduled -> live when instructor starts session (sets actual_start_at)', async () => {
      const live = await startSession(1, 50, 'instructor');
      assert.equal(live.status, 'live');
      assert.ok(live.actual_start_at);
    });

    it('3.2 transitions live -> completed when instructor ends session (sets actual_end_at)', async () => {
      await startSession(1, 50, 'instructor');
      const completed = await endSession(1, 50, 'instructor');
      assert.equal(completed.status, 'completed');
      assert.ok(completed.actual_end_at);
    });

    it('3.3 rejects starting a session that is already completed (400)', async () => {
      await assert.rejects(
        () => startSession(2, 50, 'instructor'), // Session 2 is already completed
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Cannot start a session that is completed/);
          return true;
        }
      );
    });

    it('3.4 cancels scheduled session with cancellation reason', async () => {
      const res = await cancelSession(1, 50, 'instructor', 'Technical emergency and internet outage');
      assert.equal(res.success, true);

      const s = await mockRepo.getSessionById(1);
      assert.equal(s.status, 'cancelled');
      assert.equal(s.cancellation_reason, 'Technical emergency and internet outage');
    });

    it('3.5 reschedules a session with updated start and end times', async () => {
      const newStart = new Date(Date.now() + 172800000).toISOString();
      const newEnd = new Date(Date.now() + 176400000).toISOString();

      const updated = await rescheduleSession(1, 50, 'instructor', {
        scheduled_start_at: newStart,
        scheduled_end_at: newEnd,
        reschedule_reason: 'Moved to weekend for higher student turnout',
      });

      assert.equal(updated.scheduled_start_at, newStart);
      assert.equal(updated.status, 'scheduled');
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Student Session Discovery & Calendar Scoping
  // ---------------------------------------------------------------------------
  describe('4. Student Session Discovery & Calendar Scoping', () => {
    it('4.1 lists sessions for student enrolled courses', async () => {
      const res = await listStudentSessions(100, 'student', {});
      assert.ok(Array.isArray(res.sessions));
      assert.equal(res.sessions.length, 2);
    });

    it('4.2 masks meeting join link for students when outside join window', async () => {
      // Session 1 is 1 hour in the future (outside 15-minute window)
      const details = await getSessionDetails(1, 100, 'student');
      assert.equal(details.meeting_url, undefined);
      assert.equal(details.meeting_passcode, undefined);
      assert.ok(details.join_window_opens_at);
    });

    it('4.3 blocks non-enrolled student from viewing session details (403)', async () => {
      // Student 400 is only enrolled in Course 2, Session 1 belongs to Course 1
      await assert.rejects(
        () => getSessionDetails(1, 400, 'student'),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /actively enrolled/);
          return true;
        }
      );
    });

    it('4.4 blocks student enrolled in different batch from viewing batch-specific session (403)', async () => {
      // Session 1 belongs to Batch 101. Student 200 is enrolled in Course 1, but in Batch 102!
      await assert.rejects(
        () => getSessionDetails(1, 200, 'student'),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /not enrolled in the specific batch/);
          return true;
        }
      );
    });

    it('4.5 blocks student with cancelled enrollment from viewing sessions (403)', async () => {
      await assert.rejects(
        () => getSessionDetails(1, 300, 'student'),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /cancelled/);
          return true;
        }
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Secure Student Join Flow
  // ---------------------------------------------------------------------------
  describe('5. Secure Student Join Flow', () => {
    it('5.1 student can join when session is live, returning meeting credentials', async () => {
      await startSession(1, 50, 'instructor');

      const joinRes = await joinSession(1, 100, 'student');
      assert.ok(joinRes);
      assert.equal(joinRes.meeting_url, 'https://zoom.us/j/1234567890');
      assert.equal(joinRes.meeting_provider, 'zoom');
      assert.equal(joinRes.meeting_passcode, 'secret123');
    });

    it('5.2 student can join within 15 minutes before scheduled start time', async () => {
      // Move scheduled start to 10 minutes in future (inside 15-minute window)
      const tenMinsFuture = new Date(Date.now() + 10 * 60000).toISOString();
      const seventyMinsFuture = new Date(Date.now() + 70 * 60000).toISOString();
      await mockRepo.updateSession(1, {
        scheduled_start_at: tenMinsFuture,
        scheduled_end_at: seventyMinsFuture,
      });

      const joinRes = await joinSession(1, 100, 'student');
      assert.ok(joinRes.meeting_url);
    });

    it('5.3 blocks student from joining before 15-minute window opens (400)', async () => {
      // Session 1 is 1 hour in future
      await assert.rejects(
        () => joinSession(1, 100, 'student'),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Join window opens 15 minutes before/);
          return true;
        }
      );
    });

    it('5.4 blocks student from joining cancelled session (400)', async () => {
      await cancelSession(1, 50, 'instructor', 'Cancelled due to holiday');

      await assert.rejects(
        () => joinSession(1, 100, 'student'),
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /session has been cancelled/);
          return true;
        }
      );
    });

    it('5.5 blocks student from joining completed session (400)', async () => {
      await assert.rejects(
        () => joinSession(2, 100, 'student'), // Session 2 is completed
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /session has already completed/);
          return true;
        }
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Attendance Tracking, Reconnection & Duration
  // ---------------------------------------------------------------------------
  describe('6. Attendance Tracking, Reconnection & Duration', () => {
    it('6.1 records join and leave events, computing total duration and status', async () => {
      await startSession(1, 50, 'instructor');

      // Join at T - 45 mins
      const joinTime = new Date(Date.now() - 45 * 60000);
      await mockRepo.recordAttendanceEvent({
        session_id: 1,
        user_id: 100,
        event_type: 'join',
        event_timestamp: joinTime,
      });
      await mockRepo.upsertAttendanceOnJoin(1, 100, joinTime);

      // Leave at now (45 mins participated out of 60 mins -> 75% -> present)
      const leaveRes = await leaveSession(1, 100, 'student');
      assert.equal(leaveRes.success, true);
      assert.ok(leaveRes.total_duration_seconds >= 2600);
      assert.equal(leaveRes.status, 'present');
    });

    it('6.2 correctly classifies partial attendance when between 30% and 70%', async () => {
      await startSession(1, 50, 'instructor');

      // Join at T - 25 mins (25 mins out of 60 mins -> ~41.6% -> partial)
      const joinTime = new Date(Date.now() - 25 * 60000);
      await mockRepo.upsertAttendanceOnJoin(1, 100, joinTime);

      const leaveRes = await leaveSession(1, 100, 'student');
      assert.equal(leaveRes.status, 'partial');
    });

    it('6.3 handles reconnection by accumulating duration across multiple join/leave cycles', async () => {
      await startSession(1, 50, 'instructor');

      // Cycle 1: 20 minutes
      const t1Join = new Date(Date.now() - 50 * 60000);
      await mockRepo.upsertAttendanceOnJoin(1, 100, t1Join);
      await mockRepo.updateAttendanceOnLeave(1, 100, new Date(Date.now() - 30 * 60000), 1200, 33.3, 'partial');

      // Cycle 2: Student reconnects at T - 25 mins and leaves at T - 5 mins (20 mins more)
      const t2Join = new Date(Date.now() - 25 * 60000);
      await mockRepo.upsertAttendanceOnJoin(1, 100, t2Join);

      // When leaveSession is called, duration increases by another 25 mins -> total >= 45 mins -> present!
      const finalLeave = await leaveSession(1, 100, 'student');
      assert.ok(finalLeave.total_duration_seconds >= 2600);
      assert.equal(finalLeave.status, 'present');
    });

    it('6.4 endSession automatically reconciles attendance and bridges to lesson progress if present', async () => {
      await startSession(1, 50, 'instructor');

      // Student joined 50 mins ago and never explicitly called leave
      const joinTime = new Date(Date.now() - 50 * 60000);
      await mockRepo.upsertAttendanceOnJoin(1, 100, joinTime);

      // Instructor ends session
      await endSession(1, 50, 'instructor');

      const att = await mockRepo.getAttendanceRecord(1, 100);
      assert.ok(att);
      assert.equal(att.status, 'present');

      // Lesson progress bridge should have recorded lesson 111 as completed
      assert.equal(mockLessonProgress.length, 1);
      assert.equal(mockLessonProgress[0].lesson_id, 111);
      assert.equal(mockLessonProgress[0].user_id, 100);
      assert.equal(mockLessonProgress[0].completed, 1);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Attendance Integrity & Manual Correction
  // ---------------------------------------------------------------------------
  describe('7. Attendance Integrity & Manual Correction', () => {
    it('7.1 instructor can manually correct student attendance with required audit reason', async () => {
      const res = await correctAttendance(
        2,
        100,
        50,
        'instructor',
        'present',
        'Verified offline notes and live stream recording interaction'
      );
      assert.equal(res.success, true);

      const att = await mockRepo.getAttendanceRecord(2, 100);
      assert.equal(att.status, 'present');
      assert.equal(att.is_manually_corrected, 1);
      assert.equal(att.correction_reason, 'Verified offline notes and live stream recording interaction');
    });

    it('7.2 non-instructor cannot modify attendance (403)', async () => {
      await assert.rejects(
        () => correctAttendance(2, 100, 60, 'instructor', 'present', 'Hacked'), // Instructor 60 does not own course 1
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 8. Recording Management
  // ---------------------------------------------------------------------------
  describe('8. Recording Management', () => {
    it('8.1 instructor updates recording details for completed session', async () => {
      const updated = await updateRecording(1, 50, 'instructor', {
        recording_url: 'https://cdn.guidexa.com/recordings/workshop-1.mp4',
        recording_duration_minutes: 65,
      });

      assert.equal(updated.recording_url, 'https://cdn.guidexa.com/recordings/workshop-1.mp4');
      assert.equal(updated.recording_duration_minutes, 65);
    });

    it('8.2 enrolled student can access recording', async () => {
      const recording = await getRecording(2, 100, 'student');
      assert.equal(recording.recording_url, 'https://storage.guidexa.com/recordings/ama-session-2.mp4');
      assert.equal(recording.recording_duration_minutes, 58);
    });

    it('8.3 blocks non-enrolled student from accessing recording (403)', async () => {
      await assert.rejects(
        () => getRecording(2, 400, 'student'), // Student 400 is not enrolled in Course 1
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('8.4 returns 404 if recording has not been uploaded yet', async () => {
      await assert.rejects(
        () => getRecording(1, 100, 'student'), // Session 1 recording is null
        (err) => {
          assert.equal(err.statusCode, 404);
          assert.match(err.message, /Recording is not yet available/);
          return true;
        }
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 9. Live Session Analytics
  // ---------------------------------------------------------------------------
  describe('9. Live Session Analytics', () => {
    it('9.1 course live session analytics returns summary stats and attendance rate', async () => {
      const stats = await getCourseSessionAnalytics(1, 50, 'instructor');
      assert.equal(stats.course_id, 1);
      assert.equal(stats.total_sessions, 2);
      assert.equal(stats.scheduled_sessions, 1);
      assert.equal(stats.completed_sessions, 1);
      assert.equal(stats.average_attendance_percentage, 94.44);
    });

    it('9.2 instructor live session analytics aggregates conducted and scheduled sessions', async () => {
      const stats = await getInstructorSessionAnalytics(50, 50, 'instructor');
      assert.equal(stats.instructor_id, 50);
      assert.equal(stats.total_sessions_scheduled, 2);
      assert.equal(stats.sessions_conducted, 1);
    });

    it('9.3 student live session analytics returns attended sessions and learning minutes', async () => {
      const stats = await getStudentSessionAnalytics(100, 100, 'student');
      assert.equal(stats.student_id, 100);
      assert.equal(stats.total_sessions_attended, 1);
      assert.equal(stats.total_learning_minutes, 57);
    });
  });

  // ---------------------------------------------------------------------------
  // 10. Controller Handlers Integration
  // ---------------------------------------------------------------------------
  describe('10. Controller Handlers Integration', () => {
    it('10.1 scheduleSession controller returns 201 with created session', async () => {
      const req = {
        user: { id: 50, role: 'instructor' },
        body: {
          course_id: 1,
          title: 'Controller Test Session',
          scheduled_start_at: new Date(Date.now() + 86400000).toISOString(),
          scheduled_end_at: new Date(Date.now() + 90000000).toISOString(),
          meeting_url: 'https://zoom.us/j/444555666',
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

      await controller.scheduleSession(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusCode, 201);
      assert.equal(responseBody.success, true);
      assert.equal(responseBody.data.title, 'Controller Test Session');
    });

    it('10.2 joinSession controller returns 200 with meeting credentials', async () => {
      await startSession(1, 50, 'instructor');

      const req = {
        user: { id: 100, role: 'student' },
        params: { sessionId: 1 },
        ip: '127.0.0.1',
        get: () => 'Mozilla/5.0',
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

      await controller.joinSession(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusCode, 200);
      assert.equal(responseBody.success, true);
      assert.equal(responseBody.data.meeting_url, 'https://zoom.us/j/1234567890');
    });

    it('10.3 leaveSession controller returns 200 with duration and status', async () => {
      await startSession(1, 50, 'instructor');
      await joinSession(1, 100, 'student');

      const req = {
        user: { id: 100, role: 'student' },
        params: { sessionId: 1 },
        ip: '127.0.0.1',
        get: () => 'Mozilla/5.0',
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

      await controller.leaveSession(req, res, (err) => {
        if (err) throw err;
      });

      assert.equal(statusCode, 200);
      assert.equal(responseBody.success, true);
      assert.ok(responseBody.data.status);
    });

    it('10.4 controller error handling delegates error with status to next middleware', async () => {
      const req = {
        user: { id: 400, role: 'student' },
        params: { sessionId: 1 }, // Student 400 not enrolled in Course 1
      };

      let passedError = null;
      const next = (err) => {
        passedError = err;
      };

      await controller.getSessionDetails(req, {}, next);
      assert.ok(passedError);
      assert.equal(passedError.statusCode, 403);
    });
  });
});
