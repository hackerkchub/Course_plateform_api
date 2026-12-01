import { sendSuccess } from '../../utils/response.js';
import * as service from './search-telemetry.service.js';

/**
 * Handles recording a search result click.
 * POST /api/search/clicks
 */
export async function recordClick(req, res, next) {
  try {
    const { search_id, course_id, result_position, search_source, query } = req.body;
    await service.recordSearchClick({
      searchId: search_id,
      userId: req.user?.id || null,
      courseId: course_id,
      resultPosition: result_position,
      source: search_source || 'global_search',
      query: query || null,
    });

    return sendSuccess(res, 'Search click recorded successfully', {
      search_id,
      course_id: Number(course_id),
      result_position: Number(result_position),
    }, 201);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Search analytics overview
 * GET /api/admin/analytics/search/overview
 */
export async function getSearchOverview(req, res, next) {
  try {
    const data = await service.getSearchOverview(req.query);
    return sendSuccess(res, 'Search analytics overview retrieved successfully', data, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Top search queries
 * GET /api/admin/analytics/search/top-queries
 */
export async function getTopSearchQueries(req, res, next) {
  try {
    const data = await service.getTopSearchQueries(req.query);
    return sendSuccess(res, 'Top search queries retrieved successfully', data, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Zero-result queries
 * GET /api/admin/analytics/search/zero-results
 */
export async function getZeroResultQueries(req, res, next) {
  try {
    const data = await service.getZeroResultQueries(req.query);
    return sendSuccess(res, 'Zero-result queries retrieved successfully', data, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Most clicked courses from search
 * GET /api/admin/analytics/search/clicked-courses
 */
export async function getMostClickedCourses(req, res, next) {
  try {
    const data = await service.getMostClickedCourses(req.query);
    return sendSuccess(res, 'Most clicked courses from search retrieved successfully', data, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Result position analysis
 * GET /api/admin/analytics/search/positions
 */
export async function getResultPositionAnalysis(req, res, next) {
  try {
    const data = await service.getResultPositionAnalysis(req.query);
    return sendSuccess(res, 'Result position analysis retrieved successfully', data, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Search trends
 * GET /api/admin/analytics/search/trends
 */
export async function getSearchTrends(req, res, next) {
  try {
    const data = await service.getSearchTrends(req.query);
    return sendSuccess(res, 'Search trends retrieved successfully', data, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * Admin: Cleanup telemetry older than specified days
 * POST /api/admin/analytics/search/cleanup
 */
export async function cleanupTelemetry(req, res, next) {
  try {
    const { days } = req.body || {};
    const result = await service.cleanupTelemetry(days);
    return sendSuccess(res, 'Search telemetry cleanup completed successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export default {
  recordClick,
  getSearchOverview,
  getTopSearchQueries,
  getZeroResultQueries,
  getMostClickedCourses,
  getResultPositionAnalysis,
  getSearchTrends,
  cleanupTelemetry,
};
