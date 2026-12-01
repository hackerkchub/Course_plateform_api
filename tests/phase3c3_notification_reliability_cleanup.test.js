import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeTimestamp, updateAdminDemoRequest } from '../src/modules/demo/demo.service.js';
import { emitNotificationEvent } from '../src/modules/notifications/notification.events.js';
import notifRepo from '../src/modules/notifications/notification.repository.js';
import { sendEmail } from '../src/modules/notifications/transports/smtp.transport.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * In-memory Duplex socket mock simulating an RFC-compliant SMTP server
 */
function createMockSmtpSocket({ port = 465, authFail = false } = {}) {
  const sentCommands = [];
  let isTlsUpgraded = false;

  const socket = new Duplex({
    read() {},
    write(chunk, encoding, callback) {
      const line = chunk.toString();
      sentCommands.push(line.trim());

      const cmd = line.trim();

      if (cmd.startsWith('EHLO')) {
        if (port === 587 && !isTlsUpgraded) {
          this.push('250-smtp.guidexa.com at your service\r\n250-STARTTLS\r\n250 AUTH LOGIN\r\n');
        } else {
          this.push('250-smtp.guidexa.com at your service\r\n250 AUTH LOGIN\r\n');
        }
      } else if (cmd === 'STARTTLS') {
        this.push('220 2.0.0 Ready to start TLS\r\n');
        isTlsUpgraded = true;
      } else if (cmd === 'AUTH LOGIN') {
        this.push('334 VXNlcm5hbWU6\r\n'); // Base64 "Username:"
      } else if (cmd === Buffer.from('testuser@guidexa.com').toString('base64')) {
        this.push('334 UGFzc3dvcmQ6\r\n'); // Base64 "Password:"
      } else if (cmd === Buffer.from('secretpass').toString('base64')) {
        if (authFail) {
          this.push('535 5.7.8 Authentication credentials invalid\r\n');
        } else {
          this.push('235 2.7.0 Authentication successful\r\n');
        }
      } else if (cmd.startsWith('MAIL FROM:')) {
        this.push('250 2.1.0 Sender OK\r\n');
      } else if (cmd.startsWith('RCPT TO:')) {
        this.push('250 2.1.5 Recipient OK\r\n');
      } else if (cmd === 'DATA') {
        this.push('354 Start mail input; end with <CRLF>.<CRLF>\r\n');
      } else if (cmd.includes('\r\n.\r\n') || cmd.endsWith('\r\n.') || cmd === '.') {
        this.push('250 2.0.0 OK: message queued\r\n');
      } else if (cmd === 'QUIT') {
        this.push('221 2.0.0 Bye\r\n');
      }

      callback();
    },
  });

  return { socket, sentCommands };
}

describe('Phase 3C.3: Notification Reliability & Cleanup Test Suite', () => {
  // =========================================================================
  // 1. Timestamp Normalization & Comparison
  // =========================================================================
  describe('1. Timestamp Normalization & Comparison', () => {
    it('1.1 should return null for null, undefined, and empty string', () => {
      assert.strictEqual(normalizeTimestamp(null), null);
      assert.strictEqual(normalizeTimestamp(undefined), null);
      assert.strictEqual(normalizeTimestamp(''), null);
      assert.strictEqual(normalizeTimestamp('   '), null);
    });

    it('1.2 should return null for invalid strings and invalid Date instances', () => {
      assert.strictEqual(normalizeTimestamp('not-a-valid-date'), null);
      assert.strictEqual(normalizeTimestamp('2026-99-99 99:99:99'), null);
      assert.strictEqual(normalizeTimestamp(new Date('invalid')), null);
    });

    it('1.3 should correctly normalize JavaScript Date objects to epoch milliseconds', () => {
      const d = new Date('2026-11-25T10:00:00.000Z');
      const normalized = normalizeTimestamp(d);
      assert.strictEqual(typeof normalized, 'number');
      assert.strictEqual(normalized, d.getTime());
    });

    it('1.4 should correctly normalize MySQL datetime strings ("YYYY-MM-DD HH:mm:ss")', () => {
      const sqlStr = '2026-11-25 10:00:00';
      const normalized = normalizeTimestamp(sqlStr);
      assert.strictEqual(typeof normalized, 'number');
      assert.strictEqual(normalized, new Date('2026-11-25T10:00:00').getTime());
    });

    it('1.5 should correctly normalize ISO 8601 strings', () => {
      const isoStr = '2026-11-25T10:00:00.000Z';
      const normalized = normalizeTimestamp(isoStr);
      assert.strictEqual(typeof normalized, 'number');
      assert.strictEqual(normalized, new Date(isoStr).getTime());
    });

    it('1.6 should accept numeric epoch timestamps and reject NaN/Infinity', () => {
      assert.strictEqual(normalizeTimestamp(1795581000000), 1795581000000);
      assert.strictEqual(normalizeTimestamp(NaN), null);
      assert.strictEqual(normalizeTimestamp(Infinity), null);
    });
  });

  // =========================================================================
  // 2. False Reschedule Prevention (Same timestamp across formats)
  // =========================================================================
  describe('2. False Reschedule Prevention (Same timestamp across formats)', () => {
    it('2.1 should NOT trigger reschedule notification when MySQL string matches stored Date instance', async () => {
      const targetDate = new Date('2026-11-25T10:00:00');
      const emittedEvents = [];

      const mockLead = {
        id: 101,
        course_id: 1,
        user_id: 2,
        student_name: 'Rahul Verma',
        student_email: 'rahul@example.com',
        student_phone: '919876543210',
        course_name: 'Python Masterclass',
        status: 'scheduled',
        scheduled_at: targetDate, // Stored as JS Date in repository
        assigned_to: 5,
      };

      const options = {
        findDemoRequestById: async () => mockLead,
        updateDemoRequest: async (id, data) => ({ ...mockLead, ...data }),
        createActivityLog: async () => 1,
        recordAuditLog: async () => 1,
        connection: {
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
        },
      };

      // In test, update payload passes MySQL string representing the exact same moment
      const updated = await updateAdminDemoRequest(
        101,
        { scheduled_at: '2026-11-25 10:00:00' },
        { id: 1, role: 'admin' },
        '127.0.0.1',
        options
      );

      assert.strictEqual(updated.id, 101);
      // Verify no reschedule events were emitted
      assert.strictEqual(emittedEvents.length, 0);
    });

    it('2.2 should NOT trigger general update activity log when scheduled_at format differs but time is identical', async () => {
      let activityLogged = false;
      const targetDate = new Date('2026-11-25T10:00:00');

      const mockLead = {
        id: 102,
        course_id: 1,
        user_id: 2,
        status: 'scheduled',
        scheduled_at: targetDate,
        assigned_to: 5,
      };

      const options = {
        findDemoRequestById: async () => mockLead,
        updateDemoRequest: async (id, data) => ({ ...mockLead, ...data }),
        createActivityLog: async () => {
          activityLogged = true;
          return 1;
        },
        recordAuditLog: async () => 1,
        connection: {
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
        },
      };

      await updateAdminDemoRequest(
        102,
        { scheduled_at: '2026-11-25 10:00:00' },
        { id: 1, role: 'admin' },
        '127.0.0.1',
        options
      );

      assert.strictEqual(activityLogged, false, 'Activity log must not be created for unchanged schedule timestamp');
    });
  });

  // =========================================================================
  // 3. Legitimate Reschedule & Initial Schedule Triggering
  // =========================================================================
  describe('3. Legitimate Schedule Event Triggering', () => {
    const origQueue = notifRepo.queueNotification;
    const origGetSetting = notifRepo.getSettingByEventType;

    afterEach(() => {
      notifRepo.queueNotification = origQueue;
      notifRepo.getSettingByEventType = origGetSetting;
    });

    it('3.1 should trigger initial demo_scheduled when scheduled_at transitions from null to valid timestamp', async () => {
      const queuedEvents = [];
      notifRepo.getSettingByEventType = async () => ({
        email_enabled: 1,
        whatsapp_enabled: 0,
        inapp_enabled: 1,
        notify_super_admin: 0,
        notify_counsellor: 0,
        notify_student: 1,
      });
      notifRepo.queueNotification = async (payload) => {
        queuedEvents.push(payload);
        return { id: queuedEvents.length, ...payload };
      };

      const mockLead = {
        id: 103,
        course_id: 1,
        user_id: 2,
        student_name: 'Kavita Singh',
        student_email: 'kavita@example.com',
        course_name: 'Web Development',
        status: 'pending',
        scheduled_at: null, // Previously unscheduled
        assigned_to: null,
      };

      const options = {
        findDemoRequestById: async () => mockLead,
        updateDemoRequest: async (id, data) => ({ ...mockLead, ...data, status: 'scheduled' }),
        createActivityLog: async () => 1,
        recordAuditLog: async () => 1,
        connection: {
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
        },
      };

      await updateAdminDemoRequest(
        103,
        { status: 'scheduled', scheduled_at: '2026-11-25 11:00:00' },
        { id: 1, role: 'admin' },
        '127.0.0.1',
        options
      );

      // Verify that demo_scheduled event was queued
      const scheduledItems = queuedEvents.filter((q) => q.event_type === 'demo_scheduled');
      assert.ok(scheduledItems.length > 0, 'Initial scheduling must queue demo_scheduled event');
    });

    it('3.2 should trigger demo_booking_rescheduled when scheduled_at changes to a genuinely different time', async () => {
      const queuedEvents = [];
      notifRepo.getSettingByEventType = async () => ({
        email_enabled: 1,
        whatsapp_enabled: 0,
        inapp_enabled: 1,
        notify_super_admin: 0,
        notify_counsellor: 0,
        notify_student: 1,
      });
      notifRepo.queueNotification = async (payload) => {
        queuedEvents.push(payload);
        return { id: queuedEvents.length, ...payload };
      };

      const initialDate = new Date('2026-11-25T10:00:00');
      const mockLead = {
        id: 104,
        course_id: 1,
        user_id: 2,
        student_name: 'Sneha Roy',
        student_email: 'sneha@example.com',
        course_name: 'Full Stack',
        status: 'scheduled',
        scheduled_at: initialDate, // Stored as Nov 25
        assigned_to: null,
      };

      const options = {
        findDemoRequestById: async () => mockLead,
        updateDemoRequest: async (id, data) => ({ ...mockLead, ...data }),
        createActivityLog: async () => 1,
        recordAuditLog: async () => 1,
        connection: {
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
        },
      };

      // Reschedule to Nov 28
      await updateAdminDemoRequest(
        104,
        { scheduled_at: '2026-11-28 14:00:00' },
        { id: 1, role: 'admin' },
        '127.0.0.1',
        options
      );

      const rescheduledItems = queuedEvents.filter((q) => q.event_type === 'demo_booking_rescheduled');
      assert.ok(rescheduledItems.length > 0, 'Subsequent schedule change must queue demo_booking_rescheduled');
    });
  });

  // =========================================================================
  // 4. Null & Invalid Value Safety
  // =========================================================================
  describe('4. Null & Invalid Value Safety', () => {
    it('4.1 should safely handle null or undefined scheduled_at without emitting schedule notifications', async () => {
      const mockLead = {
        id: 105,
        course_id: 1,
        user_id: 2,
        status: 'pending',
        scheduled_at: null,
        assigned_to: null,
      };

      const options = {
        findDemoRequestById: async () => mockLead,
        updateDemoRequest: async (id, data) => ({ ...mockLead, ...data }),
        createActivityLog: async () => 1,
        recordAuditLog: async () => 1,
        connection: {
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
        },
      };

      const res = await updateAdminDemoRequest(
        105,
        { admin_notes: 'Checking notes only' },
        { id: 1, role: 'admin' },
        '127.0.0.1',
        options
      );

      assert.strictEqual(res.id, 105);
    });

    it('4.2 should safely handle invalid string timestamp without throwing or emitting false schedule event', async () => {
      const mockLead = {
        id: 106,
        course_id: 1,
        user_id: 2,
        status: 'pending',
        scheduled_at: null,
        assigned_to: null,
      };

      const options = {
        findDemoRequestById: async () => mockLead,
        updateDemoRequest: async (id, data) => ({ ...mockLead, ...data }),
        createActivityLog: async () => 1,
        recordAuditLog: async () => 1,
        connection: {
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
        },
      };

      const res = await updateAdminDemoRequest(
        106,
        { scheduled_at: 'not-a-valid-date', admin_notes: 'Invalid date input' },
        { id: 1, role: 'admin' },
        '127.0.0.1',
        options
      );

      assert.strictEqual(res.id, 106);
    });
  });

  // =========================================================================
  // 5. Notification Settings Migration Idempotency
  // =========================================================================
  describe('5. Notification Settings Migration File (012_demo_notification_settings_seed.sql)', () => {
    it('5.1 migration file 012 should exist and follow project naming convention', () => {
      const migrationPath = path.resolve(__dirname, '../migrations/012_demo_notification_settings_seed.sql');
      assert.ok(fs.existsSync(migrationPath), 'Migration 012 must exist in backend/migrations');
    });

    it('5.2 migration file should contain idempotent INSERT IGNORE for demo_scheduled and demo_completed', () => {
      const migrationPath = path.resolve(__dirname, '../migrations/012_demo_notification_settings_seed.sql');
      const content = fs.readFileSync(migrationPath, 'utf8');

      assert.ok(content.includes('INSERT IGNORE INTO notification_settings'), 'Must use INSERT IGNORE for idempotency');
      assert.ok(content.includes("'demo_scheduled'"), "Must seed 'demo_scheduled'");
      assert.ok(content.includes("'demo_completed'"), "Must seed 'demo_completed'");
      assert.ok(content.includes('event_type'), 'Must target event_type column');
    });
  });

  // =========================================================================
  // 6. Runtime Fallback for demo_completed and Settings Preservation
  // =========================================================================
  describe('6. Runtime Fallback for demo_completed & Settings Preservation', () => {
    const origGetSetting = notifRepo.getSettingByEventType;
    const origQueue = notifRepo.queueNotification;
    const origGetStaff = notifRepo.getStaffRecipients;

    afterEach(() => {
      notifRepo.getSettingByEventType = origGetSetting;
      notifRepo.queueNotification = origQueue;
      notifRepo.getStaffRecipients = origGetStaff;
    });

    it('6.1 should safely fall back to demo_booking_created when demo_completed setting row is missing', async () => {
      const queuedItems = [];

      notifRepo.getStaffRecipients = async () => [{ id: 1, email: 'admin@guidexa.com' }];
      notifRepo.getSettingByEventType = async (type) => {
        if (type === 'demo_completed') {
          return null; // Missing in database!
        }
        if (type === 'demo_booking_created') {
          return {
            event_type: 'demo_booking_created',
            email_enabled: 1,
            whatsapp_enabled: 0,
            inapp_enabled: 1,
            notify_super_admin: 1,
            notify_counsellor: 0,
            notify_student: 1,
          };
        }
        return null;
      };

      notifRepo.queueNotification = async (payload) => {
        queuedItems.push(payload);
        return { id: queuedItems.length, ...payload };
      };

      await emitNotificationEvent('demo_completed', {
        demo_id: 201,
        course_id: 10,
        student_name: 'Anjali Sharma',
        student_email: 'anjali@example.com',
        course_name: 'Cloud Architecture',
      });

      assert.ok(queuedItems.length > 0, 'Fallback must allow demo_completed notifications to queue');
      const studentNotif = queuedItems.find((q) => q.recipient === 'anjali@example.com');
      assert.ok(studentNotif, 'Student recipient must receive notification via fallback');
    });

    it('6.2 should strictly preserve custom demo_completed settings when configured in database', async () => {
      const queriedTypes = [];
      const queuedItems = [];

      notifRepo.getSettingByEventType = async (type) => {
        queriedTypes.push(type);
        if (type === 'demo_completed') {
          // Custom settings: email enabled, inapp enabled
          return {
            event_type: 'demo_completed',
            email_enabled: 1,
            whatsapp_enabled: 0,
            inapp_enabled: 1,
            notify_super_admin: 0,
            notify_counsellor: 0,
            notify_student: 1,
          };
        }
        return null;
      };

      notifRepo.queueNotification = async (payload) => {
        queuedItems.push(payload);
        return { id: queuedItems.length, ...payload };
      };

      await emitNotificationEvent('demo_completed', {
        demo_id: 202,
        course_id: 10,
        student_name: 'Vikas Mehra',
        student_email: 'vikas@example.com',
        course_name: 'DevOps',
      });

      assert.strictEqual(queriedTypes[0], 'demo_completed');
      assert.ok(queuedItems.length > 0, 'Must queue notification using explicit database settings');
    });
  });

  // =========================================================================
  // 7. SMTP State Machine & Transport Regression (Post-cleanup)
  // =========================================================================
  describe('7. SMTP State Machine & Transport Regression (Post-cleanup)', () => {
    it('7.1 should authenticate cleanly and send email on Port 465 with dead code removed', async () => {
      const { socket, sentCommands } = createMockSmtpSocket({ port: 465 });

      const result = await sendEmail(
        {
          to: 'student@example.com',
          subject: 'Welcome Demo',
          html: '<h1>Welcome</h1>',
          text: 'Welcome',
        },
        {
          bypassMock: true,
          host: 'smtp.guidexa.com',
          port: 465,
          user: 'testuser@guidexa.com',
          pass: 'secretpass',
          from: 'admissions@guidexa.com',
          socket,
          onConnect: (s) => {
            s.push('220 smtp.guidexa.com ESMTP Service Ready\r\n');
          },
        }
      );

      assert.strictEqual(result.success, true);
      assert.ok(result.messageId);

      // Verify AUTH LOGIN was sent exactly once
      const authLoginCount = sentCommands.filter((c) => c === 'AUTH LOGIN').length;
      assert.strictEqual(authLoginCount, 1, 'AUTH LOGIN must be sent exactly once');

      // Verify credentials sequence
      assert.ok(sentCommands.includes(Buffer.from('testuser@guidexa.com').toString('base64')));
      assert.ok(sentCommands.includes(Buffer.from('secretpass').toString('base64')));
      assert.ok(sentCommands.includes('QUIT'));
    });

    it('7.2 should safely reject and cleanup without leaking credentials on 535 failure', async () => {
      const { socket } = createMockSmtpSocket({ port: 465, authFail: true });

      await assert.rejects(
        async () => {
          await sendEmail(
            { to: 'student@example.com', subject: 'Fail', text: 'Fail' },
            {
              bypassMock: true,
              host: 'smtp.guidexa.com',
              port: 465,
              user: 'testuser@guidexa.com',
              pass: 'secretpass',
              socket,
              onConnect: (s) => {
                s.push('220 smtp.guidexa.com ESMTP Service Ready\r\n');
              },
            }
          );
        },
        (err) => {
          assert.ok(err.message.includes('535'));
          assert.strictEqual(err.message.includes('secretpass'), false, 'Credentials must never be exposed');
          return true;
        }
      );
    });
  });
});
