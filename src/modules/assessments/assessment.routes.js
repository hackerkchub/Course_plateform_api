import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import {
  assessmentIdParamSchema,
  questionIdParamSchema,
  attemptIdParamSchema,
  courseIdParamSchema,
  attemptAndQuestionParamSchema,
  createQuestionSchema,
  updateQuestionSchema,
  createAssessmentSchema,
  updateAssessmentSchema,
  assignQuestionsSchema,
  reorderQuestionsSchema,
  saveAnswerSchema,
  submitAttemptSchema,
  manualEvaluateSchema,
  assessmentQuerySchema,
  questionQuerySchema,
  attemptQuerySchema,
} from './assessment.validation.js';
import * as controller from './assessment.controller.js';

// ---------------------------------------------------------------------------
// 1. Student Assessment Routes
// ---------------------------------------------------------------------------
const studentAssessmentRoutes = Router();

// Course assessments listing
studentAssessmentRoutes.get(
  '/courses/:courseId/assessments',
  authenticate,
  validateParams(courseIdParamSchema),
  controller.getCourseAssessments
);

// Assessment details before starting
studentAssessmentRoutes.get(
  '/assessments/:assessmentId',
  authenticate,
  validateParams(assessmentIdParamSchema),
  controller.getAssessmentStudentDetails
);

// Start or resume assessment attempt
studentAssessmentRoutes.post(
  '/assessments/:assessmentId/start',
  authenticate,
  validateParams(assessmentIdParamSchema),
  controller.startAssessmentAttempt
);

// Save in-progress answer
studentAssessmentRoutes.post(
  '/assessments/attempts/:attemptId/answers',
  authenticate,
  validateParams(attemptIdParamSchema),
  validateBody(saveAnswerSchema),
  controller.saveStudentAnswer
);

// Submit assessment attempt
studentAssessmentRoutes.post(
  '/assessments/attempts/:attemptId/submit',
  authenticate,
  validateParams(attemptIdParamSchema),
  validateBody(submitAttemptSchema),
  controller.submitAssessmentAttempt
);

// View evaluated results / review mode
studentAssessmentRoutes.get(
  '/assessments/attempts/:attemptId/result',
  authenticate,
  validateParams(attemptIdParamSchema),
  controller.getAttemptResult
);

// ---------------------------------------------------------------------------
// 2. Student Assessment History Routes (/api/me/assessments)
// ---------------------------------------------------------------------------
const studentMeAssessmentRoutes = Router();
studentMeAssessmentRoutes.use(authenticate);

studentMeAssessmentRoutes.get(
  '/',
  validateQuery(attemptQuerySchema),
  controller.getStudentAssessmentsHistory
);

studentMeAssessmentRoutes.get(
  '/history',
  validateQuery(attemptQuerySchema),
  controller.getStudentAssessmentsHistory
);

// ---------------------------------------------------------------------------
// 3. Admin & Instructor Question Bank Routes (/api/admin/questions)
// ---------------------------------------------------------------------------
const adminQuestionRoutes = Router();
adminQuestionRoutes.use(authenticate, authorize('admin', 'super_admin', 'instructor'));

adminQuestionRoutes.post(
  '/',
  validateBody(createQuestionSchema),
  controller.createQuestion
);

adminQuestionRoutes.get(
  '/',
  validateQuery(questionQuerySchema),
  controller.getQuestions
);

adminQuestionRoutes.get(
  '/:questionId',
  validateParams(questionIdParamSchema),
  controller.getQuestionById
);

adminQuestionRoutes.patch(
  '/:questionId',
  validateParams(questionIdParamSchema),
  validateBody(updateQuestionSchema),
  controller.updateQuestion
);

adminQuestionRoutes.delete(
  '/:questionId',
  validateParams(questionIdParamSchema),
  controller.archiveQuestion
);

// ---------------------------------------------------------------------------
// 4. Admin & Instructor Assessment Routes (/api/admin/assessments)
// ---------------------------------------------------------------------------
const adminAssessmentRoutes = Router();
adminAssessmentRoutes.use(authenticate, authorize('admin', 'super_admin', 'instructor'));

adminAssessmentRoutes.post(
  '/',
  validateBody(createAssessmentSchema),
  controller.createAssessment
);

adminAssessmentRoutes.get(
  '/',
  validateQuery(assessmentQuerySchema),
  controller.getAssessments
);

adminAssessmentRoutes.get(
  '/:assessmentId',
  validateParams(assessmentIdParamSchema),
  controller.getAssessmentAdmin
);

adminAssessmentRoutes.patch(
  '/:assessmentId',
  validateParams(assessmentIdParamSchema),
  validateBody(updateAssessmentSchema),
  controller.updateAssessment
);

adminAssessmentRoutes.delete(
  '/:assessmentId',
  validateParams(assessmentIdParamSchema),
  controller.archiveAssessment
);

adminAssessmentRoutes.post(
  '/:assessmentId/questions',
  validateParams(assessmentIdParamSchema),
  validateBody(assignQuestionsSchema),
  controller.assignQuestions
);

adminAssessmentRoutes.delete(
  '/:assessmentId/questions/:questionId',
  validateParams(
    assessmentIdParamSchema.and(questionIdParamSchema)
  ),
  controller.removeQuestion
);

adminAssessmentRoutes.patch(
  '/:assessmentId/questions/reorder',
  validateParams(assessmentIdParamSchema),
  validateBody(reorderQuestionsSchema),
  controller.reorderQuestions
);

// ---------------------------------------------------------------------------
// 5. Admin & Instructor Attempts & Grading Routes (/api/admin/attempts)
// ---------------------------------------------------------------------------
const adminAttemptRoutes = Router();
adminAttemptRoutes.use(authenticate, authorize('admin', 'super_admin', 'instructor'));

adminAttemptRoutes.get(
  '/:attemptId',
  validateParams(attemptIdParamSchema),
  controller.getAttemptReviewAdmin
);

adminAttemptRoutes.post(
  '/:attemptId/questions/:questionId/grade',
  validateParams(attemptAndQuestionParamSchema),
  validateBody(manualEvaluateSchema),
  controller.manuallyGradeAnswer
);

export {
  studentAssessmentRoutes,
  studentMeAssessmentRoutes,
  adminQuestionRoutes,
  adminAssessmentRoutes,
  adminAttemptRoutes,
};
