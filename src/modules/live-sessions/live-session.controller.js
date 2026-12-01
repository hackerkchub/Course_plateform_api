import * as service from './live-session.service.js';
import { sendSuccess, sendPaginated } from '../../utils/response.js';

// ---------------------------------------------------------------------------
// 1. Session CRUD & Lifecycle Controllers
// ---------------------------------------------------------------------------

export async function scheduleSession(req, res, next) {
  try {
    const session = await service.scheduleSession(req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Live session scheduled successfully', session, 201);
  } catch (err) {
    next(err);
  }
}

export async function getSessionDetails(req, res, next) {
  try {
    const session = await service.getSessionDetails(req.params.sessionId, req.user.id, req.user.role);
    return sendSuccess(res, 'Session details retrieved successfully', session, 200);
  } catch (err) {
    next(err);
  }
}

export async function listInstructorSessions(req, res, next) {
  try {
    const result = await service.listInstructorSessions(req.user.id, req.user.role, req.query);
    return sendPaginated(res, result.sessions, result.page, result.limit, result.total, 200);
  } catch (err) {
    next(err);
  }
}

export async function listStudentSessions(req, res, next) {
  try {
    const result = await service.listStudentSessions(req.user.id, req.user.role, req.query);
    return sendPaginated(res, result.sessions, result.page, result.limit, result.total, 200);
  } catch (err) {
    next(err);
  }
}

export async function updateSession(req, res, next) {
  try {
    const session = await service.updateSession(req.params.sessionId, req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Live session updated successfully', session, 200);
  } catch (err) {
    next(err);
  }
}

export async function rescheduleSession(req, res, next) {
  try {
    const session = await service.rescheduleSession(req.params.sessionId, req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Live session rescheduled successfully', session, 200);
  } catch (err) {
    next(err);
  }
}

export async function cancelSession(req, res, next) {
  try {
    const result = await service.cancelSession(
      req.params.sessionId,
      req.user.id,
      req.user.role,
      req.body.cancellation_reason
    );
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

export async function startSession(req, res, next) {
  try {
    const session = await service.startSession(req.params.sessionId, req.user.id, req.user.role);
    return sendSuccess(res, 'Live session started successfully', session, 200);
  } catch (err) {
    next(err);
  }
}

export async function endSession(req, res, next) {
  try {
    const session = await service.endSession(req.params.sessionId, req.user.id, req.user.role);
    return sendSuccess(res, 'Live session ended and attendance finalized', session, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 2. Student Join & Leave Controllers
// ---------------------------------------------------------------------------

export async function joinSession(req, res, next) {
  try {
    const result = await service.joinSession(req.params.sessionId, req.user.id, req.user.role, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    return sendSuccess(res, 'Joined live session successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

export async function leaveSession(req, res, next) {
  try {
    const result = await service.leaveSession(req.params.sessionId, req.user.id, req.user.role, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    return sendSuccess(res, result.message, result, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 3. Recording Controllers
// ---------------------------------------------------------------------------

export async function updateRecording(req, res, next) {
  try {
    const session = await service.updateRecording(req.params.sessionId, req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Recording details updated successfully', session, 200);
  } catch (err) {
    next(err);
  }
}

export async function getRecording(req, res, next) {
  try {
    const recording = await service.getRecording(req.params.sessionId, req.user.id, req.user.role);
    return sendSuccess(res, 'Recording details retrieved successfully', recording, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 4. Attendance Controllers
// ---------------------------------------------------------------------------

export async function getSessionAttendance(req, res, next) {
  try {
    const data = await service.getSessionAttendance(req.params.sessionId, req.user.id, req.user.role);
    return sendSuccess(res, 'Session attendance retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}

export async function getStudentAttendanceHistory(req, res, next) {
  try {
    const result = await service.getStudentAttendanceHistory(req.user.id, req.user.id, req.user.role, req.query);
    return sendPaginated(res, result.history, result.page, result.limit, result.total, 200);
  } catch (err) {
    next(err);
  }
}

export async function correctAttendance(req, res, next) {
  try {
    const result = await service.correctAttendance(
      req.params.sessionId,
      req.params.userId,
      req.user.id,
      req.user.role,
      req.body.status,
      req.body.correction_reason
    );
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 5. Analytics Controllers
// ---------------------------------------------------------------------------

export async function getCourseSessionAnalytics(req, res, next) {
  try {
    const data = await service.getCourseSessionAnalytics(req.params.courseId, req.user.id, req.user.role);
    return sendSuccess(res, 'Course live session analytics retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}

export async function getInstructorSessionAnalytics(req, res, next) {
  try {
    const data = await service.getInstructorSessionAnalytics(req.user.id, req.user.id, req.user.role);
    return sendSuccess(res, 'Instructor live session analytics retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}

export async function getStudentSessionAnalytics(req, res, next) {
  try {
    const data = await service.getStudentSessionAnalytics(req.user.id, req.user.id, req.user.role);
    return sendSuccess(res, 'Student live session analytics retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}
