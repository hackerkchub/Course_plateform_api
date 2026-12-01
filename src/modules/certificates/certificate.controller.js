import * as service from './certificate.service.js';
import { sendSuccess, sendPaginated, sendError } from '../../utils/response.js';

function getClientIp(req) {
  return req?.ip || req?.connection?.remoteAddress || req?.headers?.['x-forwarded-for'] || '127.0.0.1';
}

// ---------------------------------------------------------------------------
// Public Certificate Verification
// ---------------------------------------------------------------------------

export async function verifyCertificate(req, res, next) {
  try {
    const { identifier } = req.params;
    const ip = getClientIp(req);
    const result = await service.verifyCertificate(identifier, ip);

    if (result.status === 'not_found') {
      return sendError(res, result.message, [], 404);
    }

    return sendSuccess(res, result.message, result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Student Certificate Handlers
// ---------------------------------------------------------------------------

export async function getMyCertificates(req, res, next) {
  try {
    const result = await service.getStudentCertificates(req.user.id, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getMyEligibleCertificates(req, res, next) {
  try {
    const result = await service.getStudentEligibleCourses(req.user.id);
    return sendSuccess(res, 'Eligible courses retrieved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCertificateById(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const certificate = await service.getStudentCertificateById(certificateId, req.user.id);
    return sendSuccess(res, 'Certificate details retrieved successfully', certificate, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function claimCertificate(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const ip = getClientIp(req);
    const certificate = await service.claimStudentCertificate(req.user.id, courseId, ip);
    return sendSuccess(res, 'Certificate issued successfully', certificate, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function finalizeCourseCompletion(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const ip = getClientIp(req);
    const result = await service.finalizeCourseCompletion(req.user.id, courseId, ip);
    return sendSuccess(res, 'Course completion evaluated and finalized', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function downloadCertificatePdf(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const { buffer, filename, contentType } = await service.downloadCertificatePdf(
      certificateId,
      req.user.id,
      req.user.role
    );

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(buffer);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Admin Certificate Handlers
// ---------------------------------------------------------------------------

export async function getAdminCertificates(req, res, next) {
  try {
    const result = await service.getAdminCertificates(req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAdminCertificateById(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const certificate = await service.getAdminCertificateById(certificateId);
    return sendSuccess(res, 'Certificate details retrieved successfully', certificate, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function issueCertificateAdmin(req, res, next) {
  try {
    const ip = getClientIp(req);
    const certificate = await service.issueCertificateForEnrollment({
      enrollmentId: req.body.enrollment_id,
      userId: req.body.user_id,
      courseId: req.body.course_id,
      issuedBy: req.user.id,
      ipAddress: ip,
    });
    return sendSuccess(res, 'Certificate issued successfully by admin', certificate, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function revokeCertificateAdmin(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const { reason } = req.body;
    const ip = getClientIp(req);
    const revoked = await service.revokeCertificate(certificateId, reason, req.user.id, ip);
    return sendSuccess(res, 'Certificate revoked successfully', revoked, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseEligibilityAdmin(req, res, next) {
  try {
    const userId = parseInt(req.query.user_id, 10);
    const courseId = parseInt(req.query.course_id, 10);
    const eligibility = await service.checkUserCourseEligibility(userId, courseId);
    return sendSuccess(res, 'Course completion eligibility retrieved successfully', eligibility, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}
