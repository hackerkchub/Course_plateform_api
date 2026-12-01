import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import {
  courseIdParamSchema,
  lessonIdParamSchema,
  courseAndLessonParamSchema,
  updateLessonProgressSchema,
  startLessonSchema,
  completeLessonSchema,
  learningHistoryQuerySchema,
  learningDashboardQuerySchema,
} from './learning.validation.js';
import * as controller from './learning.controller.js';

const router = Router();

// All learning and progress operations strictly require authentication
router.use(authenticate);

// ---------------------------------------------------------------------------
// Student Learning Dashboard & Analytics Overview
// ---------------------------------------------------------------------------
router.get(
  '/learning-dashboard',
  validateQuery(learningDashboardQuerySchema),
  controller.getStudentLearningDashboard
);
router.get(
  '/dashboard',
  validateQuery(learningDashboardQuerySchema),
  controller.getStudentLearningDashboard
);

// ---------------------------------------------------------------------------
// Student Learning Activity History
// ---------------------------------------------------------------------------
router.get(
  '/learning-history',
  validateQuery(learningHistoryQuerySchema),
  controller.getStudentLearningHistory
);
router.get(
  '/activity',
  validateQuery(learningHistoryQuerySchema),
  controller.getStudentLearningHistory
);

// ---------------------------------------------------------------------------
// Course-Level Progress & Resume Learning
// ---------------------------------------------------------------------------
router.get(
  '/courses/:id/progress',
  validateParams(courseIdParamSchema),
  controller.getCourseProgress
);

router.get(
  '/courses/:id/resume',
  validateParams(courseIdParamSchema),
  controller.resumeCourseLearning
);

router.post(
  '/courses/:id/start',
  validateParams(courseIdParamSchema),
  controller.startCourse
);

// ---------------------------------------------------------------------------
// Nested Course Lesson Progress Actions
// ---------------------------------------------------------------------------
router.post(
  '/courses/:id/lessons/:lessonId/start',
  validateParams(courseAndLessonParamSchema),
  validateBody(startLessonSchema),
  controller.startLesson
);

router.post(
  '/courses/:id/lessons/:lessonId/complete',
  validateParams(courseAndLessonParamSchema),
  validateBody(completeLessonSchema),
  controller.completeLesson
);

router.post(
  '/courses/:id/lessons/:lessonId/progress',
  validateParams(courseAndLessonParamSchema),
  validateBody(updateLessonProgressSchema),
  controller.updateLessonProgress
);

router.patch(
  '/courses/:id/lessons/:lessonId/progress',
  validateParams(courseAndLessonParamSchema),
  validateBody(updateLessonProgressSchema),
  controller.updateLessonProgress
);

// ---------------------------------------------------------------------------
// Direct Lesson Actions (Convenience Shortcuts)
// ---------------------------------------------------------------------------
router.post(
  '/lessons/:lessonId/start',
  validateParams(lessonIdParamSchema),
  validateBody(startLessonSchema),
  controller.startLesson
);

router.post(
  '/lessons/:lessonId/complete',
  validateParams(lessonIdParamSchema),
  validateBody(completeLessonSchema),
  controller.completeLesson
);

router.patch(
  '/lessons/:lessonId/progress',
  validateParams(lessonIdParamSchema),
  validateBody(updateLessonProgressSchema),
  controller.updateLessonProgress
);

export default router;
