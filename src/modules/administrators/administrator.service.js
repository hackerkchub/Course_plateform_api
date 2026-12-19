import crypto from 'node:crypto';
import { getPool } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { emitNotificationEvent } from '../notifications/notification.events.js';
import {
  ADMIN_PERMISSION_MODULES,
  DEFAULT_ADMIN_PERMISSIONS,
  SUPER_ADMIN_PERMISSIONS,
} from './administrator.constants.js';
import {
  findAdministratorById,
  findUserByNormalizedEmail,
  findUserByPhone,
  listAdministrators as listAdministratorsRepo,
  insertAdministrator,
  updateAdministratorFields,
  updateAdministratorStatus as updateAdministratorStatusRepo,
  countActiveSuperAdminsForUpdate,
  revokeUserRefreshTokens,
  storeInvitationToken,
  findInvitationByRawToken,
  consumeInvitationByRawToken,
} from './administrator.repository.js';

const INVITE_TTL_HOURS = 24;

export function isEmailTransportConfigured() {
  if (process.env.EMAIL_NOTIFICATIONS_ENABLED === 'false') {
    return false;
  }
  if (process.env.NODE_ENV === 'test' || process.env.MOCK_NOTIFICATIONS === 'true') {
    return true;
  }
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
}

export function resolveEffectivePermissions(role, storedPermissions) {
  if (role === 'super_admin') {
    return [...SUPER_ADMIN_PERMISSIONS];
  }
  if (Array.isArray(storedPermissions)) {
    return storedPermissions.filter(
      (perm) => ADMIN_PERMISSION_MODULES.includes(perm) && perm !== 'admin_management'
    );
  }
  return [...DEFAULT_ADMIN_PERMISSIONS];
}

function normalizeAndValidatePermissions(role, requestedPermissions) {
  if (requestedPermissions === undefined) {
    return role === 'super_admin'
      ? [...SUPER_ADMIN_PERMISSIONS]
      : [...DEFAULT_ADMIN_PERMISSIONS];
  }

  if (!Array.isArray(requestedPermissions)) {
    throw new AppError('Permissions must be provided as an array', 400);
  }

  const deduped = [...new Set(requestedPermissions)];
  for (const perm of deduped) {
    if (!ADMIN_PERMISSION_MODULES.includes(perm)) {
      throw new AppError(`Invalid permission module: ${perm}`, 400);
    }
  }

  if (role !== 'super_admin' && deduped.includes('admin_management')) {
    throw new AppError(
      'Super Admin permission (admin_management) cannot be assigned to a standard admin role',
      403
    );
  }

  if (role === 'super_admin' && !deduped.includes('admin_management')) {
    deduped.push('admin_management');
  }

  return deduped;
}

function assertSuperAdminActor(actor) {
  if (!actor || actor.role !== 'super_admin') {
    throw new AppError(
      'Forbidden: Only Super Admins are authorized to manage administrator accounts',
      403
    );
  }
}

export function formatAdministratorResponse(user) {
  if (!user) return null;
  const storedPermissions = Array.isArray(user.permissions) ? user.permissions : null;
  return {
    id: Number(user.id),
    name: user.name,
    email: user.email,
    avatar_url: user.avatar_url || null,
    phone: user.phone || null,
    role: user.role,
    status: user.status,
    permissions: storedPermissions,
    effective_permissions: resolveEffectivePermissions(user.role, storedPermissions),
    google_id_linked: Boolean(user.google_id_linked),
    email_verified: Boolean(user.email_verified),
    last_login_at: user.last_login_at || null,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

function buildInvitationUrl(rawToken) {
  const baseUrl = (
    process.env.FRONTEND_URL ||
    process.env.CLIENT_URL ||
    (process.env.NODE_ENV === 'production' ? 'https://vidyarthiwala.live' : 'http://localhost:3000')
  ).replace(/\/+$/, '');
  return `${baseUrl}/login?adminInvite=${encodeURIComponent(rawToken)}`;
}

async function dispatchAdminInviteEmail({
  admin,
  rawToken,
  purpose,
  expiresAt,
  actor,
}) {
  const emailConfigured = isEmailTransportConfigured();
  if (!emailConfigured) {
    return {
      delivery_status: 'pending_configuration',
      delivery_message:
        'Email delivery is pending SMTP configuration. Share onboarding instructions manually or configure SMTP.',
    };
  }

  try {
    await emitNotificationEvent('admin_invitation_sent', {
      user_id: admin.id,
      admin_id: admin.id,
      admin_name: admin.name,
      admin_email: admin.email,
      admin_role: admin.role,
      purpose,
      invite_url: buildInvitationUrl(rawToken),
      expires_at: expiresAt.toISOString(),
      invited_by_name: actor?.name || 'Super Admin',
      event_id: `invite_${admin.id}_${Date.now()}`,
    });

    return {
      delivery_status: 'queued',
      delivery_message:
        purpose === 'password_reset'
          ? 'Account reset instructions have been queued for email delivery.'
          : 'Administrator invitation has been queued for email delivery.',
    };
  } catch (err) {
    console.warn('[Administrator Service] Failed to enqueue invitation email:', err?.message);
    return {
      delivery_status: 'pending_configuration',
      delivery_message:
        'Administrator saved, but invitation email queueing encountered a notification error.',
    };
  }
}

export async function listAdministrators(query = {}, actor = {}) {
  assertSuperAdminActor(actor);
  const { page = 1, limit = 10, search = '', role = 'all', status = 'all' } = query;
  const result = await listAdministratorsRepo({ page, limit, search, role, status });

  return {
    administrators: result.administrators.map(formatAdministratorResponse),
    pagination: {
      page: Number(page) || 1,
      limit: Number(limit) || 10,
      total: result.total,
      totalPages: Math.max(1, Math.ceil(result.total / (Number(limit) || 10))),
    },
    summary: result.summary,
    available_permissions: ADMIN_PERMISSION_MODULES,
  };
}

export async function getAdministratorDetails(id, actor = {}) {
  assertSuperAdminActor(actor);
  const admin = await findAdministratorById(id);
  if (!admin) {
    throw new AppError('Administrator account not found', 404);
  }
  return {
    administrator: formatAdministratorResponse(admin),
    available_permissions: ADMIN_PERMISSION_MODULES,
  };
}

export async function createAdministrator(payload, actor = {}, ipAddress = null) {
  assertSuperAdminActor(actor);

  const normalizedEmail = (payload.email || '').trim().toLowerCase();
  const normalizedPhone = (payload.phone || '').trim();
  const normalizedName = (payload.name || '').trim();
  const targetRole = payload.role;
  const targetStatus = payload.status || 'active';

  const validatedPermissions = normalizeAndValidatePermissions(targetRole, payload.permissions);

  const existingEmail = await findUserByNormalizedEmail(normalizedEmail);
  if (existingEmail) {
    throw new AppError('An account with this email address already exists', 409);
  }

  const existingPhone = await findUserByPhone(normalizedPhone);
  if (existingPhone) {
    throw new AppError('An account with this mobile number already exists', 409);
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000);

  const pool = getPool();
  const connection = await pool.getConnection();
  let createdAdmin = null;

  try {
    await connection.beginTransaction();

    createdAdmin = await insertAdministrator(
      {
        name: normalizedName,
        email: normalizedEmail,
        phone: normalizedPhone,
        role: targetRole,
        status: targetStatus,
        permissions: validatedPermissions,
      },
      connection
    );

    if (targetStatus === 'active') {
      await storeInvitationToken({
        userId: createdAdmin.id,
        rawToken,
        purpose: 'invitation',
        expiresAt,
        invitedBy: actor.id || null,
        connection,
      });
    }

    await createAuditLog({
      actor_id: actor.id || null,
      action: 'administrator.create',
      entity_type: 'user',
      entity_id: createdAdmin.id,
      new_value: {
        id: createdAdmin.id,
        name: createdAdmin.name,
        email: createdAdmin.email,
        phone: createdAdmin.phone,
        role: createdAdmin.role,
        status: createdAdmin.status,
        permissions: validatedPermissions,
      },
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  // Notify Super Admins about the new admin creation (non-blocking)
  try {
    await emitNotificationEvent('admin_account_created', {
      event_id: `admin_created_${createdAdmin.id}`,
      admin_id: createdAdmin.id,
      admin_name: createdAdmin.name,
      admin_email: createdAdmin.email,
      admin_role: createdAdmin.role,
      created_by_id: actor.id || null,
    });
  } catch (err) {
    console.warn('[Administrator Service] Failed to enqueue admin_account_created notification:', err?.message);
  }

  let inviteResult = {
    delivery_status: 'skipped_inactive',
    delivery_message: 'Account created as blocked; no invitation email was queued.',
  };

  if (targetStatus === 'active') {
    inviteResult = await dispatchAdminInviteEmail({
      admin: createdAdmin,
      rawToken,
      purpose: 'invitation',
      expiresAt,
      actor,
    });
  }

  return {
    administrator: formatAdministratorResponse(createdAdmin),
    invitation_delivery_status: inviteResult.delivery_status,
    invitation_delivery_message: inviteResult.delivery_message,
  };
}

export async function updateAdministrator(id, payload, actor = {}, ipAddress = null) {
  assertSuperAdminActor(actor);

  const existing = await findAdministratorById(id);
  if (!existing) {
    throw new AppError('Administrator account not found', 404);
  }

  const normalizedEmail =
    payload.email !== undefined ? payload.email.trim().toLowerCase() : undefined;
  const normalizedPhone = payload.phone !== undefined ? payload.phone.trim() : undefined;
  const normalizedName = payload.name !== undefined ? payload.name.trim() : undefined;
  const nextRole = payload.role !== undefined ? payload.role : existing.role;

  if (normalizedEmail && normalizedEmail !== existing.email.toLowerCase()) {
    const dupEmail = await findUserByNormalizedEmail(normalizedEmail, id);
    if (dupEmail) {
      throw new AppError('Another account already uses this email address', 409);
    }
  }

  if (normalizedPhone && normalizedPhone !== (existing.phone || '').trim()) {
    const dupPhone = await findUserByPhone(normalizedPhone, id);
    if (dupPhone) {
      throw new AppError('Another account already uses this mobile number', 409);
    }
  }

  if (existing.role === 'super_admin' && nextRole !== 'super_admin') {
    if (Number(actor.id) === Number(id)) {
      throw new AppError('You cannot demote your own Super Admin account', 400);
    }
  }

  let nextPermissions = undefined;
  if (payload.permissions !== undefined) {
    nextPermissions = normalizeAndValidatePermissions(nextRole, payload.permissions);
  } else if (payload.role !== undefined && payload.role !== existing.role) {
    if (nextRole === 'super_admin') {
      nextPermissions = [...SUPER_ADMIN_PERMISSIONS];
    } else {
      const basePerms = resolveEffectivePermissions('admin', existing.permissions);
      nextPermissions = basePerms.filter((p) => p !== 'admin_management');
    }
  }

  const pool = getPool();
  const connection = await pool.getConnection();
  let updated = null;

  try {
    await connection.beginTransaction();

    if (
      existing.role === 'super_admin' &&
      existing.status === 'active' &&
      nextRole !== 'super_admin'
    ) {
      const activeSuperCount = await countActiveSuperAdminsForUpdate(connection);
      if (activeSuperCount <= 1) {
        throw new AppError('Cannot demote the last active Super Admin account', 400);
      }
    }

    updated = await updateAdministratorFields(
      id,
      {
        name: normalizedName,
        email: normalizedEmail,
        phone: normalizedPhone,
        role: payload.role,
        permissions: nextPermissions,
      },
      connection
    );

    await createAuditLog({
      actor_id: actor.id || null,
      action: 'administrator.update',
      entity_type: 'user',
      entity_id: Number(id),
      old_value: {
        name: existing.name,
        email: existing.email,
        phone: existing.phone,
        role: existing.role,
        permissions: existing.permissions,
      },
      new_value: {
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        role: updated.role,
        permissions: updated.permissions,
      },
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return formatAdministratorResponse(updated);
}

export async function updateAdministratorStatus(id, status, actor = {}, ipAddress = null) {
  assertSuperAdminActor(actor);

  const existing = await findAdministratorById(id);
  if (!existing) {
    throw new AppError('Administrator account not found', 404);
  }

  if (status === 'blocked' && Number(actor.id) === Number(id)) {
    throw new AppError('You cannot deactivate your own Super Admin account', 400);
  }

  const pool = getPool();
  const connection = await pool.getConnection();
  let updated = null;

  try {
    await connection.beginTransaction();

    if (
      status === 'blocked' &&
      existing.role === 'super_admin' &&
      existing.status === 'active'
    ) {
      const activeSuperCount = await countActiveSuperAdminsForUpdate(connection);
      if (activeSuperCount <= 1) {
        throw new AppError('Cannot deactivate the last active Super Admin account', 400);
      }
    }

    updated = await updateAdministratorStatusRepo(id, status, connection);

    if (status === 'blocked') {
      await revokeUserRefreshTokens(id, connection);
    }

    await createAuditLog({
      actor_id: actor.id || null,
      action: status === 'blocked' ? 'administrator.deactivate' : 'administrator.activate',
      entity_type: 'user',
      entity_id: Number(id),
      old_value: { status: existing.status },
      new_value: { status: updated.status },
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return formatAdministratorResponse(updated);
}

export async function updateAdministratorPermissions(id, permissions, actor = {}, ipAddress = null) {
  assertSuperAdminActor(actor);

  const existing = await findAdministratorById(id);
  if (!existing) {
    throw new AppError('Administrator account not found', 404);
  }

  const validatedPermissions = normalizeAndValidatePermissions(existing.role, permissions);

  const pool = getPool();
  const connection = await pool.getConnection();
  let updated = null;

  try {
    await connection.beginTransaction();

    updated = await updateAdministratorFields(
      id,
      { permissions: validatedPermissions },
      connection
    );

    await createAuditLog({
      actor_id: actor.id || null,
      action: 'administrator.permissions_update',
      entity_type: 'user',
      entity_id: Number(id),
      old_value: { permissions: existing.permissions },
      new_value: { permissions: validatedPermissions },
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return formatAdministratorResponse(updated);
}

export async function sendAdministratorInvitation(
  id,
  { purpose = 'invitation' } = {},
  actor = {},
  ipAddress = null
) {
  assertSuperAdminActor(actor);

  const existing = await findAdministratorById(id);
  if (!existing) {
    throw new AppError('Administrator account not found', 404);
  }

  if (existing.status !== 'active') {
    throw new AppError(
      'Cannot send an invitation or reset link to a blocked administrator account',
      400
    );
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000);

  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await storeInvitationToken({
      userId: existing.id,
      rawToken,
      purpose,
      expiresAt,
      invitedBy: actor.id || null,
      connection,
    });

    await createAuditLog({
      actor_id: actor.id || null,
      action:
        purpose === 'password_reset'
          ? 'administrator.reset_sent'
          : 'administrator.invite_sent',
      entity_type: 'user',
      entity_id: existing.id,
      new_value: {
        purpose,
        expires_at: expiresAt.toISOString(),
      },
      ip_address: ipAddress,
      connection,
    });

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const inviteResult = await dispatchAdminInviteEmail({
    admin: existing,
    rawToken,
    purpose,
    expiresAt,
    actor,
  });

  return {
    administrator: formatAdministratorResponse(existing),
    purpose,
    expires_at: expiresAt.toISOString(),
    delivery_status: inviteResult.delivery_status,
    delivery_message: inviteResult.delivery_message,
  };
}

export async function verifyAdministratorInvitation(rawToken) {
  const invitation = await findInvitationByRawToken(rawToken);
  if (!invitation) {
    throw new AppError('Invalid or unrecognized invitation token', 404);
  }
  if (invitation.used_at) {
    throw new AppError('This invitation token has already been used', 410);
  }
  if (new Date(invitation.expires_at).getTime() <= Date.now()) {
    throw new AppError('This invitation token has expired', 410);
  }
  if (invitation.status !== 'active') {
    throw new AppError('This administrator account is blocked or inactive', 403);
  }

  return {
    valid: true,
    purpose: invitation.purpose,
    expires_at: invitation.expires_at,
    administrator: {
      id: Number(invitation.user_id),
      name: invitation.name,
      email: invitation.email,
      role: invitation.role,
    },
  };
}

export async function acceptAdministratorInvitation(rawToken, ipAddress = null) {
  const verification = await verifyAdministratorInvitation(rawToken);
  const consumed = await consumeInvitationByRawToken(rawToken);
  if (!consumed) {
    throw new AppError('This invitation token has already been used or has expired', 410);
  }

  await createAuditLog({
    actor_id: verification.administrator.id,
    action: 'administrator.invite_accepted',
    entity_type: 'user',
    entity_id: verification.administrator.id,
    new_value: { purpose: verification.purpose },
    ip_address: ipAddress,
  });

  return {
    accepted: true,
    purpose: verification.purpose,
    administrator: verification.administrator,
  };
}

export default {
  isEmailTransportConfigured,
  resolveEffectivePermissions,
  formatAdministratorResponse,
  listAdministrators,
  getAdministratorDetails,
  createAdministrator,
  updateAdministrator,
  updateAdministratorStatus,
  updateAdministratorPermissions,
  sendAdministratorInvitation,
  verifyAdministratorInvitation,
  acceptAdministratorInvitation,
};
