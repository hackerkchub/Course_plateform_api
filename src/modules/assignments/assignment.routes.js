import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateParams, validateQuery, validateBody } from '../../middleware/validate.js';
import {
  assignmentIdParamSchema,
  submissionIdParamSchema,
  fileDownloadParamSchema,
  instructorAssignmentQuerySchema,
  studentAssignmentQuerySchema,
  submissionListQuerySchema,
  createAssignmentSchema,
  updateAssignmentSchema,
  createSubmissionSchema,
  evaluateSubmissionSchema,
} from './assignment.validation.js';
import * as controller from './assignment.controller.js';

// ---------------------------------------------------------------------------
// 1. Instructor Assignment Routes (Mounted at /api/instructor/assignments)
// ---------------------------------------------------------------------------

export const instructorAssignmentRoutes = Router();
instructorAssignmentRoutes.use(authenticate, authorize('instructor', 'admin', 'super_admin'));

instructorAssignmentRoutes.post(
  '/',
  validateBody(createAssignmentSchema),
  controller.createAssignment
);

instructorAssignmentRoutes.get(
  '/',
  validateQuery(instructorAssignmentQuerySchema),
  controller.listInstructorAssignments
);

instructorAssignmentRoutes.get(
  '/:assignmentId',
  validateParams(assignmentIdParamSchema),
  controller.getInstructorAssignmentDetails
);

instructorAssignmentRoutes.patch(
  '/:assignmentId',
  validateParams(assignmentIdParamSchema),
  validateBody(updateAssignmentSchema),
  controller.updateAssignment
);

instructorAssignmentRoutes.post(
  '/:assignmentId/publish',
  validateParams(assignmentIdParamSchema),
  controller.publishAssignment
);

instructorAssignmentRoutes.post(
  '/:assignmentId/close',
  validateParams(assignmentIdParamSchema),
  controller.closeAssignment
);

instructorAssignmentRoutes.post(
  '/:assignmentId/archive',
  validateParams(assignmentIdParamSchema),
  controller.archiveAssignment
);

instructorAssignmentRoutes.get(
  '/:assignmentId/submissions',
  validateParams(assignmentIdParamSchema),
  validateQuery(submissionListQuerySchema),
  controller.listSubmissionsForAssignment
);

instructorAssignmentRoutes.get(
  '/submissions/:submissionId',
  validateParams(submissionIdParamSchema),
  controller.getInstructorSubmissionDetails
);

instructorAssignmentRoutes.post(
  '/submissions/:submissionId/evaluate',
  validateParams(submissionIdParamSchema),
  validateBody(evaluateSubmissionSchema),
  controller.evaluateSubmission
);

instructorAssignmentRoutes.get(
  '/:assignmentId/analytics',
  validateParams(assignmentIdParamSchema),
  controller.getAssignmentAnalytics
);

// ---------------------------------------------------------------------------
// 2. Student Assignment Routes (Mounted at /api/student/assignments)
// ---------------------------------------------------------------------------

export const studentAssignmentRoutes = Router();
studentAssignmentRoutes.use(authenticate);

studentAssignmentRoutes.get(
  '/',
  validateQuery(studentAssignmentQuerySchema),
  controller.listStudentAssignments
);

studentAssignmentRoutes.get(
  '/:assignmentId',
  validateParams(assignmentIdParamSchema),
  controller.getStudentAssignmentDetails
);

studentAssignmentRoutes.post(
  '/:assignmentId/submissions',
  validateParams(assignmentIdParamSchema),
  validateBody(createSubmissionSchema),
  controller.submitAssignment
);

studentAssignmentRoutes.get(
  '/submissions/:submissionId',
  validateParams(submissionIdParamSchema),
  controller.getStudentSubmissionDetails
);

// ---------------------------------------------------------------------------
// 3. Shared Secure File Download Routes (Mounted at /api/assignments)
// ---------------------------------------------------------------------------

export const assignmentFileRoutes = Router();
assignmentFileRoutes.use(authenticate);

assignmentFileRoutes.get(
  '/submissions/:submissionId/files/:fileId/download',
  validateParams(fileDownloadParamSchema),
  controller.downloadSubmissionFile
);
