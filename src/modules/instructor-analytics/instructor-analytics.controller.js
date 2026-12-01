import * as service from './instructor-analytics.service.js';
import { sendSuccess, sendPaginated, sendError } from '../../utils/response.js';

export async function getDashboardOverview(req, res, next) {
  try {
    const data = await service.getInstructorDashboardOverview(req.user.id, req.user.role);
    return sendSuccess(res, 'Instructor dashboard metrics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCoursesOverview(req, res, next) {
  try {
    const data = await service.getInstructorCoursesOverview(req.user.id, req.user.role);
    return sendSuccess(res, 'Instructor courses overview retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseDetailedAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const data = await service.getCourseDetailedAnalytics(req.user.id, req.user.role, courseId);
    return sendSuccess(res, 'Course detailed analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseStudentsAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const result = await service.getCourseStudentsAnalytics(req.user.id, req.user.role, courseId, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseAtRiskStudents(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const data = await service.getCourseAtRiskStudents(req.user.id, req.user.role, courseId, req.query);
    return sendSuccess(res, 'At-risk students report retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseCurriculumAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const data = await service.getCourseCurriculumAnalytics(req.user.id, req.user.role, courseId);
    return sendSuccess(res, 'Curriculum performance analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseAssessmentsAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const data = await service.getCourseAssessmentsAnalytics(req.user.id, req.user.role, courseId);
    return sendSuccess(res, 'Course assessments analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getSingleAssessmentDetailedAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const data = await service.getSingleAssessmentDetailedAnalytics(req.user.id, req.user.role, courseId, assessmentId);
    return sendSuccess(res, 'Detailed assessment analytics retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseEngagementAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const days = parseInt(req.query.days || '14', 10);
    const data = await service.getCourseEngagementAnalytics(req.user.id, req.user.role, courseId, days);
    return sendSuccess(res, 'Course engagement trends retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseTrendsAnalytics(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const data = await service.getCourseTrendsAnalytics(req.user.id, req.user.role, courseId, req.query);
    return sendSuccess(res, 'Course time-series trends retrieved successfully', data, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}
