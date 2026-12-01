import path from 'node:path';
import fs from 'node:fs';
import * as service from './assignment.service.js';
import { sendSuccess, sendPaginated, sendError } from '../../utils/response.js';

// ---------------------------------------------------------------------------
// Instructor Controller Endpoints
// ---------------------------------------------------------------------------

export async function createAssignment(req, res, next) {
  try {
    const assignment = await service.createAssignment(req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Assignment created successfully', assignment, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function listInstructorAssignments(req, res, next) {
  try {
    const result = await service.listInstructorAssignments(req.user.id, req.user.role, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getInstructorAssignmentDetails(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const assignment = await service.getInstructorAssignmentDetails(req.user.id, req.user.role, assignmentId);
    return sendSuccess(res, 'Assignment details retrieved successfully', assignment, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function updateAssignment(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const updated = await service.updateAssignment(req.user.id, req.user.role, assignmentId, req.body);
    return sendSuccess(res, 'Assignment updated successfully', updated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function publishAssignment(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const published = await service.publishAssignment(req.user.id, req.user.role, assignmentId);
    return sendSuccess(res, 'Assignment published successfully', published, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function closeAssignment(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const closed = await service.closeAssignment(req.user.id, req.user.role, assignmentId);
    return sendSuccess(res, 'Assignment closed successfully', closed, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function archiveAssignment(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const archived = await service.archiveAssignment(req.user.id, req.user.role, assignmentId);
    return sendSuccess(res, 'Assignment archived successfully', archived, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function listSubmissionsForAssignment(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const result = await service.listSubmissionsForAssignment(req.user.id, req.user.role, assignmentId, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getInstructorSubmissionDetails(req, res, next) {
  try {
    const submissionId = parseInt(req.params.submissionId, 10);
    const submission = await service.getInstructorSubmissionDetails(req.user.id, req.user.role, submissionId);
    return sendSuccess(res, 'Submission details retrieved successfully', submission, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function evaluateSubmission(req, res, next) {
  try {
    const submissionId = parseInt(req.params.submissionId, 10);
    const evaluated = await service.evaluateSubmission(req.user.id, req.user.role, submissionId, req.body);
    return sendSuccess(res, 'Submission evaluated successfully', evaluated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAssignmentAnalytics(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const analytics = await service.getAssignmentAnalytics(req.user.id, req.user.role, assignmentId);
    return sendSuccess(res, 'Assignment analytics retrieved successfully', analytics, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Student Controller Endpoints
// ---------------------------------------------------------------------------

export async function listStudentAssignments(req, res, next) {
  try {
    const result = await service.listStudentAssignments(req.user.id, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getStudentAssignmentDetails(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const details = await service.getStudentAssignmentDetails(req.user.id, assignmentId);
    return sendSuccess(res, 'Assignment details retrieved successfully', details, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function submitAssignment(req, res, next) {
  try {
    const assignmentId = parseInt(req.params.assignmentId, 10);
    const submission = await service.submitAssignment(req.user.id, assignmentId, req.body);
    return sendSuccess(res, 'Assignment submitted successfully', submission, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getStudentSubmissionDetails(req, res, next) {
  try {
    const submissionId = parseInt(req.params.submissionId, 10);
    const submission = await service.getStudentSubmissionDetails(req.user.id, submissionId);
    return sendSuccess(res, 'Submission details retrieved successfully', submission, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Secure File Download Endpoint
// ---------------------------------------------------------------------------

export async function downloadSubmissionFile(req, res, next) {
  try {
    const submissionId = parseInt(req.params.submissionId, 10);
    const fileId = parseInt(req.params.fileId, 10);
    const fileInfo = await service.getSecureSubmissionFileDownload(
      req.user.id,
      req.user.role,
      submissionId,
      fileId
    );

    if (fs.existsSync(fileInfo.file_path)) {
      res.setHeader('Content-Type', fileInfo.mime_type);
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fileInfo.file_name)}"`);
      return res.sendFile(path.resolve(fileInfo.file_path));
    }

    return sendSuccess(res, 'File metadata retrieved successfully', fileInfo, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}
