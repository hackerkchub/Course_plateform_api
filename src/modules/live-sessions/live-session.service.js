import * as defaultRepo from './live-session.repository.js';
import * as notificationRepo from '../notifications/notification.repository.js';

let repo = defaultRepo;

export function _setActiveRepo(customRepo) {
  repo = customRepo || defaultRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

export const JOIN_WINDOW_MINUTES_BEFORE = 15;
export const ATTENDANCE_PRESENT_PERCENTAGE = 70.0;
export const ATTENDANCE_PARTIAL_PERCENTAGE = 30.0;

export class LiveSessionServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'LiveSessionServiceError';
    this.statusCode = statusCode;
  }
}

// ---------------------------------------------------------------------------
// 1. Authorization & Access Guards
// ---------------------------------------------------------------------------

export async function assertInstructorCourseManage(userId, userRole, courseId) {
  if (['admin', 'super_admin'].includes(userRole)) return true;
  const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, courseId);
  if (!isAuthorized) {
    throw new LiveSessionServiceError('Forbidden: You are not authorized to manage live sessions for this course', 403);
  }
  return true;
}

export async function assertStudentCourseAndBatchAccess(userId, userRole, session) {
  if (['admin', 'super_admin'].includes(userRole)) return true;

  if (userRole === 'instructor') {
    const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, session.course_id);
    if (!isAuthorized) {
      throw new LiveSessionServiceError('Forbidden: You are not an instructor for this course', 403);
    }
    return true;
  }

  // Student enrollment check
  const enrollment = await repo.isStudentEnrolledInCourse(userId, session.course_id);
  if (!enrollment.enrolled) {
    throw new LiveSessionServiceError(
      `Forbidden: You must be actively enrolled in this course to access this session (${enrollment.reason})`,
      403
    );
  }

  // Batch-specific check: If session belongs to a specific batch, verify student's batch
  if (session.batch_id && enrollment.batch_id && enrollment.batch_id !== Number(session.batch_id)) {
    throw new LiveSessionServiceError(
      'Forbidden: You are not enrolled in the specific batch scheduled for this live session',
      403
    );
  }

  return true;
}

// ---------------------------------------------------------------------------
// 2. Notification Dispatch Helpers (Resilient)
// ---------------------------------------------------------------------------

async function safeQueueNotification(data) {
  try {
    if (typeof notificationRepo.queueNotification === 'function') {
      await notificationRepo.queueNotification(data);
    }
  } catch (err) {
    // Non-blocking: primary live session transactions must never fail due to notification dispatch
  }
}

// ---------------------------------------------------------------------------
// 3. Live Session Scheduling & Management
// ---------------------------------------------------------------------------

export async function scheduleSession(userId, userRole, data) {
  await assertInstructorCourseManage(userId, userRole, data.course_id);

  if (data.batch_id) {
    const batchValid = await repo.isBatchInCourse(data.batch_id, data.course_id);
    if (!batchValid) {
      throw new LiveSessionServiceError('Invalid batch_id: Batch does not belong to this course', 400);
    }
  }

  if (data.module_id) {
    const moduleValid = await repo.isModuleInCourse(data.module_id, data.course_id);
    if (!moduleValid) {
      throw new LiveSessionServiceError('Invalid module_id: Module does not belong to this course', 400);
    }
  }

  if (data.lesson_id) {
    const lessonValid = await repo.isLessonInCourse(data.lesson_id, data.course_id);
    if (!lessonValid) {
      throw new LiveSessionServiceError('Invalid lesson_id: Lesson does not belong to this course', 400);
    }
  }

  const startDate = new Date(data.scheduled_start_at);
  const endDate = new Date(data.scheduled_end_at);
  const duration = data.duration_minutes || Math.max(1, Math.round((endDate - startDate) / 60000));

  const sessionId = await repo.createSession({
    course_id: data.course_id,
    batch_id: data.batch_id || null,
    module_id: data.module_id || null,
    lesson_id: data.lesson_id || null,
    instructor_id: userId,
    title: data.title,
    description: data.description || null,
    scheduled_start_at: data.scheduled_start_at,
    scheduled_end_at: data.scheduled_end_at,
    duration_minutes: duration,
    timezone: data.timezone || 'Asia/Kolkata',
    meeting_provider: data.meeting_provider || 'custom',
    meeting_url: data.meeting_url,
    meeting_id: data.meeting_id || null,
    meeting_passcode: data.meeting_passcode || null,
    max_participants: data.max_participants || null,
    created_by: userId,
  });

  const session = await repo.getSessionById(sessionId);

  // Notify enrolled students asynchronously
  safeQueueNotification({
    type: 'in_app',
    event_type: 'live_session.scheduled',
    event_id: String(sessionId),
    payload: {
      session_id: sessionId,
      course_id: data.course_id,
      batch_id: data.batch_id || null,
      title: data.title,
      scheduled_start_at: data.scheduled_start_at,
    },
  });

  return session;
}

export async function getSessionDetails(sessionId, userId, userRole) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertStudentCourseAndBatchAccess(userId, userRole, session);

  // Mask meeting link for students if outside join window and not live
  if (userRole === 'student') {
    const now = new Date();
    const startTime = new Date(session.scheduled_start_at);
    const joinWindowOpen = new Date(startTime.getTime() - JOIN_WINDOW_MINUTES_BEFORE * 60000);
    const canJoin = session.status === 'live' || (session.status === 'scheduled' && now >= joinWindowOpen);

    if (!canJoin) {
      const sanitized = { ...session };
      delete sanitized.meeting_url;
      delete sanitized.meeting_passcode;
      sanitized.join_window_opens_at = joinWindowOpen.toISOString();
      return sanitized;
    }
  }

  return session;
}

export async function listInstructorSessions(userId, userRole, query = {}) {
  const filters = {
    course_id: query.courseId,
    batch_id: query.batchId,
    status: query.status,
    from_date: query.fromDate,
    to_date: query.toDate,
    upcoming_only: query.upcomingOnly,
    past_only: query.pastOnly,
    sort: query.sort || 'start_asc',
    page: query.page || 1,
    limit: query.limit || 20,
  };

  if (query.courseId) {
    await assertInstructorCourseManage(userId, userRole, query.courseId);
  } else if (userRole === 'instructor') {
    const assignedIds = await repo.getInstructorAssignedCourseIds(userId);
    if (!assignedIds || assignedIds.length === 0) {
      return { sessions: [], total: 0, page: filters.page, limit: filters.limit };
    }
    filters.course_ids = assignedIds;
  }

  const [sessions, total] = await Promise.all([
    repo.listSessions(filters),
    repo.countSessions(filters),
  ]);

  return { sessions, total, page: filters.page, limit: filters.limit };
}

export async function listStudentSessions(userId, userRole, query = {}) {
  const enrolledIds = await repo.getStudentEnrolledCourseIds(userId);
  if (!enrolledIds || enrolledIds.length === 0) {
    return { sessions: [], total: 0, page: query.page || 1, limit: query.limit || 20 };
  }

  const filters = {
    course_ids: enrolledIds,
    batch_id: query.batchId,
    status: query.status,
    from_date: query.fromDate,
    to_date: query.toDate,
    upcoming_only: query.upcomingOnly,
    past_only: query.pastOnly,
    sort: query.sort || 'start_asc',
    page: query.page || 1,
    limit: query.limit || 20,
  };

  if (query.courseId) {
    if (!enrolledIds.includes(Number(query.courseId))) {
      throw new LiveSessionServiceError('Forbidden: You are not enrolled in this course', 403);
    }
    filters.course_id = query.courseId;
  }

  const [sessions, total] = await Promise.all([
    repo.listSessions(filters),
    repo.countSessions(filters),
  ]);

  return { sessions, total, page: filters.page, limit: filters.limit };
}

export async function updateSession(sessionId, userId, userRole, updates) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);

  if (['completed', 'cancelled'].includes(session.status)) {
    throw new LiveSessionServiceError(`Cannot update a session that is already ${session.status}`, 400);
  }

  await repo.updateSession(sessionId, updates);
  return repo.getSessionById(sessionId);
}

export async function rescheduleSession(sessionId, userId, userRole, data) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);

  if (['completed', 'cancelled'].includes(session.status)) {
    throw new LiveSessionServiceError(`Cannot reschedule a session that is already ${session.status}`, 400);
  }

  const startDate = new Date(data.scheduled_start_at);
  const endDate = new Date(data.scheduled_end_at);
  const duration = data.duration_minutes || Math.max(1, Math.round((endDate - startDate) / 60000));

  await repo.updateSession(sessionId, {
    scheduled_start_at: data.scheduled_start_at,
    scheduled_end_at: data.scheduled_end_at,
    duration_minutes: duration,
    status: 'scheduled',
  });

  safeQueueNotification({
    type: 'in_app',
    event_type: 'live_session.rescheduled',
    event_id: String(sessionId),
    payload: {
      session_id: sessionId,
      course_id: session.course_id,
      title: session.title,
      scheduled_start_at: data.scheduled_start_at,
      reason: data.reschedule_reason || null,
    },
  });

  return repo.getSessionById(sessionId);
}

export async function cancelSession(sessionId, userId, userRole, cancellationReason) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);

  if (session.status === 'completed') {
    throw new LiveSessionServiceError('Cannot cancel a completed session', 400);
  }
  if (session.status === 'cancelled') {
    throw new LiveSessionServiceError('Session is already cancelled', 400);
  }

  await repo.updateSession(sessionId, {
    status: 'cancelled',
    cancellation_reason: cancellationReason,
  });

  safeQueueNotification({
    type: 'in_app',
    event_type: 'live_session.cancelled',
    event_id: String(sessionId),
    payload: {
      session_id: sessionId,
      course_id: session.course_id,
      title: session.title,
      reason: cancellationReason,
    },
  });

  return { success: true, message: 'Live session cancelled successfully' };
}

export async function startSession(sessionId, userId, userRole) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);

  if (session.status === 'live') {
    return session;
  }
  if (['completed', 'cancelled'].includes(session.status)) {
    throw new LiveSessionServiceError(`Cannot start a session that is ${session.status}`, 400);
  }

  const now = new Date();
  await repo.updateSession(sessionId, {
    status: 'live',
    actual_start_at: now,
  });

  safeQueueNotification({
    type: 'in_app',
    event_type: 'live_session.live',
    event_id: String(sessionId),
    payload: {
      session_id: sessionId,
      course_id: session.course_id,
      title: session.title,
    },
  });

  return repo.getSessionById(sessionId);
}

export async function endSession(sessionId, userId, userRole) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);

  if (session.status === 'completed') {
    throw new LiveSessionServiceError('Session is already completed', 400);
  }
  if (session.status === 'cancelled') {
    throw new LiveSessionServiceError('Cannot end a cancelled session', 400);
  }

  const now = new Date();
  await repo.updateSession(sessionId, {
    status: 'completed',
    actual_end_at: now,
  });

  // Reconcile attendance for all active attendees
  const attendances = await repo.listAttendanceForSession(sessionId);
  const sessionDurationSeconds = (session.duration_minutes || 60) * 60;

  for (const att of attendances) {
    let finalDuration = att.total_duration_seconds;
    // If student didn't explicitly trigger leave, close segment at actual_end_at
    if (!att.last_left_at || new Date(att.last_left_at) < new Date(att.last_joined_at)) {
      const segmentSeconds = Math.max(
        0,
        Math.round((now.getTime() - new Date(att.last_joined_at).getTime()) / 1000)
      );
      finalDuration += segmentSeconds;
    }

    const percentage = Math.min(
      100,
      Number(((finalDuration / sessionDurationSeconds) * 100).toFixed(2))
    );

    let status = 'absent';
    if (percentage >= ATTENDANCE_PRESENT_PERCENTAGE) {
      status = 'present';
    } else if (percentage >= ATTENDANCE_PARTIAL_PERCENTAGE) {
      status = 'partial';
    }

    await repo.updateAttendanceOnLeave(
      sessionId,
      att.user_id,
      now,
      finalDuration - att.total_duration_seconds,
      percentage,
      status
    );

    // If session is linked to a lesson and student was present, bridge to lesson progress
    if (session.lesson_id && status === 'present') {
      try {
        await repo.markLessonCompletedForStudent(session.lesson_id, att.user_id);
      } catch (err) {
        // Non-blocking progress sync
      }
    }
  }

  return repo.getSessionById(sessionId);
}

// ---------------------------------------------------------------------------
// 4. Student Join & Leave
// ---------------------------------------------------------------------------

export async function joinSession(sessionId, userId, userRole, clientMeta = {}) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertStudentCourseAndBatchAccess(userId, userRole, session);

  if (session.status === 'cancelled') {
    throw new LiveSessionServiceError('Cannot join: This live session has been cancelled', 400);
  }
  if (session.status === 'completed') {
    throw new LiveSessionServiceError(
      'Cannot join: This session has already completed. You can view the recording if available.',
      400
    );
  }

  const now = new Date();
  const startTime = new Date(session.scheduled_start_at);
  const joinWindowOpen = new Date(startTime.getTime() - JOIN_WINDOW_MINUTES_BEFORE * 60000);

  // If session is still scheduled and now is before the 15-minute window
  if (session.status === 'scheduled' && now < joinWindowOpen) {
    throw new LiveSessionServiceError(
      `Cannot join yet: Join window opens ${JOIN_WINDOW_MINUTES_BEFORE} minutes before scheduled start (${joinWindowOpen.toISOString()})`,
      400
    );
  }

  // Capacity check
  if (session.max_participants) {
    const activeCount = await repo.countActiveParticipantsInSession(sessionId);
    if (activeCount >= session.max_participants) {
      throw new LiveSessionServiceError('Session has reached maximum participant capacity', 403);
    }
  }

  // Record Join Event
  await repo.recordAttendanceEvent({
    session_id: sessionId,
    user_id: userId,
    event_type: 'join',
    event_timestamp: now,
    ip_address: clientMeta.ip || null,
    user_agent: clientMeta.userAgent || null,
  });

  // Upsert aggregated attendance record
  await repo.upsertAttendanceOnJoin(sessionId, userId, now);

  return {
    session_id: session.id,
    title: session.title,
    meeting_url: session.meeting_url,
    meeting_provider: session.meeting_provider,
    meeting_id: session.meeting_id,
    meeting_passcode: session.meeting_passcode,
    status: session.status,
    joined_at: now.toISOString(),
  };
}

export async function leaveSession(sessionId, userId, userRole, clientMeta = {}) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  const attendance = await repo.getAttendanceRecord(sessionId, userId);
  if (!attendance) {
    throw new LiveSessionServiceError('No active attendance record found for this session', 400);
  }

  const now = new Date();
  await repo.recordAttendanceEvent({
    session_id: sessionId,
    user_id: userId,
    event_type: 'leave',
    event_timestamp: now,
    ip_address: clientMeta.ip || null,
    user_agent: clientMeta.userAgent || null,
  });

  // Compute segment duration from last_joined_at
  const segmentSeconds = Math.max(
    0,
    Math.round((now.getTime() - new Date(attendance.last_joined_at).getTime()) / 1000)
  );

  const totalDuration = attendance.total_duration_seconds + segmentSeconds;
  const sessionDurationSeconds = (session.duration_minutes || 60) * 60;
  const percentage = Math.min(
    100,
    Number(((totalDuration / sessionDurationSeconds) * 100).toFixed(2))
  );

  let status = 'absent';
  if (percentage >= ATTENDANCE_PRESENT_PERCENTAGE) {
    status = 'present';
  } else if (percentage >= ATTENDANCE_PARTIAL_PERCENTAGE) {
    status = 'partial';
  }

  await repo.updateAttendanceOnLeave(
    sessionId,
    userId,
    now,
    segmentSeconds,
    percentage,
    status
  );

  return {
    success: true,
    message: 'Left live session successfully',
    total_duration_seconds: totalDuration,
    attendance_percentage: percentage,
    status,
  };
}

// ---------------------------------------------------------------------------
// 5. Recording Management
// ---------------------------------------------------------------------------

export async function updateRecording(sessionId, userId, userRole, data) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);

  const now = new Date();
  await repo.updateSession(sessionId, {
    recording_url: data.recording_url,
    recording_duration_minutes: data.recording_duration_minutes || session.duration_minutes,
    recording_available_at: now,
  });

  safeQueueNotification({
    type: 'in_app',
    event_type: 'live_session.recording_available',
    event_id: String(sessionId),
    payload: {
      session_id: sessionId,
      course_id: session.course_id,
      title: session.title,
    },
  });

  return repo.getSessionById(sessionId);
}

export async function getRecording(sessionId, userId, userRole) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertStudentCourseAndBatchAccess(userId, userRole, session);

  if (!session.recording_url) {
    throw new LiveSessionServiceError('Recording is not yet available for this session', 404);
  }

  return {
    session_id: session.id,
    title: session.title,
    recording_url: session.recording_url,
    recording_duration_minutes: session.recording_duration_minutes,
    recording_available_at: session.recording_available_at,
  };
}

// ---------------------------------------------------------------------------
// 6. Attendance Verification & Correction
// ---------------------------------------------------------------------------

export async function getSessionAttendance(sessionId, userId, userRole) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, session.course_id);
  const attendance = await repo.listAttendanceForSession(sessionId);
  return { session, attendance };
}

export async function getStudentAttendanceHistory(studentId, userId, userRole, query = {}) {
  const isSelf = Number(studentId) === Number(userId);
  const isStaff = ['admin', 'super_admin', 'instructor'].includes(userRole);

  if (!isSelf && !isStaff) {
    throw new LiveSessionServiceError('Forbidden: You can only view your own attendance history', 403);
  }

  const filters = {
    course_id: query.courseId,
    status: query.status,
    page: query.page || 1,
    limit: query.limit || 20,
  };

  const [history, total] = await Promise.all([
    repo.listStudentAttendanceHistory(studentId, filters),
    repo.countStudentAttendanceHistory(studentId, filters),
  ]);

  return { history, total, page: filters.page, limit: filters.limit };
}

export async function correctAttendance(sessionId, targetUserId, instructorId, userRole, status, reason) {
  const session = await repo.getSessionById(sessionId);
  if (!session) {
    throw new LiveSessionServiceError('Live session not found', 404);
  }

  await assertInstructorCourseManage(instructorId, userRole, session.course_id);

  const existing = await repo.getAttendanceRecord(sessionId, targetUserId);
  if (!existing) {
    throw new LiveSessionServiceError('Attendance record for this student does not exist', 404);
  }

  await repo.correctAttendance(sessionId, targetUserId, status, instructorId, reason);
  return { success: true, message: `Attendance updated to ${status} with correction log` };
}

// ---------------------------------------------------------------------------
// 7. Analytics
// ---------------------------------------------------------------------------

export async function getCourseSessionAnalytics(courseId, userId, userRole) {
  await assertInstructorCourseManage(userId, userRole, courseId);
  return repo.getCourseSessionAnalytics(courseId);
}

export async function getInstructorSessionAnalytics(instructorId, userId, userRole) {
  const isSelf = Number(instructorId) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);

  if (!isSelf && !isAdmin) {
    throw new LiveSessionServiceError('Forbidden: You can only view your own instructor session analytics', 403);
  }

  const assignedIds = await repo.getInstructorAssignedCourseIds(instructorId);
  return repo.getInstructorSessionAnalytics(instructorId, assignedIds);
}

export async function getStudentSessionAnalytics(studentId, userId, userRole) {
  const isSelf = Number(studentId) === Number(userId);
  const isStaff = ['admin', 'super_admin'].includes(userRole);

  if (!isSelf && !isStaff) {
    throw new LiveSessionServiceError('Forbidden: You can only view your own session analytics', 403);
  }

  return repo.getStudentSessionAnalytics(studentId);
}

export default {
  _setActiveRepo,
  _resetRepo,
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
};
