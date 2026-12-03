import { sendSuccess } from '../../utils/response.js';
import {
  listAdministrators as listAdministratorsService,
  getAdministratorDetails as getAdministratorDetailsService,
  createAdministrator as createAdministratorService,
  updateAdministrator as updateAdministratorService,
  updateAdministratorStatus as updateAdministratorStatusService,
  updateAdministratorPermissions as updateAdministratorPermissionsService,
  sendAdministratorInvitation as sendAdministratorInvitationService,
} from './administrator.service.js';

export async function listAdministrators(req, res, next) {
  try {
    const result = await listAdministratorsService(req.query, req.user);
    return sendSuccess(res, 'Administrators retrieved successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export async function getAdministrator(req, res, next) {
  try {
    const result = await getAdministratorDetailsService(req.params.id, req.user);
    return sendSuccess(res, 'Administrator details retrieved successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export async function createAdministrator(req, res, next) {
  try {
    const result = await createAdministratorService(req.body, req.user, req.ip);
    return sendSuccess(res, 'Administrator created successfully', result, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateAdministrator(req, res, next) {
  try {
    const administrator = await updateAdministratorService(
      req.params.id,
      req.body,
      req.user,
      req.ip
    );
    return sendSuccess(res, 'Administrator updated successfully', { administrator }, 200);
  } catch (error) {
    next(error);
  }
}

export async function updateAdministratorStatus(req, res, next) {
  try {
    const administrator = await updateAdministratorStatusService(
      req.params.id,
      req.body.status,
      req.user,
      req.ip
    );
    return sendSuccess(res, 'Administrator status updated successfully', { administrator }, 200);
  } catch (error) {
    next(error);
  }
}

export async function updateAdministratorPermissions(req, res, next) {
  try {
    const administrator = await updateAdministratorPermissionsService(
      req.params.id,
      req.body.permissions,
      req.user,
      req.ip
    );
    return sendSuccess(
      res,
      'Administrator permissions updated successfully',
      { administrator },
      200
    );
  } catch (error) {
    next(error);
  }
}

export async function sendAdministratorInvitation(req, res, next) {
  try {
    const result = await sendAdministratorInvitationService(
      req.params.id,
      req.body,
      req.user,
      req.ip
    );
    return sendSuccess(res, result.delivery_message, result, 200);
  } catch (error) {
    next(error);
  }
}

export default {
  listAdministrators,
  getAdministrator,
  createAdministrator,
  updateAdministrator,
  updateAdministratorStatus,
  updateAdministratorPermissions,
  sendAdministratorInvitation,
};
