import { sendError } from '../utils/response.js';

/**
 * Middleware: Role-based authorization guard (Section 3)
 * @param  {...string} allowedRoles
 * @returns {import('express').RequestHandler}
 */
export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Authentication required', [], 401);
    }

    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 'Forbidden: Insufficient permissions to access this resource', [], 403);
    }

    return next();
  };
}

export function authorizePermission(...requiredModules) {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Authentication required', [], 401);
    }

    if (req.user.role === 'super_admin') {
      return next();
    }

    if (req.user.role !== 'admin') {
      return sendError(res, 'Forbidden: Insufficient permissions to access this resource', [], 403);
    }

    if (requiredModules.includes('admin_management')) {
      return sendError(res, 'Forbidden: Only Super Admins may access administrator management', [], 403);
    }

    // Legacy admin accounts with null permissions keep full non-super-admin access until explicitly scoped
    if (!Array.isArray(req.user.permissions)) {
      return next();
    }

    const hasAccess = requiredModules.some((mod) => req.user.permissions.includes(mod));
    if (!hasAccess) {
      return sendError(res, 'Forbidden: You do not have permission to access this module', [], 403);
    }

    return next();
  };
}

export default authorize;
