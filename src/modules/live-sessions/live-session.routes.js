import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateParams, validateQuery, validateBody } from '../../middleware/validate.js';
import {
  sessionIdParamSchema,
  courseIdParamSchema,
  sessionAndUserParamSchema,
  sessionListQuerySchema,
  instructorSessionQuerySchema,
  studentSessionQuerySchema,
  createSessionSchema,
  updateSessionSchema,
  rescheduleSessionSchema,
  cancelSessionSchema,
  updateRecordingSchema,
  correctAttendanceSchema,
} from './live-session.validation.js';
import * as controller from './live-session.controller.js';

// ---------------------------------------------------------------------------
// 1. Instructor Live Session Routes (Mounted at /api/instructor/live-sessions)
// ---------------------------------------------------------------------------

export const instructorLiveSessionRoutes = Router();
instructorLiveSessionRoutes.use(authenticate, authorize('instructor', 'admin', 'super_admin'));

// Scheduling & Listing
instructorLiveSessionRoutes.post(
  '/',
  validateBody(createSessionSchema),
  controller.scheduleSession
);

instructorLiveSessionRoutes.get(
  '/',
  validateQuery(instructorSessionQuerySchema),
  controller.listInstructorSessions
);

instructorLiveSessionRoutes.get('/analytics', controller.getInstructorSessionAnalytics);

instructorLiveSessionRoutes.get(
  '/courses/:courseId/analytics',
  validateParams(courseIdParamSchema),
  controller.getCourseSessionAnalytics
);

instructorLiveSessionRoutes.get(
  '/:sessionId',
  validateParams(sessionIdParamSchema),
  controller.getSessionDetails
);

instructorLiveSessionRoutes.put(
  '/:sessionId',
  validateParams(sessionIdParamSchema),
  validateBody(updateSessionSchema),
  controller.updateSession
);

// Lifecycle Transitions
instructorLiveSessionRoutes.post(
  '/:sessionId/reschedule',
  validateParams(sessionIdParamSchema),
  validateBody(rescheduleSessionSchema),
  controller.rescheduleSession
);

instructorLiveSessionRoutes.post(
  '/:sessionId/cancel',
  validateParams(sessionIdParamSchema),
  validateBody(cancelSessionSchema),
  controller.cancelSession
);

instructorLiveSessionRoutes.post(
  '/:sessionId/start',
  validateParams(sessionIdParamSchema),
  controller.startSession
);

instructorLiveSessionRoutes.post(
  '/:sessionId/end',
  validateParams(sessionIdParamSchema),
  controller.endSession
);

// Recording Management
instructorLiveSessionRoutes.put(
  '/:sessionId/recording',
  validateParams(sessionIdParamSchema),
  validateBody(updateRecordingSchema),
  controller.updateRecording
);

// Attendance
instructorLiveSessionRoutes.get(
  '/:sessionId/attendance',
  validateParams(sessionIdParamSchema),
  controller.getSessionAttendance
);

instructorLiveSessionRoutes.patch(
  '/:sessionId/attendance/:userId',
  validateParams(sessionAndUserParamSchema),
  validateBody(correctAttendanceSchema),
  controller.correctAttendance
);

// ---------------------------------------------------------------------------
// 2. Student Live Session Routes (Mounted at /api/student/live-sessions)
// ---------------------------------------------------------------------------

export const studentLiveSessionRoutes = Router();
studentLiveSessionRoutes.use(authenticate);

studentLiveSessionRoutes.get(
  '/',
  validateQuery(studentSessionQuerySchema),
  controller.listStudentSessions
);

studentLiveSessionRoutes.get(
  '/upcoming',
  validateQuery(studentSessionQuerySchema),
  (req, res, next) => {
    req.query.upcomingOnly = true;
    return controller.listStudentSessions(req, res, next);
  }
);

studentLiveSessionRoutes.get(
  '/history',
  validateQuery(studentSessionQuerySchema),
  (req, res, next) => {
    req.query.pastOnly = true;
    return controller.listStudentSessions(req, res, next);
  }
);

studentLiveSessionRoutes.get('/attendance', controller.getStudentAttendanceHistory);
studentLiveSessionRoutes.get('/analytics/me', controller.getStudentSessionAnalytics);

studentLiveSessionRoutes.get(
  '/:sessionId',
  validateParams(sessionIdParamSchema),
  controller.getSessionDetails
);

studentLiveSessionRoutes.post(
  '/:sessionId/join',
  validateParams(sessionIdParamSchema),
  controller.joinSession
);

studentLiveSessionRoutes.post(
  '/:sessionId/leave',
  validateParams(sessionIdParamSchema),
  controller.leaveSession
);

studentLiveSessionRoutes.get(
  '/:sessionId/recording',
  validateParams(sessionIdParamSchema),
  controller.getRecording
);

// ---------------------------------------------------------------------------
// 3. Admin Live Session Routes (Mounted at /api/admin/live-sessions)
// ---------------------------------------------------------------------------

export const adminLiveSessionRoutes = Router();
adminLiveSessionRoutes.use(authenticate, authorize('admin', 'super_admin'));

adminLiveSessionRoutes.get(
  '/',
  validateQuery(sessionListQuerySchema),
  controller.listInstructorSessions
);

adminLiveSessionRoutes.get(
  '/:sessionId',
  validateParams(sessionIdParamSchema),
  controller.getSessionDetails
);

adminLiveSessionRoutes.patch(
  '/:sessionId/attendance/:userId',
  validateParams(sessionAndUserParamSchema),
  validateBody(correctAttendanceSchema),
  controller.correctAttendance
);
