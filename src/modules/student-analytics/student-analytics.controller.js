import * as service from './student-analytics.service.js';
import { sendSuccess, sendError } from '../../utils/response.js';

/**
 * 1. GET /api/student/analytics/dashboard
 * Retrieves comprehensive student analytics dashboard.
 */
export async function getDashboard(req, res, next) {
  try {
    const data = await service.getStudentDashboardAnalytics(req.user.id);
    return sendSuccess(res, 'Student dashboard analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 2. GET /api/student/analytics/courses
 * Retrieves course-wise analytics for all enrolled courses.
 */
export async function getCourses(req, res, next) {
  try {
    const data = await service.getStudentCoursesAnalytics(req.user.id);
    return sendSuccess(res, 'Student courses analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 3. GET /api/student/analytics/courses/:courseId
 * Retrieves detailed personal analytics for a specific course.
 */
export async function getCourseDetails(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const data = await service.getStudentCourseDetailedAnalytics(req.user.id, courseId);
    return sendSuccess(res, 'Course detailed analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 4. GET /api/student/analytics/performance
 * Retrieves assessment performance metrics and chronological trends.
 */
export async function getPerformance(req, res, next) {
  try {
    const data = await service.getStudentPerformanceAnalytics(req.user.id, req.query);
    return sendSuccess(res, 'Student assessment performance analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 5. GET /api/student/analytics/insights
 * Retrieves weak topics, mastered topics, and actionable learning insights.
 */
export async function getInsights(req, res, next) {
  try {
    const data = await service.getStudentInsightsAnalytics(req.user.id, req.query);
    return sendSuccess(res, 'Student learning insights and topic analysis retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 6. GET /api/student/analytics/activity
 * Retrieves paginated learning activity history with streaks.
 */
export async function getActivity(req, res, next) {
  try {
    const data = await service.getStudentActivityAnalytics(req.user.id, req.query);
    return sendSuccess(res, 'Student learning activity log retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 7. GET /api/student/analytics/milestones
 * Retrieves earned, in-progress, and locked student milestones.
 */
export async function getMilestones(req, res, next) {
  try {
    const data = await service.getStudentMilestonesAnalytics(req.user.id);
    return sendSuccess(res, 'Student learning milestones retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

/**
 * 8. GET /api/student/analytics/recommendations
 * Retrieves prioritized, personalized next-step learning recommendations.
 */
export async function getRecommendations(req, res, next) {
  try {
    const data = await service.getStudentRecommendations(req.user.id);
    return sendSuccess(res, 'Student recommendations retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}
