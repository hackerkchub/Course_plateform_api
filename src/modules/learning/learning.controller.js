import * as service from './learning.service.js';
import { sendSuccess, sendPaginated, sendError } from '../../utils/response.js';

/**
 * Helper to extract client IP address.
 * @param {import('express').Request} req
 * @returns {string}
 */
function getClientIp(req) {
  return req?.ip || req?.connection?.remoteAddress || req?.headers?.['x-forwarded-for'] || '127.0.0.1';
}

/**
 * POST /api/me/courses/:id/start
 * Starts learning a course for the first time.
 */
export async function startCourse(req, res, next) {
  try {
    const courseId = parseInt(req.params.id, 10);
    const ip = getClientIp(req);
    const result = await service.startCourse(req.user.id, courseId, ip);
    return sendSuccess(res, 'Course learning started successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * GET /api/me/courses/:id/progress
 * Retrieves comprehensive course progress and module breakdown.
 */
export async function getCourseProgress(req, res, next) {
  try {
    const courseId = parseInt(req.params.id, 10);
    const result = await service.getCourseProgress(req.user.id, courseId);
    return sendSuccess(res, 'Course progress retrieved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * GET /api/me/courses/:id/resume
 * Resumes course learning and returns the exact lesson to continue.
 */
export async function resumeCourseLearning(req, res, next) {
  try {
    const courseId = parseInt(req.params.id, 10);
    const ip = getClientIp(req);
    const result = await service.resumeCourseLearning(req.user.id, courseId, ip);
    return sendSuccess(res, 'Learning session resumed successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * POST /api/me/courses/:id/lessons/:lessonId/start
 * POST /api/me/lessons/:lessonId/start
 * Starts a lesson and initializes progress.
 */
export async function startLesson(req, res, next) {
  try {
    const courseId = req.params.id ? parseInt(req.params.id, 10) : null;
    const lessonId = parseInt(req.params.lessonId, 10);
    const ip = getClientIp(req);
    const result = await service.startLesson(req.user.id, courseId, lessonId, req.body || {}, ip);
    return sendSuccess(res, 'Lesson started successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * POST /api/me/courses/:id/lessons/:lessonId/progress
 * PATCH /api/me/courses/:id/lessons/:lessonId/progress
 * Updates lesson progress position and optional completion.
 */
export async function updateLessonProgress(req, res, next) {
  try {
    const courseId = req.params.id ? parseInt(req.params.id, 10) : null;
    const lessonId = parseInt(req.params.lessonId, 10);
    const ip = getClientIp(req);
    const result = await service.updateLessonProgress(req.user.id, courseId, lessonId, req.body || {}, ip);
    return sendSuccess(res, 'Progress saved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * POST /api/me/courses/:id/lessons/:lessonId/complete
 * POST /api/me/lessons/:lessonId/complete
 * Explicitly marks a lesson as complete.
 */
export async function completeLesson(req, res, next) {
  try {
    const courseId = req.params.id ? parseInt(req.params.id, 10) : null;
    const lessonId = parseInt(req.params.lessonId, 10);
    const ip = getClientIp(req);
    const result = await service.completeLesson(req.user.id, courseId, lessonId, req.body || {}, ip);
    return sendSuccess(res, 'Lesson completed successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * GET /api/me/learning-dashboard
 * GET /api/me/dashboard
 * Retrieves student learning dashboard overview.
 */
export async function getStudentLearningDashboard(req, res, next) {
  try {
    const result = await service.getStudentLearningDashboard(req.user.id, req.query);
    return sendSuccess(res, 'Learning dashboard data retrieved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

/**
 * GET /api/me/learning-history
 * GET /api/me/activity
 * Retrieves paginated learning activity history.
 */
export async function getStudentLearningHistory(req, res, next) {
  try {
    const result = await service.getStudentLearningHistory(req.user.id, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

export default {
  startCourse,
  getCourseProgress,
  resumeCourseLearning,
  startLesson,
  updateLessonProgress,
  completeLesson,
  getStudentLearningDashboard,
  getStudentLearningHistory,
};
