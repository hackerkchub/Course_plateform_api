import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import { searchStudentsQuerySchema, studentIdParamSchema } from './student-admin.validation.js';
import { getStudentProfile, listStudents } from './student-admin.controller.js';

// Mounted under /api/admin/users/students
export const studentAdminRoutes = Router();

studentAdminRoutes.get(
  '/',
  authenticate,
  authorize('admin', 'super_admin'),
  validateQuery(searchStudentsQuerySchema),
  listStudents
);

studentAdminRoutes.get(
  '/:id',
  authenticate,
  authorize('admin', 'super_admin'),
  validateParams(studentIdParamSchema),
  getStudentProfile
);

export default studentAdminRoutes;
