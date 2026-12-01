import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateParams, validateQuery, validateBody } from '../../middleware/validate.js';
import {
  threadIdParamSchema,
  replyIdParamSchema,
  reportIdParamSchema,
  courseIdParamSchema,
  discussionListQuerySchema,
  instructorDiscussionQuerySchema,
  adminReportQuerySchema,
  createThreadSchema,
  updateThreadSchema,
  createReplySchema,
  updateReplySchema,
  acceptAnswerSchema,
  reopenThreadSchema,
  reportSchema,
  moderateContentSchema,
  updateThreadStatusSchema,
  pinThreadSchema,
} from './discussion.validation.js';
import * as controller from './discussion.controller.js';

// ---------------------------------------------------------------------------
// 1. Student & General Discussion Routes (Mounted at /api/discussions)
// ---------------------------------------------------------------------------

export const studentDiscussionRoutes = Router();
studentDiscussionRoutes.use(authenticate);

// Student analytics & course-level analytics
studentDiscussionRoutes.get('/analytics/me', controller.getStudentAnalytics);
studentDiscussionRoutes.get(
  '/courses/:courseId/analytics',
  validateParams(courseIdParamSchema),
  controller.getCourseAnalytics
);

// Discussion Threads CRUD
studentDiscussionRoutes.post(
  '/',
  validateBody(createThreadSchema),
  controller.createThread
);

studentDiscussionRoutes.get(
  '/',
  validateQuery(discussionListQuerySchema),
  controller.listThreads
);

studentDiscussionRoutes.get(
  '/:threadId',
  validateParams(threadIdParamSchema),
  controller.getThreadDetails
);

studentDiscussionRoutes.put(
  '/:threadId',
  validateParams(threadIdParamSchema),
  validateBody(updateThreadSchema),
  controller.updateThread
);

studentDiscussionRoutes.delete(
  '/:threadId',
  validateParams(threadIdParamSchema),
  controller.deleteThread
);

// Thread Status & Accepted Answers
studentDiscussionRoutes.post(
  '/:threadId/accept-answer',
  validateParams(threadIdParamSchema),
  validateBody(acceptAnswerSchema),
  controller.acceptAnswer
);

studentDiscussionRoutes.post(
  '/:threadId/reopen',
  validateParams(threadIdParamSchema),
  validateBody(reopenThreadSchema),
  controller.reopenThread
);

// Replies CRUD
studentDiscussionRoutes.post(
  '/:threadId/replies',
  validateParams(threadIdParamSchema),
  validateBody(createReplySchema),
  controller.createReply
);

studentDiscussionRoutes.put(
  '/replies/:replyId',
  validateParams(replyIdParamSchema),
  validateBody(updateReplySchema),
  controller.updateReply
);

studentDiscussionRoutes.delete(
  '/replies/:replyId',
  validateParams(replyIdParamSchema),
  controller.deleteReply
);

// Upvotes / Helpful
studentDiscussionRoutes.post(
  '/:threadId/upvote',
  validateParams(threadIdParamSchema),
  controller.toggleThreadUpvote
);

studentDiscussionRoutes.post(
  '/replies/:replyId/upvote',
  validateParams(replyIdParamSchema),
  controller.toggleReplyUpvote
);

// Moderation reporting
studentDiscussionRoutes.post(
  '/report',
  validateBody(reportSchema),
  controller.reportContent
);

// ---------------------------------------------------------------------------
// 2. Instructor Discussion Routes (Mounted at /api/instructor/discussions)
// ---------------------------------------------------------------------------

export const instructorDiscussionRoutes = Router();
instructorDiscussionRoutes.use(authenticate, authorize('instructor', 'admin', 'super_admin'));

instructorDiscussionRoutes.get(
  '/',
  validateQuery(instructorDiscussionQuerySchema),
  controller.listThreads
);

instructorDiscussionRoutes.get(
  '/unanswered',
  validateQuery(instructorDiscussionQuerySchema),
  (req, res, next) => {
    req.query.unansweredOnly = true;
    return controller.listThreads(req, res, next);
  }
);

instructorDiscussionRoutes.get('/analytics', controller.getInstructorAnalytics);

instructorDiscussionRoutes.post(
  '/:threadId/replies',
  validateParams(threadIdParamSchema),
  validateBody(createReplySchema),
  controller.createReply
);

instructorDiscussionRoutes.patch(
  '/:threadId/status',
  validateParams(threadIdParamSchema),
  validateBody(updateThreadStatusSchema),
  controller.updateThreadStatus
);

instructorDiscussionRoutes.patch(
  '/:threadId/pin',
  validateParams(threadIdParamSchema),
  validateBody(pinThreadSchema),
  controller.pinThread
);

instructorDiscussionRoutes.patch(
  '/:threadId/moderate',
  validateParams(threadIdParamSchema),
  validateBody(moderateContentSchema),
  controller.moderateThread
);

instructorDiscussionRoutes.patch(
  '/replies/:replyId/moderate',
  validateParams(replyIdParamSchema),
  validateBody(moderateContentSchema),
  controller.moderateReply
);

// ---------------------------------------------------------------------------
// 3. Admin Discussion Routes (Mounted at /api/admin/discussions)
// ---------------------------------------------------------------------------

export const adminDiscussionRoutes = Router();
adminDiscussionRoutes.use(authenticate, authorize('admin', 'super_admin'));

adminDiscussionRoutes.get(
  '/',
  validateQuery(discussionListQuerySchema),
  controller.listThreads
);

adminDiscussionRoutes.get(
  '/reports',
  validateQuery(adminReportQuerySchema),
  controller.listReports
);

adminDiscussionRoutes.patch(
  '/reports/:reportId',
  validateParams(reportIdParamSchema),
  controller.reviewReport
);

adminDiscussionRoutes.patch(
  '/:threadId/moderate',
  validateParams(threadIdParamSchema),
  validateBody(moderateContentSchema),
  controller.moderateThread
);

adminDiscussionRoutes.patch(
  '/replies/:replyId/moderate',
  validateParams(replyIdParamSchema),
  validateBody(moderateContentSchema),
  controller.moderateReply
);
