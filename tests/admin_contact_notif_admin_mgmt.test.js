import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { setMockPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import {
  classifyAndSanitizeNotificationError,
  sanitizeDiagnosticDetail,
} from '../src/modules/notifications/notification.errors.js';

describe('Admin Panel Improvements — Contact Desk, Notifications Hub & Admin Management', () => {
  let superAdminToken;
  let scopedAdminWithNotifToken;
  let scopedAdminNoNotifToken;
  let counsellorToken;
  let studentToken;

  let state;

  function resetState() {
    state = {
      users: [
        {
          id: 1,
          name: 'Root Super Admin',
          email: 'super@guidexa.in',
          phone: '+91 9000000001',
          role: 'super_admin',
          status: 'active',
          permissions: null,
          google_id: 'gid-super',
          email_verified: 1,
          avatar_url: null,
          last_login_at: '2026-12-01T10:00:00.000Z',
          created_at: '2026-10-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
          deleted_at: null,
        },
        {
          id: 2,
          name: 'Operations Admin',
          email: 'ops.admin@guidexa.in',
          phone: '+91 9000000002',
          role: 'admin',
          status: 'active',
          permissions: JSON.stringify(['dashboard', 'notifications', 'contacts']),
          google_id: 'gid-ops',
          email_verified: 1,
          avatar_url: null,
          last_login_at: null,
          created_at: '2026-10-05T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
          deleted_at: null,
        },
        {
          id: 3,
          name: 'Editorial Only Admin',
          email: 'editor.admin@guidexa.in',
          phone: '+91 9000000003',
          role: 'admin',
          status: 'active',
          permissions: JSON.stringify(['blogs', 'courses']),
          google_id: 'gid-editor',
          email_verified: 1,
          avatar_url: null,
          last_login_at: null,
          created_at: '2026-10-06T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
          deleted_at: null,
        },
        {
          id: 4,
          name: 'Asha Counsellor',
          email: 'asha.counsellor@guidexa.in',
          phone: '+91 9000000004',
          role: 'counsellor',
          status: 'active',
          permissions: null,
          google_id: 'gid-asha',
          email_verified: 1,
          avatar_url: null,
          last_login_at: null,
          created_at: '2026-10-07T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
          deleted_at: null,
        },
        {
          id: 5,
          name: 'Student User',
          email: 'student@guidexa.in',
          phone: '+91 9000000005',
          role: 'user',
          status: 'active',
          permissions: null,
          google_id: 'gid-student',
          email_verified: 1,
          avatar_url: null,
          last_login_at: null,
          created_at: '2026-10-08T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
          deleted_at: null,
        },
      ],
      nextUserId: 10,
      invitations: [],
      auditLogs: [],
      revokedRefreshUsers: [],
      contacts: [
        {
          id: 50,
          name: 'Rahul Verma',
          email: 'rahul@example.com',
          phone: '+91 9811111111',
          subject: 'Corporate Batch Query',
          message: 'Looking for team enrollment pricing.',
          course_id: null,
          course_name: null,
          status: 'new',
          assigned_to: null,
          assigned_to_name: null,
          assigned_to_role: null,
          admin_notes: null,
          responded_at: null,
          created_at: '2026-12-01T08:00:00.000Z',
          updated_at: '2026-12-01T08:00:00.000Z',
        },
      ],
      notifications: [
        {
          id: 201,
          idempotency_key: 'k-201',
          user_id: 2,
          type: 'contact_query_submitted',
          event_type: 'contact_query_submitted',
          event_id: '50',
          template_name: 'contact_query_alert',
          title: 'New Contact Inquiry',
          channel: 'email',
          recipient: 'ops.admin@guidexa.in',
          recipient_name: 'Operations Admin',
          recipient_role: 'admin',
          payload: JSON.stringify({
            recipient_role: 'admin',
            subject: 'New Contact Inquiry',
            eventData: { contact_id: 50 },
          }),
          status: 'failed',
          error_message: '535-5.7.8 Username and Password not accepted',
          retry_count: 1,
          max_retries: 3,
          next_retry_at: null,
          sent_at: null,
          created_at: '2026-12-01T08:05:00.000Z',
          updated_at: '2026-12-01T08:05:00.000Z',
        },
        {
          id: 202,
          idempotency_key: 'k-202',
          user_id: 4,
          type: 'contact_inquiry_assigned',
          event_type: 'contact_inquiry_assigned',
          event_id: '50',
          template_name: 'contact_inquiry_assigned',
          title: 'Inquiry Assigned',
          channel: 'email',
          recipient: 'asha.counsellor@guidexa.in',
          recipient_name: 'Asha Counsellor',
          recipient_role: 'counsellor',
          payload: JSON.stringify({ recipient_role: 'counsellor' }),
          status: 'sent',
          error_message: null,
          retry_count: 0,
          max_retries: 3,
          next_retry_at: null,
          sent_at: '2026-12-01T09:00:00.000Z',
          created_at: '2026-12-01T09:00:00.000Z',
          updated_at: '2026-12-01T09:00:00.000Z',
        },
      ],
      emittedEvents: [],
    };
  }

  before(() => {
    resetState();
    superAdminToken = generateAccessToken({ id: 1, role: 'super_admin' });
    scopedAdminWithNotifToken = generateAccessToken({ id: 2, role: 'admin' });
    scopedAdminNoNotifToken = generateAccessToken({ id: 3, role: 'admin' });
    counsellorToken = generateAccessToken({ id: 4, role: 'counsellor' });
    studentToken = generateAccessToken({ id: 5, role: 'user' });

    const mockPool = {
      async getConnection() {
        return {
          async beginTransaction() {},
          async commit() {},
          async rollback() {},
          release() {},
          async query(sql, params = []) {
            return mockPool.query(sql, params);
          },
        };
      },
      async query(sql, params = []) {
        const s = sql.replace(/\s+/g, ' ').trim();

        // Schema capability checks (migrations 023 & 024 installed simulation)
        if (s.includes('FROM information_schema.columns') && s.includes("column_name = 'permissions'")) {
          return [[{ column_name: 'permissions' }]];
        }
        if (s.includes('FROM information_schema.columns') && s.includes("'notifications', 'notification_settings'")) {
          return [[
            { table_name: 'notifications', column_name: 'title', column_type: 'varchar(255)' },
            { table_name: 'notifications', column_name: 'recipient_role', column_type: 'varchar(50)' },
            { table_name: 'notifications', column_name: 'channel', column_type: "enum('email','sms','whatsapp','inapp')" },
            { table_name: 'notifications', column_name: 'status', column_type: "enum('queued','processing','sent','failed','skipped')" },
            { table_name: 'notification_settings', column_name: 'sms_enabled', column_type: 'tinyint(1)' },
          ]];
        }
        if (s.includes('FROM information_schema.tables') && s.includes("table_name = 'admin_invitations'")) {
          return [[{ table_name: 'admin_invitations' }]];
        }

        // Authentication middleware user lookup
        if (s.startsWith('SELECT id, role, status FROM users WHERE id = ? AND deleted_at IS NULL')) {
          const u = state.users.find((x) => x.id === Number(params[0]) && !x.deleted_at);
          return [u ? [{ id: u.id, role: u.role, status: u.status }] : []];
        }
        if (s.startsWith('SELECT permissions FROM users WHERE id = ? LIMIT 1')) {
          const u = state.users.find((x) => x.id === Number(params[0]));
          return [u ? [{ permissions: u.permissions }] : []];
        }

        // Administrator queries
        if (s.includes("FROM users WHERE id = ? AND role IN ('admin', 'super_admin') AND deleted_at IS NULL")) {
          const u = state.users.find(
            (x) =>
              x.id === Number(params[0]) &&
              (x.role === 'admin' || x.role === 'super_admin') &&
              !x.deleted_at
          );
          if (!u) return [[]];
          return [[{ ...u, google_id_linked: u.google_id ? 1 : 0 }]];
        }

        if (s.startsWith('SELECT id, name, email, phone, role, status FROM users WHERE email = ?')) {
          const email = String(params[0]).toLowerCase();
          const excludeId = params[1] ? Number(params[1]) : null;
          const u = state.users.find(
            (x) =>
              x.email.toLowerCase() === email &&
              (!excludeId || x.id !== excludeId) &&
              !x.deleted_at
          );
          return [u ? [u] : []];
        }

        if (s.startsWith('SELECT id, name, email, phone, role, status FROM users WHERE (') && s.includes('phone = ?')) {
          const rawPhone = String(params[0]).trim();
          const digits = rawPhone.replace(/[^0-9]/g, '');
          const excludeId =
            params.length >= 3
              ? Number(params[2])
              : params.length === 2 && !String(params[1]).startsWith('%')
                ? Number(params[1])
                : null;
          const u = state.users.find((x) => {
            if (x.deleted_at || (excludeId && x.id === excludeId) || !x.phone) return false;
            const xDigits = x.phone.replace(/[^0-9]/g, '');
            return (
              x.phone === rawPhone ||
              (digits.length >= 10 && xDigits.endsWith(digits.slice(-10)))
            );
          });
          return [u ? [u] : []];
        }

        if (s.includes("FROM users WHERE role IN ('admin', 'super_admin') AND deleted_at IS NULL") && s.includes('LIMIT ? OFFSET ?')) {
          const admins = state.users
            .filter((u) => (u.role === 'admin' || u.role === 'super_admin') && !u.deleted_at)
            .map((u) => ({ ...u, google_id_linked: u.google_id ? 1 : 0 }));
          return [admins];
        }
        if (s.startsWith("SELECT COUNT(*) AS total FROM users WHERE role IN ('admin', 'super_admin')")) {
          const count = state.users.filter(
            (u) => (u.role === 'admin' || u.role === 'super_admin') && !u.deleted_at
          ).length;
          return [[{ total: count }]];
        }
        if (s.includes('SUM(CASE WHEN role = \'super_admin\' THEN 1 ELSE 0 END) AS super_admins')) {
          const admins = state.users.filter(
            (u) => (u.role === 'admin' || u.role === 'super_admin') && !u.deleted_at
          );
          return [[{
            total: admins.length,
            super_admins: admins.filter((a) => a.role === 'super_admin').length,
            admins: admins.filter((a) => a.role === 'admin').length,
            active_count: admins.filter((a) => a.status === 'active').length,
            blocked_count: admins.filter((a) => a.status === 'blocked').length,
          }]];
        }

        if (s.startsWith('SELECT id FROM users WHERE role = \'super_admin\' AND status = \'active\' AND deleted_at IS NULL FOR UPDATE')) {
          return [
            state.users
              .filter((u) => u.role === 'super_admin' && u.status === 'active' && !u.deleted_at)
              .map((u) => ({ id: u.id })),
          ];
        }

        if (s.startsWith('INSERT INTO users (name, email, phone, role, status, permissions')) {
          const id = state.nextUserId++;
          const [name, email, phone, role, status, permissions] = params;
          const now = new Date().toISOString();
          state.users.push({
            id,
            name,
            email,
            phone,
            role,
            status,
            permissions,
            google_id: null,
            email_verified: 0,
            avatar_url: null,
            last_login_at: null,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          });
          return [{ insertId: id, affectedRows: 1 }];
        }

        if (s.startsWith('UPDATE users SET status = ?, updated_at = NOW() WHERE id = ?')) {
          const [status, id] = params;
          const u = state.users.find((x) => x.id === Number(id));
          if (u) {
            u.status = status;
            u.updated_at = new Date().toISOString();
          }
          return [{ affectedRows: u ? 1 : 0 }];
        }

        if (s.startsWith('UPDATE users SET ') && s.includes("WHERE id = ? AND role IN ('admin', 'super_admin')")) {
          const id = Number(params[params.length - 1]);
          const u = state.users.find((x) => x.id === id);
          if (u) {
            const setClause = s.slice('UPDATE users SET '.length, s.indexOf(' WHERE '));
            const parts = setClause.split(',').map((p) => p.trim()).filter((p) => p !== 'updated_at = NOW()');
            parts.forEach((p, idx) => {
              const col = p.split('=')[0].trim();
              u[col] = params[idx];
            });
            u.updated_at = new Date().toISOString();
          }
          return [{ affectedRows: u ? 1 : 0 }];
        }

        if (s.startsWith('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ?')) {
          state.revokedRefreshUsers.push(Number(params[0]));
          return [{ affectedRows: 1 }];
        }

        // Invitation tokens
        if (s.startsWith('UPDATE admin_invitations SET used_at = NOW() WHERE user_id = ?')) {
          const [userId, purpose] = params;
          state.invitations.forEach((inv) => {
            if (inv.user_id === Number(userId) && inv.purpose === purpose && !inv.used_at) {
              inv.used_at = new Date().toISOString();
            }
          });
          return [{ affectedRows: 1 }];
        }
        if (s.startsWith('INSERT INTO admin_invitations')) {
          const [user_id, token_hash, purpose, expires_at, invited_by] = params;
          state.invitations.push({
            id: state.invitations.length + 1,
            user_id: Number(user_id),
            token_hash,
            purpose,
            expires_at,
            used_at: null,
            invited_by,
          });
          return [{ insertId: state.invitations.length, affectedRows: 1 }];
        }
        if (s.includes('FROM admin_invitations ai JOIN users u ON u.id = ai.user_id WHERE ai.token_hash = ?')) {
          const inv = state.invitations.find((x) => x.token_hash === params[0]);
          if (!inv) return [[]];
          const u = state.users.find((x) => x.id === inv.user_id && !x.deleted_at);
          if (!u) return [[]];
          return [[{ ...inv, name: u.name, email: u.email, role: u.role, status: u.status }]];
        }
        if (s.startsWith('UPDATE admin_invitations SET used_at = NOW() WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()')) {
          const inv = state.invitations.find(
            (x) =>
              x.token_hash === params[0] &&
              !x.used_at &&
              new Date(x.expires_at).getTime() > Date.now()
          );
          if (!inv) return [{ affectedRows: 0 }];
          inv.used_at = new Date().toISOString();
          return [{ affectedRows: 1 }];
        }

        // Audit logs
        if (s.startsWith('INSERT INTO audit_logs')) {
          state.auditLogs.push({
            actor_id: params[0],
            action: params[1],
            entity_type: params[2],
            entity_id: params[3],
            old_value: params[4],
            new_value: params[5],
          });
          return [{ insertId: state.auditLogs.length }];
        }

        // Contact queries
        if (s.includes("role IN ('counsellor', 'admin', 'super_admin')") && s.includes("status = 'active'") && !s.includes('WHERE id = ?')) {
          return [
            state.users
              .filter((u) => ['counsellor', 'admin', 'super_admin'].includes(u.role) && u.status === 'active')
              .map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role })),
          ];
        }
        if (s.startsWith('SELECT id, name, email, phone, role, status FROM users WHERE id = ? AND deleted_at IS NULL')) {
          const u = state.users.find((x) => x.id === Number(params[0]) && !x.deleted_at);
          return [u ? [{ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status }] : []];
        }
        if (s.includes('FROM contact_messages cm LEFT JOIN users u ON u.id = cm.assigned_to') && s.includes('WHERE cm.id = ?')) {
          const c = state.contacts.find((x) => x.id === Number(params[0]));
          return [c ? [c] : []];
        }
        if (s.startsWith('UPDATE contact_messages SET assigned_to = ?')) {
          const [assignedTo, id] = params;
          const c = state.contacts.find((x) => x.id === Number(id));
          if (c) {
            c.assigned_to = assignedTo;
            const u = state.users.find((x) => x.id === Number(assignedTo));
            c.assigned_to_name = u ? u.name : null;
            c.assigned_to_role = u ? u.role : null;
          }
          return [{ affectedRows: c ? 1 : 0 }];
        }

        // Notifications queries
        if (s.startsWith('SELECT * FROM notification_settings WHERE event_type = ?')) {
          const eventType = params[0];
          state.emittedEvents.push(eventType);
          return [[{
            event_type: eventType,
            email_enabled: 1,
            sms_enabled: 0,
            whatsapp_enabled: 0,
            inapp_enabled: 1,
            notify_super_admin: eventType === 'admin_account_created' ? 1 : 0,
            notify_counsellor: eventType === 'contact_inquiry_assigned' ? 1 : 0,
            notify_student: 0,
          }]];
        }
        if (s.includes('FROM users') && s.includes('WHERE role IN') && s.includes("status = 'active'")) {
          const roles = params;
          return [
            state.users
              .filter((u) => roles.includes(u.role) && u.status === 'active' && !u.deleted_at)
              .map((u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role })),
          ];
        }
        if (s.includes('FROM users WHERE id = ? AND role IN') && s.includes("status = 'active'")) {
          const u = state.users.find((x) => x.id === Number(params[0]) && x.status === 'active');
          return [u ? [{ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role }] : []];
        }
        if (s.startsWith('INSERT INTO notifications ')) {
          return [{ insertId: 999 }];
        }
        if (s.startsWith('SELECT * FROM notifications WHERE id = ?')) {
          const n = state.notifications.find((x) => x.id === Number(params[0]));
          return [n ? [n] : []];
        }
        if (s.startsWith("UPDATE notifications SET status = 'queued'")) {
          const n = state.notifications.find(
            (x) => x.id === Number(params[0]) && (x.status === 'failed' || x.status === 'skipped')
          );
          if (!n) return [{ affectedRows: 0 }];
          n.status = 'queued';
          n.error_message = null;
          return [{ affectedRows: 1 }];
        }
        if (s.includes('FROM notifications n LEFT JOIN users u ON u.id = n.user_id') && s.includes('LIMIT ? OFFSET ?')) {
          return [
            state.notifications.map((n) => ({
              ...n,
              recipient_user_name: n.recipient_name,
              recipient_user_role: n.recipient_role,
            })),
          ];
        }
        if (s.startsWith('SELECT COUNT(*) AS total FROM notifications n LEFT JOIN users u')) {
          return [[{ total: state.notifications.length }]];
        }
        if (s.includes("SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS delivered")) {
          return [[{
            total: state.notifications.length,
            delivered: state.notifications.filter((n) => n.status === 'sent').length,
            pending: state.notifications.filter((n) => n.status === 'queued' || n.status === 'processing').length,
            failed: state.notifications.filter((n) => n.status === 'failed').length,
            skipped: state.notifications.filter((n) => n.status === 'skipped').length,
          }]];
        }
        if (s.startsWith('SELECT DISTINCT event_type FROM (')) {
          return [
            [...new Set(state.notifications.map((n) => n.event_type))].map((event_type) => ({
              event_type,
            })),
          ];
        }

        return [[]];
      },
    };

    setMockPool(mockPool);
  });

  after(() => {
    setMockPool(null);
  });

  beforeEach(() => {
    resetState();
  });

  describe('Phase 1 — Contact Inquiries Desk APIs', () => {
    it('returns eligible active staff with role metadata and blocks students', async () => {
      const denied = await request(app)
        .get('/api/admin/contacts/staff')
        .set('Authorization', `Bearer ${studentToken}`);
      assert.equal(denied.status, 403);

      const ok = await request(app)
        .get('/api/admin/contacts/staff')
        .set('Authorization', `Bearer ${scopedAdminWithNotifToken}`);
      assert.equal(ok.status, 200);
      assert.ok(Array.isArray(ok.body.data));
      assert.ok(ok.body.data.some((s) => s.role === 'counsellor'));
      assert.ok(ok.body.data.some((s) => s.role === 'super_admin'));
      assert.ok(!ok.body.data.some((s) => s.role === 'user'));
    });

    it('validates staff assignee and suppresses duplicate assignment notifications', async () => {
      const invalid = await request(app)
        .patch('/api/admin/contacts/50/assign')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ assigned_to: 5 }); // student id -> invalid staff
      assert.equal(invalid.status, 400);

      const firstAssign = await request(app)
        .patch('/api/admin/contacts/50/assign')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ assigned_to: 4 });
      assert.equal(firstAssign.status, 200);
      assert.equal(firstAssign.body.data.assigned_to, 4);
      const emitCountAfterFirst = state.emittedEvents.length;

      // Re-assigning the exact same staff member must be a no-op with zero duplicate notification
      const repeatAssign = await request(app)
        .patch('/api/admin/contacts/50/assign')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ assigned_to: 4 });
      assert.equal(repeatAssign.status, 200);
      assert.equal(state.emittedEvents.length, emitCountAfterFirst);
    });
  });

  describe('Phase 2 — Notifications Hub Sanitization & Protection', () => {
    it('sanitizes raw SMTP 535 and WhatsApp consent errors without exposing credentials', () => {
      const smtpErr = classifyAndSanitizeNotificationError(
        'SMTP Error: 535-5.7.8 Username and Password not accepted for pass=my-secret-password',
        'email'
      );
      assert.equal(smtpErr.category, 'auth_failure');
      assert.equal(smtpErr.isPermanent, true);
      assert.match(smtpErr.userMessage, /Email authentication failed/i);
      assert.doesNotMatch(smtpErr.diagnostic, /my-secret-password/);

      const consentErr = classifyAndSanitizeNotificationError(
        'User has not opted in for WhatsApp notifications (consent is missing)',
        'whatsapp'
      );
      assert.equal(consentErr.category, 'consent_missing');
      assert.equal(consentErr.isPermanent, true);

      const scrubbed = sanitizeDiagnosticDetail('Bearer tok_abc123 password=secretkey');
      assert.doesNotMatch(scrubbed, /tok_abc123|secretkey/);
    });

    it('returns sanitized logs with real summary counts and enforces 409 on delivered retry', async () => {
      const res = await request(app)
        .get('/api/admin/notifications/logs')
        .set('Authorization', `Bearer ${scopedAdminWithNotifToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.summary.total, 2);
      assert.equal(res.body.summary.delivered, 1);
      assert.equal(res.body.summary.failed, 1);
      const failedRow = res.body.logs.find((l) => l.id === 201);
      assert.match(failedRow.error_message, /Email authentication failed/i);
      assert.equal(failedRow.failure_type, 'permanent');

      // Delivered row cannot be retried
      const deliveredRetry = await request(app)
        .post('/api/admin/notifications/logs/202/retry')
        .set('Authorization', `Bearer ${superAdminToken}`);
      assert.equal(deliveredRetry.status, 409);

      // Failed row can be manually retried by authorized admin
      const retryOk = await request(app)
        .post('/api/admin/notifications/logs/201/retry')
        .set('Authorization', `Bearer ${scopedAdminWithNotifToken}`);
      assert.equal(retryOk.status, 200);

      // Scoped admin without notifications permission is rejected
      const forbiddenScoped = await request(app)
        .get('/api/admin/notifications/logs')
        .set('Authorization', `Bearer ${scopedAdminNoNotifToken}`);
      assert.equal(forbiddenScoped.status, 403);
    });
  });

  describe('Phase 3 & 4 — Admin Management RBAC, Last Super Admin & Invitations', () => {
    it('blocks non-super-admins from listing or creating administrators', async () => {
      const adminDenied = await request(app)
        .get('/api/admin/administrators')
        .set('Authorization', `Bearer ${scopedAdminWithNotifToken}`);
      assert.equal(adminDenied.status, 403);

      const createDenied = await request(app)
        .post('/api/admin/administrators')
        .set('Authorization', `Bearer ${scopedAdminWithNotifToken}`)
        .send({
          name: 'Rogue Super',
          email: 'rogue@guidexa.in',
          phone: '+91 9888888888',
          role: 'super_admin',
        });
      assert.equal(createDenied.status, 403);

      const counsellorDenied = await request(app)
        .get('/api/admin/administrators')
        .set('Authorization', `Bearer ${counsellorToken}`);
      assert.equal(counsellorDenied.status, 403);
    });

    it('rejects assigning admin_management permission to standard admin role', async () => {
      const res = await request(app)
        .post('/api/admin/administrators')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Escalated Admin',
          email: 'escalated@guidexa.in',
          phone: '+91 9777777771',
          role: 'admin',
          status: 'active',
          permissions: ['dashboard', 'admin_management'],
        });
      assert.equal(res.status, 403);
    });

    it('creates admin cleanly, prevents duplicate email/phone, and logs audit without leaking token', async () => {
      const created = await request(app)
        .post('/api/admin/administrators')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Neha Admin',
          email: 'neha.admin@guidexa.in',
          phone: '+91 9777777772',
          role: 'admin',
          status: 'active',
          permissions: ['dashboard', 'contacts', 'notifications'],
        });
      assert.equal(created.status, 201);
      assert.equal(created.body.data.administrator.role, 'admin');
      assert.equal(created.body.data.administrator.token, undefined);
      assert.equal(state.invitations.length, 1);
      assert.ok(state.auditLogs.some((a) => a.action === 'administrator.create'));

      const dupEmail = await request(app)
        .post('/api/admin/administrators')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Duplicate Email',
          email: 'neha.admin@guidexa.in',
          phone: '+91 9777777779',
          role: 'admin',
          status: 'active',
        });
      assert.equal(dupEmail.status, 409);

      const dupPhone = await request(app)
        .post('/api/admin/administrators')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Duplicate Phone',
          email: 'unique.other@guidexa.in',
          phone: '+91 9777777772',
          role: 'admin',
          status: 'active',
        });
      assert.equal(dupPhone.status, 409);
    });

    it('protects last active Super Admin from self-deactivation, block, or demotion', async () => {
      const selfBlock = await request(app)
        .patch('/api/admin/administrators/1/status')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: 'blocked' });
      assert.equal(selfBlock.status, 400);

      const selfDemote = await request(app)
        .put('/api/admin/administrators/1')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ role: 'admin' });
      assert.equal(selfDemote.status, 400);
    });

    it('immediately revokes sessions and blocks access when an admin is deactivated', async () => {
      const deactivated = await request(app)
        .patch('/api/admin/administrators/2/status')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: 'blocked' });
      assert.equal(deactivated.status, 200);
      assert.equal(deactivated.body.data.administrator.status, 'blocked');
      assert.ok(state.revokedRefreshUsers.includes(2));

      // Existing access token for Admin #2 must be blocked immediately
      const blockedAccess = await request(app)
        .get('/api/admin/notifications/logs')
        .set('Authorization', `Bearer ${scopedAdminWithNotifToken}`);
      assert.equal(blockedAccess.status, 403);
    });

    it('enforces single-use and expiration on admin invitation tokens', async () => {
      // Seed an invitation with a known raw token via hashToken
      const { hashToken } = await import('../src/utils/token.js');
      const rawToken = 'a'.repeat(64);
      state.invitations.push({
        id: 77,
        user_id: 2,
        token_hash: hashToken(rawToken),
        purpose: 'invitation',
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        used_at: null,
        invited_by: 1,
      });

      const verifyRes = await request(app)
        .post('/api/auth/admin-invite/verify')
        .send({ token: rawToken });
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.body.data.valid, true);

      const acceptRes = await request(app)
        .post('/api/auth/admin-invite/accept')
        .send({ token: rawToken });
      assert.equal(acceptRes.status, 200);
      assert.equal(acceptRes.body.data.accepted, true);

      // Reusing single-use token must fail with 410 Gone
      const replayRes = await request(app)
        .post('/api/auth/admin-invite/accept')
        .send({ token: rawToken });
      assert.equal(replayRes.status, 410);
    });
  });
});
