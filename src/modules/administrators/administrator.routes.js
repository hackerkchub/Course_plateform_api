import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import {
  adminIdParamSchema,
  listAdministratorsQuerySchema,
  createAdminSchema,
  updateAdminSchema,
  updateAdminStatusSchema,
  updateAdminPermissionsSchema,
  sendAdminInviteSchema,
} from './administrator.validation.js';
import {
  listAdministrators,
  getAdministrator,
  createAdministrator,
  updateAdministrator,
  updateAdministratorStatus,
  updateAdministratorPermissions,
  sendAdministratorInvitation,
} from './administrator.controller.js';

const router = Router();

// Strict Super Admin isolation for all Administrator Management routes
router.use(authenticate, authorize('super_admin'));

router.get('/', validateQuery(listAdministratorsQuerySchema), listAdministrators);
router.post('/', validateBody(createAdminSchema), createAdministrator);
router.get('/:id', validateParams(adminIdParamSchema), getAdministrator);
router.put(
  '/:id',
  validateParams(adminIdParamSchema),
  validateBody(updateAdminSchema),
  updateAdministrator
);
router.patch(
  '/:id/status',
  validateParams(adminIdParamSchema),
  validateBody(updateAdminStatusSchema),
  updateAdministratorStatus
);
router.patch(
  '/:id/permissions',
  validateParams(adminIdParamSchema),
  validateBody(updateAdminPermissionsSchema),
  updateAdministratorPermissions
);
router.post(
  '/:id/invite',
  validateParams(adminIdParamSchema),
  validateBody(sendAdminInviteSchema),
  sendAdministratorInvitation
);

export { router as administratorAdminRoutes };
export default router;
