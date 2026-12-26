import * as service from './certificate.service.js';
import * as templateService from './certificate-template.service.js';
import {
  getDirectorSignatureStatus,
  saveDirectorSignatureAsset,
  removeDirectorSignatureAsset,
} from '../uploads/upload.service.js';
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
      req.user.role,
      { permissions: req.user.permissions }
    );

    const headerFilename = String(filename || 'certificate.pdf').replace(/[\r\n"\\/]/g, '_');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${headerFilename}"`);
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
    const result = await service.getAdminCertificates(req.query, req.user);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAdminCertificateById(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const certificate = await service.getAdminCertificateById(certificateId, req.user);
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
      templateId: req.body.template_id,
      templateVersionId: req.body.template_version_id,
      issuanceMode: req.body.issuance_mode || 'admin',
      issuedBy: req.user.id,
      ipAddress: ip,
      actor: req.user,
    });
    return sendSuccess(res, 'Certificate issued successfully by admin', certificate, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function previewManualCertificateAdmin(req, res, next) {
  try {
    const { buffer, filename, contentType } = await service.previewManualCertificatePdf(
      req.body,
      req.user
    );
    const headerFilename = String(filename || 'preview-certificate.pdf').replace(/[\r\n"\\/]/g, '_');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${headerFilename}"`);
    return res.status(200).send(buffer);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function manualIssueCertificateAdmin(req, res, next) {
  try {
    const ip = getClientIp(req);
    const certificate = await service.manualIssueCertificate(
      req.body,
      req.user.id,
      ip,
      req.user
    );
    return sendSuccess(res, 'Certificate manually created and issued successfully', certificate, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function reissueCertificateAdmin(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const ip = getClientIp(req);
    const reissued = await service.reissueCertificate(
      certificateId,
      req.body,
      req.user.id,
      ip,
      req.user
    );
    return sendSuccess(res, 'Certificate reissued successfully', reissued, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCertificateReissueHistoryAdmin(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const history = await service.getCertificateReissueHistory(certificateId, req.user);
    return sendSuccess(res, 'Certificate reissue history retrieved successfully', history, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCertificateAuditLogsAdmin(req, res, next) {
  try {
    const certificateId = parseInt(req.params.certificateId, 10);
    const result = await service.getCertificateAuditHistory(certificateId, req.query, req.user);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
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
    const revoked = await service.revokeCertificate(certificateId, reason, req.user.id, ip, req.user);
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
    const eligibility = await service.checkUserCourseEligibility(userId, courseId, req.user);
    return sendSuccess(res, 'Course completion eligibility retrieved successfully', eligibility, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Admin Certificate Template & Version Handlers
// ---------------------------------------------------------------------------

export async function listCertificateTemplates(req, res, next) {
  try {
    const result = await templateService.listTemplates(req.query, req.user);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function createCertificateTemplate(req, res, next) {
  try {
    const result = await templateService.createTemplate(req.body, req.user, getClientIp(req));
    return sendSuccess(res, 'Certificate template created successfully', result, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCertificateTemplateById(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const template = await templateService.getTemplateDetails(templateId, req.user);
    return sendSuccess(res, 'Certificate template details retrieved successfully', template, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function updateCertificateTemplate(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const updated = await templateService.updateTemplateMetadata(
      templateId,
      req.body,
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Certificate template updated successfully', updated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function archiveCertificateTemplate(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const archived = await templateService.archiveTemplate(templateId, req.user, getClientIp(req));
    return sendSuccess(res, 'Certificate template archived successfully', archived, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function setDefaultCertificateTemplate(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const updated = await templateService.setDefaultTemplate(templateId, req.user, getClientIp(req));
    return sendSuccess(res, 'Default certificate template updated successfully', updated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getTemplateVersions(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const versions = await templateService.getVersionHistory(templateId, req.user);
    return sendSuccess(res, 'Template versions retrieved successfully', versions, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function createTemplateDraftVersion(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const version = await templateService.createDraftVersion(
      templateId,
      req.body,
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Draft template version created successfully', version, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function updateTemplateDraftVersion(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const versionId = parseInt(req.params.versionId, 10);
    const version = await templateService.updateDraftVersion(
      templateId,
      versionId,
      req.body,
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Draft template version updated successfully', version, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function previewTemplateVersion(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const versionId = parseInt(req.params.versionId, 10);
    const { buffer, filename, contentType } = await templateService.previewDraftVersion(
      templateId,
      versionId,
      req.body?.sample_data || req.body || {},
      req.user
    );

    const safeFilename = String(filename || 'preview.pdf').replace(/[\r\n"\\/]/g, '_');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(buffer);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function publishTemplateVersion(req, res, next) {
  try {
    const templateId = parseInt(req.params.templateId, 10);
    const versionId = parseInt(req.params.versionId, 10);
    const result = await templateService.publishTemplateVersion(
      templateId,
      versionId,
      req.body || {},
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Template version published successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Admin Course-Certificate Mapping Handlers
// ---------------------------------------------------------------------------

export async function listCourseCertificateMappings(req, res, next) {
  try {
    const result = await templateService.listCourseMappings(req.query, req.user);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getCourseCertificateMapping(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const mapping = await templateService.getCourseMapping(courseId, req.user);
    return sendSuccess(res, 'Course certificate mapping retrieved successfully', mapping, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function upsertCourseCertificateMapping(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const mapping = await templateService.upsertCourseMapping(
      courseId,
      req.body,
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Course certificate mapping saved successfully', mapping, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function updateCourseCertificateMappingStatus(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const updated = await templateService.updateCourseMappingStatus(
      courseId,
      req.body.mapping_status,
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Course certificate mapping status updated successfully', updated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function deleteCourseCertificateMapping(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const removed = await templateService.removeCourseMapping(
      courseId,
      req.user,
      getClientIp(req)
    );
    return sendSuccess(res, 'Course certificate mapping removed successfully', removed, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Reusable Institutional Director Signature Asset Handlers
// ---------------------------------------------------------------------------

export async function getDirectorSignatureStatusAdmin(_req, res, next) {
  try {
    const status = getDirectorSignatureStatus();
    return sendSuccess(res, 'Director signature status retrieved successfully', status, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function uploadDirectorSignatureAdmin(req, res, next) {
  try {
    if (!req.file) {
      return sendError(res, 'No signature file uploaded. Please attach PNG or JPEG under the "file" field.', [], 400);
    }
    const status = await saveDirectorSignatureAsset({
      file: req.file,
      user: req.user,
      ip: getClientIp(req),
    });
    return sendSuccess(res, 'Director signature uploaded successfully', status, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function deleteDirectorSignatureAdmin(req, res, next) {
  try {
    const status = await removeDirectorSignatureAsset({
      user: req.user,
      ip: getClientIp(req),
    });
    return sendSuccess(res, 'Director signature removed successfully', status, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}
