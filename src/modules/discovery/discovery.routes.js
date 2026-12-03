import { Router } from 'express';
import { optionalAuth } from '../../middleware/authenticate.js';
import { validateQuery, validateParams } from '../../middleware/validate.js';
import {
  discoveryFeedQuerySchema,
  recommendationQuerySchema,
  discoveryQuerySchema,
  courseIdOrSlugParamSchema,
} from './discovery.validation.js';
import * as controller from './discovery.controller.js';

const router = Router();

/**
 * @route   GET /api/discovery
 * @desc    Get multi-section discovery feed (recommended, popular, trending, beginner, recently added)
 * @access  Public (Optional Auth for personalization)
 */
router.get(
  '/',
  optionalAuth,
  validateQuery(discoveryFeedQuerySchema),
  controller.getDiscoveryFeed
);

/**
 * @route   GET /api/discovery/recommendations
 * @desc    Get personalized (or cold-start) recommendations with diversity
 * @access  Public (Optional Auth)
 */
router.get(
  '/recommendations',
  optionalAuth,
  validateQuery(recommendationQuerySchema),
  controller.getPersonalizedRecommendations
);

/**
 * @route   GET /api/discovery/popular
 * @desc    Get popular courses based on enrollments, views, and ratings
 * @access  Public
 */
router.get(
  '/popular',
  optionalAuth,
  validateQuery(discoveryQuerySchema),
  controller.getPopularCourses
);

/**
 * @route   GET /api/discovery/trending
 * @desc    Get trending courses based on rolling activity and trending badges
 * @access  Public
 */
router.get(
  '/trending',
  optionalAuth,
  validateQuery(discoveryQuerySchema),
  controller.getTrendingCourses
);

/**
 * @route   GET /api/discovery/courses/:idOrSlug/related
 * @desc    Get related courses based on subcategory, category, and skills
 * @access  Public
 */
router.get(
  '/courses/:idOrSlug/related',
  optionalAuth,
  validateParams(courseIdOrSlugParamSchema),
  controller.getRelatedCourses
);

export default router;
