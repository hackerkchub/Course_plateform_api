import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import {
  certificateIdParamSchema,
  courseIdParamSchema,
  verifyIdentifierParamSchema,
  issueCertificateSchema,
  revokeCertificateSchema,
  certificateAdminQuerySchema,
  eligibilityQuerySchema,
  studentCertificateQuerySchema,
} from './certificate.validation.js';
import * as controller from './certificate.controller.js';

// ---------------------------------------------------------------------------
// 1. Public Certificate Verification Routes (/api/certificates/verify)
// ---------------------------------------------------------------------------
const publicCertificateRoutes = Router();

publicCertificateRoutes.get(
  '/verify/:identifier',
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

// ---------------------------------------------------------------------------
// 3. Admin Certificate Routes (/api/admin/certificates)
// ---------------------------------------------------------------------------
const adminCertificateRoutes = Router();
adminCertificateRoutes.use(authenticate, authorize('admin', 'super_admin', 'instructor'));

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

adminCertificateRoutes.get(
  '/:certificateId',
  validateParams(certificateIdParamSchema),
  controller.getAdminCertificateById
);

adminCertificateRoutes.post(
  '/issue',
  validateBody(issueCertificateSchema),
  controller.issueCertificateAdmin
);

adminCertificateRoutes.post(
  '/:certificateId/revoke',
  validateParams(certificateIdParamSchema),
  validateBody(revokeCertificateSchema),
  controller.revokeCertificateAdmin
);

export {
  publicCertificateRoutes,
  studentCertificateRoutes,
  adminCertificateRoutes,
};
