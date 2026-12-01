import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import {
  courseIdParamSchema,
  courseAndAssessmentParamSchema,
  studentAnalyticsQuerySchema,
  atRiskQuerySchema,
  trendsQuerySchema,
} from './instructor-analytics.validation.js';
import * as controller from './instructor-analytics.controller.js';

const router = Router();

// Strict security: Authenticated instructor or admin access only
router.use(authenticate, authorize('instructor', 'admin', 'super_admin'));

// 1. Dashboard Overview
router.get(
  '/dashboard',
  controller.getDashboardOverview
);

// 2. Instructor Courses Overview
router.get(
  '/courses',
  controller.getCoursesOverview
);

// 3. Detailed Single Course Analytics
router.get(
  '/courses/:courseId',
  validateParams(courseIdParamSchema),
  controller.getCourseDetailedAnalytics
);

// 4. Student Performance Analytics
router.get(
  '/courses/:courseId/students',
  validateParams(courseIdParamSchema),
  validateQuery(studentAnalyticsQuerySchema),
  controller.getCourseStudentsAnalytics
);

// 5. At-Risk Student Analysis
router.get(
  '/courses/:courseId/at-risk',
  validateParams(courseIdParamSchema),
  validateQuery(atRiskQuerySchema),
  controller.getCourseAtRiskStudents
);

// 6. Lesson & Curriculum Analytics
router.get(
  '/courses/:courseId/lessons',
  validateParams(courseIdParamSchema),
  controller.getCourseCurriculumAnalytics
);

// 7. Assessment Performance Analytics
router.get(
  '/courses/:courseId/assessments',
  validateParams(courseIdParamSchema),
  controller.getCourseAssessmentsAnalytics
);

// 8. Single Assessment Detailed Analytics
router.get(
  '/courses/:courseId/assessments/:assessmentId',
  validateParams(courseAndAssessmentParamSchema),
  controller.getSingleAssessmentDetailedAnalytics
);

// 9. Engagement Trends Analytics
router.get(
  '/courses/:courseId/engagement',
  validateParams(courseIdParamSchema),
  controller.getCourseEngagementAnalytics
);

// 10. Time-Series Trends Analytics
router.get(
  '/courses/:courseId/trends',
  validateParams(courseIdParamSchema),
  validateQuery(trendsQuerySchema),
  controller.getCourseTrendsAnalytics
);

export default router;
