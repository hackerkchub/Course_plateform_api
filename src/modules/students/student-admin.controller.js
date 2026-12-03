import { sendError, sendPaginated, sendSuccess } from '../../utils/response.js';
import { getAdminStudentProfile, searchAdminStudents } from './student-admin.service.js';

export async function listStudents(req, res, next) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const { items, total } = await searchAdminStudents({
      page,
      limit,
      search: req.query.search || '',
      status: req.query.status || 'all',
      course_id: req.query.course_id ? parseInt(req.query.course_id, 10) : undefined,
    });
    return sendPaginated(res, items, page, limit, total);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

export async function getStudentProfile(req, res, next) {
  try {
    const studentId = parseInt(req.params.id, 10);
    const profile = await getAdminStudentProfile(studentId);
    return sendSuccess(res, 'Student profile retrieved successfully', profile, 200);
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.message, [], err.statusCode);
    }
    next(err);
  }
}

export default {
  listStudents,
  getStudentProfile,
};
