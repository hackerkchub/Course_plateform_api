import { z } from 'zod';
import { ADMIN_PERMISSION_MODULES } from './administrator.constants.js';

const permissionEnum = z.enum(ADMIN_PERMISSION_MODULES);

const phoneSchema = z
  .string({ required_error: 'Mobile number is required' })
  .trim()
  .min(7, 'Mobile number must be at least 7 digits')
  .max(20, 'Mobile number must not exceed 20 characters')
  .regex(/^[0-9+\s\-()]+$/, 'Please enter a valid mobile number');

export const adminIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Administrator ID must be a positive integer'),
});

export const listAdministratorsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(100).optional(),
  role: z.enum(['all', 'admin', 'super_admin']).default('all'),
  status: z.enum(['all', 'active', 'blocked']).default('all'),
});

export const createAdminSchema = z.object({
  name: z
    .string({ required_error: 'Full name is required' })
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name must not exceed 100 characters'),
  email: z
    .string({ required_error: 'Email address is required' })
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address')
    .max(191, 'Email address must not exceed 191 characters'),
  phone: phoneSchema,
  role: z.enum(['admin', 'super_admin'], {
    errorMap: () => ({ message: 'Admin role must be admin or super_admin' }),
  }),
  status: z.enum(['active', 'blocked']).default('active'),
  permissions: z.array(permissionEnum).optional(),
});

export const updateAdminSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name must not exceed 100 characters')
    .optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address')
    .max(191)
    .optional(),
  phone: phoneSchema.optional(),
  role: z.enum(['admin', 'super_admin']).optional(),
  permissions: z.array(permissionEnum).optional(),
});

export const updateAdminStatusSchema = z.object({
  status: z.enum(['active', 'blocked'], {
    errorMap: () => ({ message: 'Status must be either active or blocked' }),
  }),
});

export const updateAdminPermissionsSchema = z.object({
  permissions: z.array(permissionEnum, {
    required_error: 'Permissions array is required',
  }),
});

export const sendAdminInviteSchema = z.object({
  purpose: z.enum(['invitation', 'password_reset']).default('invitation'),
});

export const adminInviteTokenSchema = z.object({
  token: z
    .string({ required_error: 'Invitation token is required' })
    .trim()
    .min(32, 'Invalid invitation token format')
    .max(256, 'Invalid invitation token format'),
});

export default {
  adminIdParamSchema,
  listAdministratorsQuerySchema,
  createAdminSchema,
  updateAdminSchema,
  updateAdminStatusSchema,
  updateAdminPermissionsSchema,
  sendAdminInviteSchema,
  adminInviteTokenSchema,
};
