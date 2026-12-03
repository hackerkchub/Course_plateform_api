import { sendSuccess, sendPaginated } from '../../utils/response.js';
import * as discoveryService from './discovery.service.js';

/**
 * Controller: Get multi-section discovery feed.
 * GET /api/discovery
 */
export async function getDiscoveryFeed(req, res, next) {
  try {
    const userId = req.user?.id || null;
    const feed = await discoveryService.getDiscoveryFeed(userId, req.query);
    return sendSuccess(res, 'Discovery feed retrieved successfully', feed, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Controller: Get personalized (or cold-start) recommendations.
 * GET /api/discovery/recommendations
 * GET /api/courses/recommendations
 */
export async function getPersonalizedRecommendations(req, res, next) {
  try {
    const userId = req.user?.id || null;
    const result = await discoveryService.getPersonalizedRecommendations(userId, req.query);
    return sendPaginated(res, result.courses, result.page, result.limit, result.total, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Controller: Get popular courses.
 * GET /api/discovery/popular
 * GET /api/courses/popular
 */
export async function getPopularCourses(req, res, next) {
  try {
    const result = await discoveryService.getPopularCourses({
      ...req.query,
      userId: req.user?.id || null,
    });
    return sendPaginated(res, result.courses, result.page, result.limit, result.total, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Controller: Get trending courses.
 * GET /api/discovery/trending
 * GET /api/courses/trending
 */
export async function getTrendingCourses(req, res, next) {
  try {
    const result = await discoveryService.getTrendingCourses({
      ...req.query,
      userId: req.user?.id || null,
    });
    return sendPaginated(res, result.courses, result.page, result.limit, result.total, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Controller: Get related courses for a specified course.
 * GET /api/courses/:idOrSlug/related
 * GET /api/discovery/courses/:idOrSlug/related
 */
export async function getRelatedCourses(req, res, next) {
  try {
    const idOrSlug = req.params.idOrSlug || req.params.slug;
    const result = await discoveryService.getRelatedCourses(idOrSlug, {
      ...req.query,
      userId: req.user?.id || null,
    });
    return sendSuccess(res, 'Related courses retrieved successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export default {
  getDiscoveryFeed,
  getPersonalizedRecommendations,
  getPopularCourses,
  getTrendingCourses,
  getRelatedCourses,
};
