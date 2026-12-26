import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize, authorizePermission } from '../../middleware/authorize.js';
import { handleSingleUpload, uploadFile, deleteUpload } from './upload.controller.js';

const router = Router();
const enforceCertificatesPermission = authorizePermission('certificates');

/**
 * Purpose-aware authorization for uploads:
 * Requires 'certificates' admin permission exclusively when handling 'certificate_asset' files,
 * while preserving existing admin access for 'image', 'document', and 'material' uploads.
 */
function authorizeUploadByPurpose(req, res, next) {
  const purpose = req.body?.purpose;
  if (purpose === 'certificate_asset') {
    return enforceCertificatesPermission(req, res, next);
  }
  return next();
}

function authorizeDeleteByAssetPath(req, res, next) {
  const targetPath = String(req.body?.path || '').trim();
  if (targetPath.startsWith('/files/certificate-assets/') || targetPath.startsWith('/private/certificates/')) {
    return enforceCertificatesPermission(req, res, next);
  }
  return next();
}

// All upload endpoints are admin-restricted
router.use(authenticate, authorize('admin', 'super_admin'));

router.post('/', handleSingleUpload, authorizeUploadByPurpose, uploadFile);
router.delete('/', authorizeDeleteByAssetPath, deleteUpload);

export const uploadAdminRoutes = router;
export default uploadAdminRoutes;
