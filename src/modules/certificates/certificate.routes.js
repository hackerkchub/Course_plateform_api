import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize, authorizePermission } from '../../middleware/authorize.js';
import { verifyCertificateRateLimiter } from '../../middleware/rateLimiter.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { handleSingleUpload } from '../uploads/upload.controller.js';
import {
  certificateIdParamSchema,
  courseIdParamSchema,
  verifyIdentifierParamSchema,
  issueCertificateSchema,
  manualCertificatePreviewSchema,
  manualCertificateIssueSchema,
  reissueCertificateSchema,
  revokeCertificateSchema,
  certificateAdminQuerySchema,
  eligibilityQuerySchema,
  studentCertificateQuerySchema,
  templateIdParamSchema,
  templateAndVersionParamSchema,
  createTemplateSchema,
  updateTemplateSchema,
  createDraftVersionSchema,
  updateDraftVersionSchema,
  previewDraftVersionSchema,
  publishVersionSchema,
  templateListQuerySchema,
  upsertCourseMappingSchema,
  updateMappingStatusSchema,
  courseMappingQuerySchema,
} from './certificate.validation.js';
import * as controller from './certificate.controller.js';

// ---------------------------------------------------------------------------
// 1. Public Certificate Verification Routes (/api/certificates/verify)
// ---------------------------------------------------------------------------
const publicCertificateRoutes = Router();

publicCertificateRoutes.get(
  '/verify/:identifier',
  verifyCertificateRateLimiter,
  validateParams(verifyIdentifierParamSchema),
  controller.verifyCertificate
);

// ---------------------------------------------------------------------------
// 2. Student Certificate Routes (/api/certificates)
// ---------------------------------------------------------------------------
const studentCertificateRoutes = Router();
studentCertificateRoutes.use(authenticate);

studentCertificateRoutes.get(
  '/me',
  validateQuery(studentCertificateQuerySchema),
  controller.getMyCertificates
);

studentCertificateRoutes.get(
  '/me/eligible',
  controller.getMyEligibleCertificates
);

studentCertificateRoutes.post(
  '/claim/:courseId',
  validateParams(courseIdParamSchema),
  controller.claimCertificate
);

studentCertificateRoutes.post(
  '/complete/:courseId',
  validateParams(courseIdParamSchema),
  controller.finalizeCourseCompletion
);

const enforceAdminCertificatePermission = authorizePermission('certificates');

// Dedicated /api/certificates/admin/* paths for Admin Manual Issuance & Preview
studentCertificateRoutes.post(
  '/admin/manual-preview',
  authorize('admin', 'super_admin'),
  enforceAdminCertificatePermission,
  validateBody(manualCertificatePreviewSchema),
  controller.previewManualCertificateAdmin
);

studentCertificateRoutes.post(
  '/admin/manual-issue',
  authorize('admin', 'super_admin'),
  enforceAdminCertificatePermission,
  validateBody(manualCertificateIssueSchema),
  controller.manualIssueCertificateAdmin
);

studentCertificateRoutes.get(
  '/:certificateId/download',
  validateParams(certificateIdParamSchema),
  controller.downloadCertificatePdf
);

studentCertificateRoutes.get(
  '/:certificateId',
  validateParams(certificateIdParamSchema),
  controller.getCertificateById
);

function authorizeAdminOrScopedInstructor(req, res, next) {
  if (req.user?.role === 'instructor') {
    return next();
  }
  return enforceAdminCertificatePermission(req, res, next);
}

// ---------------------------------------------------------------------------
// 3. Admin & Instructor Certificate Routes (/api/admin/certificates)
// ---------------------------------------------------------------------------
const adminCertificateRoutes = Router();
adminCertificateRoutes.use(
  authenticate,
  authorize('admin', 'super_admin', 'instructor'),
  authorizeAdminOrScopedInstructor
);

// Admin-only write guard: permits super_admin or admin with 'certificates' permission; denies instructor (403)
const requireAdminCertificateWrite = enforceAdminCertificatePermission;

// --- Admin-only Institutional System Certificate Assets (Director Signature) ---
adminCertificateRoutes.get(
  '/system-assets/director-signature',
  requireAdminCertificateWrite,
  controller.getDirectorSignatureStatusAdmin
);

adminCertificateRoutes.post(
  '/system-assets/director-signature',
  requireAdminCertificateWrite,
  handleSingleUpload,
  controller.uploadDirectorSignatureAdmin
);

adminCertificateRoutes.delete(
  '/system-assets/director-signature',
  requireAdminCertificateWrite,
  controller.deleteDirectorSignatureAdmin
);

// --- Admin-only Certificate Templates & Versions ---
adminCertificateRoutes.get(
  '/templates',
  requireAdminCertificateWrite,
  validateQuery(templateListQuerySchema),
  controller.listCertificateTemplates
);

adminCertificateRoutes.post(
  '/templates',
  requireAdminCertificateWrite,
  validateBody(createTemplateSchema),
  controller.createCertificateTemplate
);

adminCertificateRoutes.get(
  '/templates/:templateId',
  requireAdminCertificateWrite,
  validateParams(templateIdParamSchema),
  controller.getCertificateTemplateById
);

adminCertificateRoutes.patch(
  '/templates/:templateId',
  requireAdminCertificateWrite,
  validateParams(templateIdParamSchema),
  validateBody(updateTemplateSchema),
  controller.updateCertificateTemplate
);

adminCertificateRoutes.delete(
  '/templates/:templateId',
  requireAdminCertificateWrite,
  validateParams(templateIdParamSchema),
  controller.archiveCertificateTemplate
);

adminCertificateRoutes.post(
  '/templates/:templateId/set-default',
  requireAdminCertificateWrite,
  validateParams(templateIdParamSchema),
  controller.setDefaultCertificateTemplate
);

adminCertificateRoutes.get(
  '/templates/:templateId/versions',
  requireAdminCertificateWrite,
  validateParams(templateIdParamSchema),
  controller.getTemplateVersions
);

adminCertificateRoutes.post(
  '/templates/:templateId/versions',
  requireAdminCertificateWrite,
  validateParams(templateIdParamSchema),
  validateBody(createDraftVersionSchema),
  controller.createTemplateDraftVersion
);

adminCertificateRoutes.patch(
  '/templates/:templateId/versions/:versionId',
  requireAdminCertificateWrite,
  validateParams(templateAndVersionParamSchema),
  validateBody(updateDraftVersionSchema),
  controller.updateTemplateDraftVersion
);

adminCertificateRoutes.post(
  '/templates/:templateId/versions/:versionId/preview',
  requireAdminCertificateWrite,
  validateParams(templateAndVersionParamSchema),
  validateBody(previewDraftVersionSchema),
  controller.previewTemplateVersion
);

adminCertificateRoutes.post(
  '/templates/:templateId/versions/:versionId/publish',
  requireAdminCertificateWrite,
  validateParams(templateAndVersionParamSchema),
  validateBody(publishVersionSchema),
  controller.publishTemplateVersion
);

// --- Admin-only Course-Certificate Mappings ---
adminCertificateRoutes.get(
  '/mappings',
  requireAdminCertificateWrite,
  validateQuery(courseMappingQuerySchema),
  controller.listCourseCertificateMappings
);

adminCertificateRoutes.get(
  '/mappings/:courseId',
  requireAdminCertificateWrite,
  validateParams(courseIdParamSchema),
  controller.getCourseCertificateMapping
);

adminCertificateRoutes.put(
  '/mappings/:courseId',
  requireAdminCertificateWrite,
  validateParams(courseIdParamSchema),
  validateBody(upsertCourseMappingSchema),
  controller.upsertCourseCertificateMapping
);

adminCertificateRoutes.patch(
  '/mappings/:courseId/status',
  requireAdminCertificateWrite,
  validateParams(courseIdParamSchema),
  validateBody(updateMappingStatusSchema),
  controller.updateCourseCertificateMappingStatus
);

adminCertificateRoutes.delete(
  '/mappings/:courseId',
  requireAdminCertificateWrite,
  validateParams(courseIdParamSchema),
  controller.deleteCourseCertificateMapping
);

// --- Certificate Ledger, Eligibility & Admin Actions ---
adminCertificateRoutes.get(
  '/',
  validateQuery(certificateAdminQuerySchema),
  controller.getAdminCertificates
);

adminCertificateRoutes.get(
  '/eligibility',
  validateQuery(eligibilityQuerySchema),
  controller.getCourseEligibilityAdmin
);

adminCertificateRoutes.post(
  '/issue',
  requireAdminCertificateWrite,
  validateBody(issueCertificateSchema),
  controller.issueCertificateAdmin
);

adminCertificateRoutes.post(
  '/manual-preview',
  requireAdminCertificateWrite,
  validateBody(manualCertificatePreviewSchema),
  controller.previewManualCertificateAdmin
);

adminCertificateRoutes.post(
  '/manual-issue',
  requireAdminCertificateWrite,
  validateBody(manualCertificateIssueSchema),
  controller.manualIssueCertificateAdmin
);

adminCertificateRoutes.get(
  '/:certificateId/reissue-history',
  validateParams(certificateIdParamSchema),
  controller.getCertificateReissueHistoryAdmin
);

adminCertificateRoutes.get(
  '/:certificateId/audits',
  validateParams(certificateIdParamSchema),
  controller.getCertificateAuditLogsAdmin
);

adminCertificateRoutes.post(
  '/:certificateId/reissue',
  requireAdminCertificateWrite,
  validateParams(certificateIdParamSchema),
  validateBody(reissueCertificateSchema),
  controller.reissueCertificateAdmin
);

adminCertificateRoutes.post(
  '/:certificateId/revoke',
  requireAdminCertificateWrite,
  validateParams(certificateIdParamSchema),
  validateBody(revokeCertificateSchema),
  controller.revokeCertificateAdmin
);

adminCertificateRoutes.get(
  '/:certificateId',
  validateParams(certificateIdParamSchema),
  controller.getAdminCertificateById
);

export {
  publicCertificateRoutes,
  studentCertificateRoutes,
  adminCertificateRoutes,
};
