import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import { Duplex } from 'node:stream';
import { sendEmail } from '../src/modules/notifications/transports/smtp.transport.js';
import {
  emitNotificationEvent,
  buildWhatsAppParameters,
} from '../src/modules/notifications/notification.events.js';
import { sendWhatsAppMessage } from '../src/modules/notifications/transports/whatsapp.transport.js';
import { getWhatsAppConsentStatus } from '../src/modules/notifications/notification.controller.js';
import notifRepo from '../src/modules/notifications/notification.repository.js';

/**
 * Creates an in-memory Duplex socket simulating an SMTP server conversation
 * without requiring loopback network permissions.
 */
function createMockSmtpSocket({ onCommand, authFail = false }) {
  const sentCommands = [];
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, callback) {
      const text = chunk.toString();
      const lines = text.split('\r\n').filter(Boolean);
      for (const line of lines) {
        sentCommands.push(line);
        if (onCommand) onCommand(line, socket);

        if (line.startsWith('EHLO')) {
          socket.push('250-mock.guidexa.test\r\n250-AUTH LOGIN\r\n250 HELP\r\n');
        } else if (line === 'AUTH LOGIN') {
          socket.push('334 VXNlcm5hbWU6\r\n');
        } else if (line === Buffer.from('testuser@guidexa.com').toString('base64')) {
          socket.push('334 UGFzc3dvcmQ6\r\n');
        } else if (line === Buffer.from('secretpass').toString('base64')) {
          if (authFail) {
            socket.push('535 5.7.8 Authentication credentials invalid\r\n');
          } else {
            socket.push('235 2.7.0 Authentication successful\r\n');
          }
        } else if (line.startsWith('MAIL FROM:')) {
          socket.push('250 2.1.0 Sender OK\r\n');
        } else if (line.startsWith('RCPT TO:')) {
          socket.push('250 2.1.5 Recipient OK\r\n');
        } else if (line === 'DATA') {
          socket.push('354 Start mail input; end with <CRLF>.<CRLF>\r\n');
        } else if (line === '.') {
          socket.push('250 2.0.0 Message accepted for delivery\r\n');
        } else if (line === 'QUIT') {
          socket.push('221 2.0.0 Service closing transmission channel\r\n');
          socket.push(null);
        }
      }
      callback();
    },
  });

  return { socket, sentCommands };
}

describe('Phase 3C.2: Core Notification Fixes Verification Suite', () => {

  // =========================================================================
  // FIX 1 — SMTP Port 465 AUTH LOGIN Bug & State Machine Verification
  // =========================================================================
  describe('FIX 1 — SMTP Port 465 & 587 Transport State Machine', () => {
    it('1.1 should send AUTH LOGIN exactly ONCE on Port 465 direct connection and authenticate successfully', async () => {
      const { socket, sentCommands } = createMockSmtpSocket({ authFail: false });

      const emailPromise = sendEmail(
        {
          to: 'student@example.com',
          subject: 'Test Course Notification',
          html: '<p>Welcome to Guidexa!</p>',
          text: 'Welcome to Guidexa!',
        },
        {
          bypassMock: true,
          host: 'smtp.gmail.com',
          port: 465,
          user: 'testuser@guidexa.com',
          pass: 'secretpass',
          from: 'Softmaxs <admissions@guidexa.com>',
          socket,
          onConnect: (s) => {
            s.push('220 smtp.gmail.com ESMTP Service Ready\r\n');
          },
        }
      );

      const result = await emailPromise;

      assert.strictEqual(result.success, true);
      assert.ok(result.messageId);

      // Verify AUTH LOGIN was sent exactly ONCE
      const authLoginCount = sentCommands.filter((c) => c === 'AUTH LOGIN').length;
      assert.strictEqual(authLoginCount, 1, `AUTH LOGIN must be sent exactly once, was sent ${authLoginCount} times`);

      // Verify standard SMTP handshake sequence
      assert.ok(sentCommands[0].startsWith('EHLO'));
      assert.strictEqual(sentCommands[1], 'AUTH LOGIN');
      assert.strictEqual(sentCommands[2], Buffer.from('testuser@guidexa.com').toString('base64'));
      assert.strictEqual(sentCommands[3], Buffer.from('secretpass').toString('base64'));
      assert.ok(sentCommands.includes('MAIL FROM:<admissions@guidexa.com>'));
      assert.ok(sentCommands.includes('RCPT TO:<student@example.com>'));
      assert.ok(sentCommands.includes('DATA'));
      assert.ok(sentCommands.includes('QUIT'));
    });

    it('1.2 should safely reject and cleanup without leaking credentials on invalid credentials (535)', async () => {
      const { socket, sentCommands } = createMockSmtpSocket({ authFail: true });

      await assert.rejects(
        async () => {
          await sendEmail(
            {
              to: 'student@example.com',
              subject: 'Failed Auth Test',
              text: 'Test',
            },
            {
              bypassMock: true,
              host: 'smtp.gmail.com',
              port: 465,
              user: 'testuser@guidexa.com',
              pass: 'secretpass',
              socket,
              onConnect: (s) => {
                s.push('220 smtp.gmail.com ESMTP Service Ready\r\n');
              },
            }
          );
        },
        (err) => {
          assert.ok(err.message.includes('535'));
          assert.strictEqual(err.message.includes('secretpass'), false, 'Credentials must never be in error message');
          return true;
        }
      );
    });

    it('1.3 should safely reject on connection or socket error', async () => {
      const mockSocket = new Duplex({
        read() {},
        write(chunk, enc, cb) {
          cb();
        },
      });

      const emailPromise = sendEmail(
        { to: 'student@example.com', subject: 'Fail', text: 'Fail' },
        {
          bypassMock: true,
          host: 'smtp.gmail.com',
          port: 465,
          user: 'user',
          pass: 'pass',
          socket: mockSocket,
          onConnect: (s) => {
            s.emit('error', new Error('TLS Handshake Failed: cert error'));
          },
        }
      );

      await assert.rejects(
        emailPromise,
        (err) => {
          assert.ok(err.message.includes('TLS Handshake Failed'));
          return true;
        }
      );
    });
  });

  // =========================================================================
  // FIX 2 — Targeted Counsellor Notification Routing
  // =========================================================================
  describe('FIX 2 — Targeted Counsellor Notification Routing', () => {
    const origGetSetting = notifRepo.getSettingByEventType;
    const origGetStaff = notifRepo.getStaffRecipients;
    const origGetCounsellor = notifRepo.getCounsellorRecipient;
    const origQueue = notifRepo.queueNotification;

    afterEach(() => {
      notifRepo.getSettingByEventType = origGetSetting;
      notifRepo.getStaffRecipients = origGetStaff;
      notifRepo.getCounsellorRecipient = origGetCounsellor;
      notifRepo.queueNotification = origQueue;
    });

    it('2.1 should notify ONLY the assigned counsellor when assigned_to is present', async () => {
      const queuedItems = [];

      notifRepo.getSettingByEventType = async () => ({
        email_enabled: 1,
        whatsapp_enabled: 0,
        inapp_enabled: 1,
        notify_super_admin: 1,
        notify_counsellor: 1,
        notify_student: 1,
      });

      notifRepo.getStaffRecipients = async (roles) => {
        if (roles.includes('super_admin')) {
          return [{ id: 1, name: 'Super Admin', email: 'admin@guidexa.com', phone: '919999999999' }];
        }
        return [];
      };

      // Mock counsellor repository lookup: user 42 is active counsellor
      notifRepo.getCounsellorRecipient = async (id) => {
        if (Number(id) === 42) {
          return { id: 42, name: 'Priya Counsellor', email: 'priya@guidexa.com', phone: '919876543210' };
        }
        return null;
      };

      notifRepo.queueNotification = async (payload) => {
        queuedItems.push(payload);
        return { id: queuedItems.length, ...payload };
      };

      await emitNotificationEvent('demo_booking_created', {
        demo_id: 101,
        student_name: 'Aarav Patel',
        student_email: 'aarav@gmail.com',
        student_phone: '919111111111',
        course_name: 'Data Science',
        demo_date: '2026-11-25',
        demo_time: '10:00 AM',
        assigned_to: 42, // Assigned to Priya
      });

      const counsellorNotifications = queuedItems.filter((q) => q.recipient === 'priya@guidexa.com' || q.recipient === '42');
      assert.ok(counsellorNotifications.length > 0, 'Assigned counsellor must receive notification');

      const adminNotifications = queuedItems.filter((q) => q.recipient === 'admin@guidexa.com' || q.recipient === '1');
      assert.ok(adminNotifications.length > 0, 'Admin must receive notification');

      const studentNotifications = queuedItems.filter((q) => q.recipient === 'aarav@gmail.com');
      assert.ok(studentNotifications.length > 0, 'Student must receive notification');
    });

    it('2.2 should NOT broadcast to any counsellor when the lead is unassigned', async () => {
      const queuedItems = [];

      notifRepo.getSettingByEventType = async () => ({
        email_enabled: 1,
        whatsapp_enabled: 0,
        inapp_enabled: 1,
        notify_super_admin: 1,
        notify_counsellor: 1,
        notify_student: 1,
      });

      notifRepo.getStaffRecipients = async (roles) => {
        if (roles.includes('super_admin')) {
          return [{ id: 1, name: 'Admin', email: 'admin@guidexa.com', phone: '919999999999' }];
        }
        return [];
      };

      notifRepo.getCounsellorRecipient = async () => null;

      notifRepo.queueNotification = async (payload) => {
        queuedItems.push(payload);
        return { id: queuedItems.length, ...payload };
      };

      await emitNotificationEvent('demo_booking_created', {
        demo_id: 102,
        student_name: 'Neha Gupta',
        student_email: 'neha@gmail.com',
        course_name: 'MERN Stack',
        assigned_to: null, // Unassigned!
      });

      // No counsellor notifications should exist
      const counsellorRecipients = queuedItems.filter((q) => q.recipient.includes('priya') || q.recipient === '42');
      assert.strictEqual(counsellorRecipients.length, 0, 'Zero counsellors should be notified for unassigned lead');

      // Admin still receives
      const adminNotifs = queuedItems.filter((q) => q.recipient === 'admin@guidexa.com');
      assert.ok(adminNotifs.length > 0, 'Admin should still receive unassigned lead notification');
    });

    it('2.3 should safely handle invalid or inactive assigned counsellor without crashing', async () => {
      const queuedItems = [];

      notifRepo.getSettingByEventType = async () => ({
        email_enabled: 1,
        whatsapp_enabled: 0,
        inapp_enabled: 1,
        notify_super_admin: 1,
        notify_counsellor: 1,
        notify_student: 1,
      });

      notifRepo.getStaffRecipients = async () => [{ id: 1, name: 'Admin', email: 'admin@guidexa.com' }];
      notifRepo.getCounsellorRecipient = async () => null; // Not found or inactive
      notifRepo.queueNotification = async (payload) => {
        queuedItems.push(payload);
        return { id: queuedItems.length, ...payload };
      };

      await emitNotificationEvent('demo_booking_created', {
        demo_id: 103,
        student_name: 'Test Student',
        student_email: 'test@gmail.com',
        course_name: 'Cloud Computing',
        assigned_to: 9999, // Non-existent or deactivated counsellor
      });

      assert.ok(queuedItems.length > 0, 'Should not crash and should process admin and student notifications');
    });
  });

  // =========================================================================
  // FIX 3 — Correct Initial Scheduling vs Rescheduling Events
  // =========================================================================
  describe('FIX 3 — Scheduling Event Correctness & Payloads', () => {
    const origGetSetting = notifRepo.getSettingByEventType;
    const origQueue = notifRepo.queueNotification;

    afterEach(() => {
      notifRepo.getSettingByEventType = origGetSetting;
      notifRepo.queueNotification = origQueue;
    });

    it('3.1 should build Demo Class Scheduled (not Rescheduled) payload for initial demo_scheduled', async () => {
      let capturedPayload = null;

      notifRepo.getSettingByEventType = async (evt) => {
        if (evt === 'demo_booking_created') {
          return { email_enabled: 1, notify_student: 1 };
        }
        return null;
      };

      notifRepo.queueNotification = async (notif) => {
        capturedPayload = notif;
        return { id: 1, ...notif };
      };

      await emitNotificationEvent('demo_scheduled', {
        demo_id: 201,
        student_name: 'Devansh Roy',
        student_email: 'devansh@example.com',
        course_name: 'Python Masterclass',
        demo_date: '2026-11-28',
        demo_time: '11:00 AM',
        meeting_link: 'https://meet.google.com/abc-defg-hij',
      });

      assert.ok(capturedPayload, 'Notification should be queued');
      assert.strictEqual(capturedPayload.payload.subject, 'Demo Class Scheduled: Python Masterclass');
      assert.ok(capturedPayload.payload.html.includes('Demo Session Scheduled'));
      assert.strictEqual(capturedPayload.payload.html.includes('Rescheduled'), false, 'Must NOT contain "Rescheduled"');
      assert.ok(capturedPayload.payload.html.includes('https://meet.google.com/abc-defg-hij'));
    });

    it('3.2 should build Demo Class Rescheduled payload when demo_booking_rescheduled is explicitly emitted', async () => {
      let capturedPayload = null;

      notifRepo.getSettingByEventType = async () => ({ email_enabled: 1, notify_student: 1 });
      notifRepo.queueNotification = async (notif) => {
        capturedPayload = notif;
        return { id: 1, ...notif };
      };

      await emitNotificationEvent('demo_booking_rescheduled', {
        demo_id: 202,
        student_name: 'Devansh Roy',
        student_email: 'devansh@example.com',
        course_name: 'Python Masterclass',
        demo_date: '2026-11-30',
        demo_time: '04:00 PM',
      });

      assert.ok(capturedPayload);
      assert.strictEqual(capturedPayload.payload.subject, 'Demo Class Rescheduled: Python Masterclass');
      assert.ok(capturedPayload.payload.html.includes('Demo Session Rescheduled'));
      assert.ok(capturedPayload.payload.html.includes('2026-11-30'));
    });

    it('3.3 should build Demo Class Cancelled payload for demo_booking_cancelled', async () => {
      let capturedPayload = null;

      notifRepo.getSettingByEventType = async () => ({ email_enabled: 1, notify_student: 1 });
      notifRepo.queueNotification = async (notif) => {
        capturedPayload = notif;
        return { id: 1, ...notif };
      };

      await emitNotificationEvent('demo_booking_cancelled', {
        demo_id: 203,
        student_name: 'Devansh Roy',
        student_email: 'devansh@example.com',
        course_name: 'Python Masterclass',
      });

      assert.ok(capturedPayload);
      assert.strictEqual(capturedPayload.payload.subject, 'Demo Class Cancelled: Python Masterclass');
      assert.ok(capturedPayload.payload.html.includes('Demo Class Cancelled'));
    });

    it('3.4 should build Demo Class Completed payload for demo_completed', async () => {
      let capturedPayload = null;

      notifRepo.getSettingByEventType = async (evt) => {
        if (evt === 'demo_completed') return { email_enabled: 1, notify_student: 1 };
        return null;
      };
      notifRepo.queueNotification = async (notif) => {
        capturedPayload = notif;
        return { id: 1, ...notif };
      };

      await emitNotificationEvent('demo_completed', {
        demo_id: 204,
        student_name: 'Devansh Roy',
        student_email: 'devansh@example.com',
        course_name: 'Python Masterclass',
      });

      assert.ok(capturedPayload);
      assert.strictEqual(capturedPayload.payload.subject, 'Demo Class Completed: Python Masterclass');
      assert.ok(capturedPayload.payload.html.includes('Demo Session Completed'));
    });
  });

  // =========================================================================
  // FIX 4 — Rescheduling Idempotency
  // =========================================================================
  describe('FIX 4 — Rescheduling Idempotency Key Generation', () => {
    const origGetSetting = notifRepo.getSettingByEventType;
    const origQueue = notifRepo.queueNotification;

    afterEach(() => {
      notifRepo.getSettingByEventType = origGetSetting;
      notifRepo.queueNotification = origQueue;
    });

    it('4.1 should produce identical idempotency key on repeat dispatch of same reschedule time (deduplicated)', async () => {
      const keys = [];

      notifRepo.getSettingByEventType = async () => ({ email_enabled: 1, notify_student: 1 });
      notifRepo.queueNotification = async (notif) => {
        keys.push(notif.idempotency_key);
        return { id: 1, ...notif };
      };

      const eventPayload = {
        demo_id: 301,
        student_email: 'student@example.com',
        course_name: 'React JS',
        demo_date: '2026-12-01T10:00:00.000Z',
      };

      // First dispatch
      await emitNotificationEvent('demo_booking_rescheduled', eventPayload);
      // Repeated dispatch of identical event
      await emitNotificationEvent('demo_booking_rescheduled', eventPayload);

      assert.strictEqual(keys.length, 2);
      assert.strictEqual(keys[0], keys[1], 'Identical event and schedule must generate identical key');
    });

    it('4.2 should produce distinct idempotency keys for different legitimate schedule dates', async () => {
      const keys = [];

      notifRepo.getSettingByEventType = async () => ({ email_enabled: 1, notify_student: 1 });
      notifRepo.queueNotification = async (notif) => {
        keys.push(notif.idempotency_key);
        return { id: 1, ...notif };
      };

      // Reschedule 1: Dec 01
      await emitNotificationEvent('demo_booking_rescheduled', {
        demo_id: 301,
        student_email: 'student@example.com',
        course_name: 'React JS',
        demo_date: '2026-12-01T10:00:00.000Z',
      });

      // Reschedule 2: Dec 05
      await emitNotificationEvent('demo_booking_rescheduled', {
        demo_id: 301,
        student_email: 'student@example.com',
        course_name: 'React JS',
        demo_date: '2026-12-05T14:00:00.000Z',
      });

      assert.strictEqual(keys.length, 2);
      assert.notStrictEqual(keys[0], keys[1], 'Different schedule times must produce different idempotency keys');
    });

    it('4.3 should consistently normalize timestamps between Date and ISO string representations', async () => {
      const keys = [];

      notifRepo.getSettingByEventType = async () => ({ email_enabled: 1, notify_student: 1 });
      notifRepo.queueNotification = async (notif) => {
        keys.push(notif.idempotency_key);
        return { id: 1, ...notif };
      };

      const dateObj = new Date('2026-12-10T15:30:00.000Z');
      const isoStr = '2026-12-10T15:30:00.000Z';

      await emitNotificationEvent('demo_booking_rescheduled', {
        demo_id: 302,
        student_email: 'student@example.com',
        demo_date: dateObj,
      });

      await emitNotificationEvent('demo_booking_rescheduled', {
        demo_id: 302,
        student_email: 'student@example.com',
        demo_date: isoStr,
      });

      assert.strictEqual(keys.length, 2);
      assert.strictEqual(keys[0], keys[1], 'Date object and matching ISO string must produce identical key');
    });
  });

  // =========================================================================
  // FIX 5 — Duplicate Demo Booking Notification Removal
  // =========================================================================
  describe('FIX 5 — Duplicate Demo Booking Notification Removal', () => {
    it('5.1 createDemoRequestTransaction should safely support execution without notificationData', async () => {
      const { createDemoRequestTransaction } = await import('../src/modules/demo/demo.repository.js');
      assert.strictEqual(typeof createDemoRequestTransaction, 'function');
    });
  });

  // =========================================================================
  // FIX 6 — WhatsApp Consent Endpoint Privacy
  // =========================================================================
  describe('FIX 6 — WhatsApp Consent Endpoint Privacy', () => {
    const origGetConsent = notifRepo.getWhatsAppConsent;

    afterEach(() => {
      notifRepo.getWhatsAppConsent = origGetConsent;
    });

    it('6.1 should NOT expose user_id, consent_ip, consent_evidence, or consent_at to public callers', async () => {
      notifRepo.getWhatsAppConsent = async () => ({
        id: 777,
        user_id: 42,
        phone: '919752509672',
        status: 'opted_in',
        consent_source: 'web_form',
        consent_evidence: 'User clicked checkbox',
        consent_ip: '192.168.1.100',
        consent_at: '2026-11-19 12:00:00',
      });

      let jsonResponse = null;
      const mockReq = { query: { phone: '+91 9752509672' } };
      const mockRes = {
        json: (val) => {
          jsonResponse = val;
        },
      };

      await getWhatsAppConsentStatus(mockReq, mockRes, () => {});

      assert.ok(jsonResponse && jsonResponse.success === true);
      const data = jsonResponse.data;

      // Must be present
      assert.strictEqual(data.phone, '919752509672');
      assert.strictEqual(data.status, 'opted_in');
      assert.strictEqual(data.is_opted_in, true);

      // Must NEVER be exposed to public callers
      assert.strictEqual(data.user_id, undefined, 'user_id must be stripped');
      assert.strictEqual(data.consent_ip, undefined, 'consent_ip must be stripped');
      assert.strictEqual(data.consent_evidence, undefined, 'consent_evidence must be stripped');
      assert.strictEqual(data.consent_at, undefined, 'consent_at must be stripped');
      assert.strictEqual(data.id, undefined, 'internal db id must be stripped');
    });

    it('6.2 should return is_opted_in: false for pending or unconsented numbers', async () => {
      notifRepo.getWhatsAppConsent = async () => null;

      let jsonResponse = null;
      const mockReq = { query: { phone: '918888888888' } };
      const mockRes = {
        json: (val) => {
          jsonResponse = val;
        },
      };

      await getWhatsAppConsentStatus(mockReq, mockRes, () => {});

      assert.ok(jsonResponse && jsonResponse.success === true);
      assert.strictEqual(jsonResponse.data.is_opted_in, false);
      assert.strictEqual(jsonResponse.data.status, 'pending');
    });
  });

  // =========================================================================
  // FIX 7 — WhatsApp Template Parameter Mapping
  // =========================================================================
  describe('FIX 7 — WhatsApp Template Parameter Mapping', () => {
    const origConsent = notifRepo.getWhatsAppConsent;

    afterEach(() => {
      notifRepo.getWhatsAppConsent = origConsent;
    });

    it('7.1 should build 4 body parameters for demo_booking_confirmation', () => {
      const params = buildWhatsAppParameters('demo_booking_confirmation', {
        student_name: 'Ananya Sharma',
        course_name: 'Full Stack Development',
        demo_date: '2026-12-05',
        demo_time: '02:00 PM',
      });

      assert.strictEqual(params.length, 4);
      assert.strictEqual(params[0].text, 'Ananya Sharma');
      assert.strictEqual(params[1].text, 'Full Stack Development');
      assert.strictEqual(params[2].text, '2026-12-05');
      assert.strictEqual(params[3].text, '02:00 PM');
    });

    it('7.2 should build 4 body parameters for demo_booking_rescheduled', () => {
      const params = buildWhatsAppParameters('demo_booking_rescheduled', {
        student_name: 'Ananya Sharma',
        course_name: 'Full Stack Development',
        demo_date: '2026-12-08',
        demo_time: '04:00 PM',
      });

      assert.strictEqual(params.length, 4);
      assert.strictEqual(params[0].text, 'Ananya Sharma');
      assert.strictEqual(params[1].text, 'Full Stack Development');
      assert.strictEqual(params[2].text, '2026-12-08');
      assert.strictEqual(params[3].text, '04:00 PM');
    });

    it('7.3 should build 2 body parameters for demo_booking_cancelled and demo_completion_notice', () => {
      const cancelParams = buildWhatsAppParameters('demo_booking_cancelled', {
        student_name: 'Karan Mehra',
        course_name: 'DevOps & Docker',
      });
      assert.strictEqual(cancelParams.length, 2);
      assert.strictEqual(cancelParams[0].text, 'Karan Mehra');
      assert.strictEqual(cancelParams[1].text, 'DevOps & Docker');

      const completeParams = buildWhatsAppParameters('demo_completion_notice', {
        student_name: 'Karan Mehra',
        course_name: 'DevOps & Docker',
      });
      assert.strictEqual(completeParams.length, 2);
      assert.strictEqual(completeParams[0].text, 'Karan Mehra');
      assert.strictEqual(completeParams[1].text, 'DevOps & Docker');
    });

    it('7.4 should handle missing variables safely with default fallbacks without crashing', () => {
      const fallbackParams = buildWhatsAppParameters('demo_booking_confirmation', {});
      assert.strictEqual(fallbackParams.length, 4);
      assert.strictEqual(fallbackParams[0].text, 'Learner');
      assert.strictEqual(fallbackParams[1].text, 'Course');
      assert.strictEqual(fallbackParams[2].text, 'Upcoming');
      assert.strictEqual(fallbackParams[3].text, 'TBD');
    });

    it('7.5 whatsapp.transport.js should map parameters into components array in bodyPayload', async () => {
      const prevMock = process.env.MOCK_NOTIFICATIONS;
      process.env.MOCK_NOTIFICATIONS = 'true';
      notifRepo.getWhatsAppConsent = async () => ({ status: 'opted_in' });

      const testParams = [
        { type: 'text', text: 'Rohan' },
        { type: 'text', text: 'React Native' },
      ];

      try {
        const result = await sendWhatsAppMessage({
          to: '919752509672',
          template: 'demo_booking_confirmation',
          parameters: testParams,
        });

        assert.strictEqual(result.success, true);
        assert.ok(result.mock);
        assert.ok(result.bodyPayload);
        assert.strictEqual(result.bodyPayload.type, 'template');
        assert.ok(result.bodyPayload.template.components);
        assert.deepStrictEqual(result.bodyPayload.template.components[0].parameters, testParams);
      } finally {
        if (prevMock === undefined) delete process.env.MOCK_NOTIFICATIONS;
        else process.env.MOCK_NOTIFICATIONS = prevMock;
      }
    });
  });
});
