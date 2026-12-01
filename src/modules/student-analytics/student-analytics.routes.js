import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import {
  courseIdParamSchema,
  activityQuerySchema,
  performanceQuerySchema,
} from './student-analytics.validation.js';
import * as controller from './student-analytics.controller.js';

const router = Router();

// Strict security: Authenticated student or user access only
router.use(authenticate);

// 1. Dashboard Overview
router.get(
  '/dashboard',
  controller.getDashboard
);

// 2. Course-Wise Analytics List
router.get(
  '/courses',
  controller.getCourses
);

// 3. Single Course Detailed Personal Analytics
router.get(
  '/courses/:courseId',
  validateParams(courseIdParamSchema),
  controller.getCourseDetails
);

// 4. Assessment Performance & Trends
router.get(
  '/performance',
  validateQuery(performanceQuerySchema),
  controller.getPerformance
);

// 5. Weak Topics, Mastered Topics & Learning Insights
router.get(
  '/insights',
  validateQuery(performanceQuerySchema),
  controller.getInsights
);

// 6. Learning Activity History & Streaks
router.get(
  '/activity',
  validateQuery(activityQuerySchema),
  controller.getActivity
);

// 7. Learning Milestones & Achievements
router.get(
  '/milestones',
  controller.getMilestones
);

// 8. Personalized Learning Recommendations
router.get(
  '/recommendations',
  controller.getRecommendations
);

export default router;
