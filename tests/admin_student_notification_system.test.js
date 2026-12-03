import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import app from '../src/app.js';
import { getPool, closePool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import { emitNotificationEvent } from '../src/modules/notifications/notification.events.js';
import { sendEmail } from '../src/modules/notifications/transports/smtp.transport.js';
import { sendSmsMessage } from '../src/modules/notifications/transports/sms.transport.js';
import { sendWhatsAppMessage } from '../src/modules/notifications/transports/whatsapp.transport.js';
import { runWorkerIteration } from '../src/modules/notifications/notification.worker.js';
import * as notifRepo from '../src/modules/notifications/notification.repository.js';

describe('Admin Panel, Student Management & Centralized Notification System', () => {
  const pool = getPool();
  const runId = Date.now();

  let categoryId;
  let subcategoryId;
  let courseId;
  let course2Id;
  let batchId;

  let superAdminUser;
  let adminUser;
  let assignedCounsellor;
  let unassignedCounsellor;
  let inactiveCounsellor;
  let instructorUser;
  let instructorRecordId;
  let unrelatedInstructorUser;
  let unrelatedInstructorRecordId;
  let studentPrimary;
  let studentUnnamed;
  let studentBlocked;

  let superAdminToken;
  let adminToken;
  let counsellorToken;
  let studentToken;

  let prevMockEnv;
  const createdNotificationIds = [];

  before(async () => {
    prevMockEnv = process.env.MOCK_NOTIFICATIONS;
    process.env.MOCK_NOTIFICATIONS = 'true';

    // Category & Subcategory
    const [catRes] = await pool.query(
      `INSERT INTO categories (name, slug, status) VALUES (?, ?, 'active')`,
      [`Notif Cat ${runId}`, `notif-cat-${runId}`]
    );
    categoryId = catRes.insertId;

    const [subRes] = await pool.query(
      `INSERT INTO subcategories (category_id, name, slug, status) VALUES (?, ?, ?, 'active')`,
      [categoryId, `Notif Sub ${runId}`, `notif-sub-${runId}`]
    );
    subcategoryId = subRes.insertId;

    // Users across roles
    const [saRes] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'super_admin', 'active', 1)`,
      ['Platform SuperAdmin', `sa_${runId}@test.com`, `+919100000001`]
    );
    superAdminUser = { id: saRes.insertId, email: `sa_${runId}@test.com`, role: 'super_admin' };
    superAdminToken = generateAccessToken(superAdminUser);

    const [admRes] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'admin', 'active', 1)`,
      ['Platform Admin', `adm_${runId}@test.com`, `+919100000002`]
    );
    adminUser = { id: admRes.insertId, email: `adm_${runId}@test.com`, role: 'admin' };
    adminToken = generateAccessToken(adminUser);

    const [c1Res] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'counsellor', 'active', 1)`,
      ['Assigned Counsellor', `counsellor1_${runId}@test.com`, `+919100000003`]
    );
    assignedCounsellor = { id: c1Res.insertId, email: `counsellor1_${runId}@test.com`, role: 'counsellor' };
    counsellorToken = generateAccessToken(assignedCounsellor);

    const [c2Res] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'counsellor', 'active', 1)`,
      ['Unassigned Counsellor', `counsellor2_${runId}@test.com`, `+919100000004`]
    );
    unassignedCounsellor = { id: c2Res.insertId, email: `counsellor2_${runId}@test.com`, role: 'counsellor' };

    const [c3Res] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'counsellor', 'blocked', 1)`,
      ['Blocked Counsellor', `counsellor3_${runId}@test.com`, `+919100000005`]
    );
    inactiveCounsellor = { id: c3Res.insertId, email: `counsellor3_${runId}@test.com`, role: 'counsellor' };

    const [instU1] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'instructor', 'active', 1)`,
      ['Course Instructor One', `inst1_${runId}@test.com`, `+919100000006`]
    );
    instructorUser = { id: instU1.insertId, email: `inst1_${runId}@test.com`, role: 'instructor' };

    const [instR1] = await pool.query(
      `INSERT INTO instructors (user_id, name, designation, email, status)
       VALUES (?, 'Course Instructor One', 'Lead Architect', ?, 'active')`,
      [instructorUser.id, instructorUser.email]
    );
    instructorRecordId = instR1.insertId;

    const [instU2] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'instructor', 'active', 1)`,
      ['Unrelated Instructor Two', `inst2_${runId}@test.com`, `+919100000007`]
    );
    unrelatedInstructorUser = { id: instU2.insertId, email: `inst2_${runId}@test.com`, role: 'instructor' };

    const [instR2] = await pool.query(
      `INSERT INTO instructors (user_id, name, designation, email, status)
       VALUES (?, 'Unrelated Instructor Two', 'Design Mentor', ?, 'active')`,
      [unrelatedInstructorUser.id, unrelatedInstructorUser.email]
    );
    unrelatedInstructorRecordId = instR2.insertId;

    const [st1] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'user', 'active', 1)`,
      [`Rohan Verma ${runId}`, `rohan_${runId}@student.test`, `+919876500111`]
    );
    studentPrimary = { id: st1.insertId, name: `Rohan Verma ${runId}`, email: `rohan_${runId}@student.test`, phone: `+919876500111` };
    studentToken = generateAccessToken({ id: studentPrimary.id, email: studentPrimary.email, role: 'user' });

    const [st2] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES ('', ?, NULL, 'user', 'active', 1)`,
      [`unnamed_${runId}@student.test`]
    );
    studentUnnamed = { id: st2.insertId, email: `unnamed_${runId}@student.test` };

    const [st3] = await pool.query(
      `INSERT INTO users (name, email, phone, role, status, email_verified)
       VALUES (?, ?, ?, 'user', 'blocked', 1)`,
      ['Blocked Student', `blocked_${runId}@student.test`, `+919876500333`]
    );
    studentBlocked = { id: st3.insertId, email: `blocked_${runId}@student.test` };

    // Courses & Batch
    const [cRes] = await pool.query(
      `INSERT INTO courses (
        category_id, subcategory_id, course_code, course_name, slug,
        short_description, description, course_level, language, mode, price, is_free, status, created_by
      ) VALUES (?, ?, ?, ?, ?, 'Short', 'Desc', 'intermediate', 'English', 'online', 9999.00, 0, 'published', ?)`,
      [categoryId, subcategoryId, `SYS1-${runId.toString().slice(-6)}`, `Full Stack Mastery ${runId}`, `full-stack-${runId}`, adminUser.id]
    );
    courseId = cRes.insertId;

    const [c2Res2] = await pool.query(
      `INSERT INTO courses (
        category_id, subcategory_id, course_code, course_name, slug,
        short_description, description, course_level, language, mode, price, is_free, status, created_by
      ) VALUES (?, ?, ?, ?, ?, 'Short2', 'Desc2', 'beginner', 'English', 'online', 4999.00, 0, 'published', ?)`,
      [categoryId, subcategoryId, `SYS2-${runId.toString().slice(-6)}`, `UI UX Course ${runId}`, `ui-ux-${runId}`, adminUser.id]
    );
    course2Id = c2Res2.insertId;

    const [bRes] = await pool.query(
      `INSERT INTO course_batches (course_id, batch_name, start_date, total_seats, seats_available, status)
       VALUES (?, 'Cohort Alpha', DATE_ADD(NOW(), INTERVAL 7 DAY), 30, 30, 'open')`,
      [courseId]
    );
    batchId = bRes.insertId;

    // Assign Instructor 1 -> Course 1, Instructor 2 -> Course 2
    await pool.query(
      `INSERT INTO course_instructors (course_id, instructor_id) VALUES (?, ?), (?, ?)`,
      [courseId, instructorRecordId, course2Id, unrelatedInstructorRecordId]
    );

    // Enable course demo requests
    await pool.query(
      `INSERT INTO course_demo_settings (course_id, demo_enabled, demo_request_enabled, accepting_requests)
       VALUES (?, 1, 1, 1)
       ON DUPLICATE KEY UPDATE demo_enabled = 1, demo_request_enabled = 1, accepting_requests = 1`,
      [courseId]
    );
  });

  after(async () => {
    if (prevMockEnv === undefined) {
      delete process.env.MOCK_NOTIFICATIONS;
    } else {
      process.env.MOCK_NOTIFICATIONS = prevMockEnv;
    }

    const userIds = [
      superAdminUser?.id,
      adminUser?.id,
      assignedCounsellor?.id,
      unassignedCounsellor?.id,
      inactiveCounsellor?.id,
      instructorUser?.id,
      unrelatedInstructorUser?.id,
      studentPrimary?.id,
      studentUnnamed?.id,
      studentBlocked?.id,
    ].filter(Boolean);

    try {
      await pool.query(`DELETE FROM notifications WHERE user_id IN (?)`, [userIds]);
      if (createdNotificationIds.length > 0) {
        await pool.query(`DELETE FROM notifications WHERE id IN (?)`, [createdNotificationIds]);
      }
      await pool.query(`DELETE FROM notifications WHERE event_id IN (?, ?, ?)`, [
        String(studentPrimary.id),
        String(courseId),
        `SYS_${runId}`,
      ]);
      await pool.query(`DELETE FROM whatsapp_consents WHERE phone = ?`, [`+91987${String(runId).slice(-7)}`]);
      await pool.query(`DELETE FROM demo_request_activity_log WHERE demo_request_id IN (SELECT id FROM demo_requests WHERE course_id IN (?, ?))`, [courseId, course2Id]);
      await pool.query(`DELETE FROM demo_requests WHERE course_id IN (?, ?)`, [courseId, course2Id]);
      await pool.query(`DELETE FROM contact_messages WHERE email LIKE ?`, [`%_${runId}@%`]);
      await pool.query(`DELETE FROM course_enrollments WHERE user_id IN (?)`, [userIds]);
      await pool.query(`DELETE FROM course_demo_settings WHERE course_id IN (?, ?)`, [courseId, course2Id]);
      await pool.query(`DELETE FROM course_instructors WHERE course_id IN (?, ?)`, [courseId, course2Id]);
      await pool.query(`DELETE FROM course_batches WHERE id = ?`, [batchId]);
      await pool.query(`DELETE FROM courses WHERE id IN (?, ?)`, [courseId, course2Id]);
      await pool.query(`DELETE FROM instructors WHERE id IN (?, ?)`, [instructorRecordId, unrelatedInstructorRecordId]);
      await pool.query(`DELETE FROM subcategories WHERE id = ?`, [subcategoryId]);
      await pool.query(`DELETE FROM categories WHERE id = ?`, [categoryId]);
      await pool.query(`DELETE FROM users WHERE id IN (?)`, [userIds]);
    } catch {
      // Ignore teardown errors
    } finally {
      await closePool();
    }
  });

  describe('1. Student Search, Profile & Enrollment Student Identification', () => {
    it('enforces RBAC on GET /api/admin/users/students (guest 401, student 403, counsellor 403)', async () => {
      const guest = await request(app).get('/api/admin/users/students');
      assert.strictEqual(guest.status, 401);

      const st = await request(app)
        .get('/api/admin/users/students')
        .set('Authorization', `Bearer ${studentToken}`);
      assert.strictEqual(st.status, 403);

      const cs = await request(app)
        .get('/api/admin/users/students')
        .set('Authorization', `Bearer ${counsellorToken}`);
      assert.strictEqual(cs.status, 403);
    });

    it('searches students accurately by name, email, mobile number, and numeric user ID with pagination', async () => {
      const byName = await request(app)
        .get('/api/admin/users/students')
        .query({ search: `Rohan Verma ${runId}` })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(byName.status, 200);
      assert.strictEqual(byName.body.success, true);
      assert.ok(byName.body.data.some((s) => s.id === studentPrimary.id && s.phone === studentPrimary.phone));

      const byEmail = await request(app)
        .get('/api/admin/users/students')
        .query({ search: studentPrimary.email })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(byEmail.status, 200);
      assert.ok(byEmail.body.data.some((s) => s.id === studentPrimary.id));

      const byPhone = await request(app)
        .get('/api/admin/users/students')
        .query({ search: '9876500111' })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(byPhone.status, 200);
      assert.ok(byPhone.body.data.some((s) => s.id === studentPrimary.id));

      const byId = await request(app)
        .get('/api/admin/users/students')
        .query({ search: String(studentPrimary.id), limit: 5, page: 1 })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(byId.status, 200);
      assert.strictEqual(byId.body.data[0].id, studentPrimary.id);
      assert.ok(byId.body.pagination);
    });

    it('handles missing/null student names without fabricating placeholder names', async () => {
      const res = await request(app)
        .get('/api/admin/users/students')
        .query({ search: studentUnnamed.email })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(res.status, 200);
      const found = res.body.data.find((s) => s.id === studentUnnamed.id);
      assert.ok(found);
      assert.strictEqual(found.name, null);
      assert.strictEqual(found.phone, null);
    });

    it('rejects manual enrollment for nonexistent or blocked student and prevents duplicate enrollments', async () => {
      const missingRes = await request(app)
        .post('/api/admin/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ user_id: 99999999, course_id: courseId });
      assert.strictEqual(missingRes.status, 404);

      const blockedRes = await request(app)
        .post('/api/admin/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ user_id: studentBlocked.id, course_id: courseId });
      assert.strictEqual(blockedRes.status, 400);
      assert.match(blockedRes.body.message, /blocked|inactive/i);

      const okRes = await request(app)
        .post('/api/admin/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ user_id: studentPrimary.id, course_id: courseId, batch_id: batchId });
      assert.strictEqual(okRes.status, 201);
      assert.strictEqual(okRes.body.data.student_name, studentPrimary.name);
      assert.strictEqual(okRes.body.data.student_email, studentPrimary.email);
      assert.strictEqual(okRes.body.data.student_phone, studentPrimary.phone);
      assert.strictEqual(okRes.body.data.batch_name, 'Cohort Alpha');

      const dupRes = await request(app)
        .post('/api/admin/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ user_id: studentPrimary.id, course_id: courseId });
      assert.strictEqual(dupRes.status, 409);
    });

    it('returns full student identity in GET /api/admin/enrollments and supports mobile/user_id search + profile history', async () => {
      const listByPhone = await request(app)
        .get('/api/admin/enrollments')
        .query({ search: '9876500111' })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(listByPhone.status, 200);
      const row = listByPhone.body.data.find((r) => r.user_id === studentPrimary.id);
      assert.ok(row);
      assert.strictEqual(row.student_name, studentPrimary.name);
      assert.strictEqual(row.student_email, studentPrimary.email);
      assert.strictEqual(row.student_phone, studentPrimary.phone);

      const profileRes = await request(app)
        .get(`/api/admin/users/students/${studentPrimary.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(profileRes.status, 200);
      assert.strictEqual(profileRes.body.data.student.id, studentPrimary.id);
      assert.ok(profileRes.body.data.summary.total_enrollments >= 1);
      assert.ok(profileRes.body.data.enrollments.some((e) => e.course_id === courseId));
    });
  });

  describe('2. Role-Based Notification Routing & Event Hooks', () => {
    it('routes contact inquiry submission, counsellor assignment, and status changes without leaking to unassigned counsellors', async () => {
      await pool.query(
        `UPDATE notification_settings
         SET email_enabled = 1, inapp_enabled = 1, notify_super_admin = 1, notify_counsellor = 1, notify_instructor = 0
         WHERE event_type = 'contact_query_received'`
      );

      const submitRes = await request(app)
        .post('/api/contact')
        .send({
          name: 'Priya Nair',
          email: `priya_${runId}@lead.test`,
          phone: '+919822334455',
          subject: `Syllabus Question ${runId}`,
          message: 'Please send me details about weekend batch timings.',
        });
      assert.strictEqual(submitRes.status, 201);
      const contactId = submitRes.body.reference_id;

      // Allow async notification emission to settle
      await new Promise((r) => setTimeout(r, 150));

      const [saContactNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'contact_query_received' AND event_id = ? AND recipient = ?`,
        [String(contactId), superAdminUser.email]
      );
      assert.ok(saContactNotifs.length > 0, 'Super Admin must be notified on new contact inquiry');

      const [unassignedNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'contact_query_received' AND event_id = ? AND recipient = ?`,
        [String(contactId), unassignedCounsellor.email]
      );
      assert.strictEqual(unassignedNotifs.length, 0, 'Unassigned counsellor must not receive contact inquiry');

      // Assign counsellor
      const assignRes = await request(app)
        .patch(`/api/admin/contacts/${contactId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: assignedCounsellor.id });
      assert.strictEqual(assignRes.status, 200);

      // Update status
      const statusRes = await request(app)
        .patch(`/api/admin/contacts/${contactId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'in_progress', admin_notes: 'Called lead once' });
      assert.strictEqual(statusRes.status, 200);

      await new Promise((r) => setTimeout(r, 150));

      const [assignedNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'contact_inquiry_assigned' AND event_id = ? AND recipient = ?`,
        [String(contactId), assignedCounsellor.email]
      );
      assert.ok(assignedNotifs.length > 0, 'Assigned counsellor must receive contact_inquiry_assigned alert');

      const [blockedNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE recipient = ?`,
        [inactiveCounsellor.email]
      );
      assert.strictEqual(blockedNotifs.length, 0, 'Inactive/blocked staff must never receive notifications');
    });

    it('routes demo request notifications only to Super Admin, assigned Counsellor, course Instructor (scoped), and Student', async () => {
      await pool.query(
        `UPDATE notification_settings
         SET email_enabled = 1, inapp_enabled = 1, notify_super_admin = 1, notify_counsellor = 1, notify_instructor = 1, notify_student = 1
         WHERE event_type = 'demo_booking_created'`
      );

      const demoRes = await request(app)
        .post(`/api/courses/${courseId}/demo-requests`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          student_name: studentPrimary.name,
          email: studentPrimary.email,
          phone: '9876500111',
          preferred_demo_type: 'live',
          preferred_date: '2026-12-20',
          preferred_time: '11:00 AM',
          consent: true,
        });
      assert.strictEqual(demoRes.status, 201);
      const demoId = demoRes.body.data.id;

      // Relevant instructor notified; unrelated course instructor NOT notified
      const [relInstNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'demo_booking_created' AND event_id = ? AND recipient = ?`,
        [String(demoId), instructorUser.email]
      );
      assert.ok(relInstNotifs.length > 0, 'Course instructor must receive demo notification');

      const [unrelInstNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'demo_booking_created' AND event_id = ? AND recipient = ?`,
        [String(demoId), unrelatedInstructorUser.email]
      );
      assert.strictEqual(unrelInstNotifs.length, 0, 'Unrelated instructor must not receive demo notification');

      // Assign demo lead to assignedCounsellor
      const patchAssign = await request(app)
        .patch(`/api/admin/demo-requests/${demoId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: assignedCounsellor.id });
      assert.strictEqual(patchAssign.status, 200);

      await new Promise((r) => setTimeout(r, 150));

      const [csDemoAssign] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'demo_request_assigned' AND event_id = ? AND recipient = ?`,
        [String(demoId), assignedCounsellor.email]
      );
      assert.ok(csDemoAssign.length > 0, 'Assigned counsellor must receive demo_request_assigned');
    });

    it('routes student_registered notification to Super Admin and Student but NOT instructors', async () => {
      const queued = await emitNotificationEvent('student_registered', {
        event_id: studentPrimary.id,
        user_id: studentPrimary.id,
        student_name: studentPrimary.name,
        email: studentPrimary.email,
        phone: studentPrimary.phone,
      });

      assert.ok(queued.length > 0);
      assert.ok(queued.some((n) => n.recipient === superAdminUser.email));
      assert.ok(queued.some((n) => n.recipient === studentPrimary.email));
      assert.ok(!queued.some((n) => n.recipient === instructorUser.email), 'Instructors should not be notified on student_registered');
      assert.ok(!queued.some((n) => n.recipient === unrelatedInstructorUser.email));
    });

    it('emits enrollment_status_changed on non-cancelled enrollment status transitions without duplicating cancelled alerts', async () => {
      const [enrRows] = await pool.query(
        `SELECT id FROM course_enrollments WHERE user_id = ? AND course_id = ? LIMIT 1`,
        [studentPrimary.id, courseId]
      );
      const enrollmentId = enrRows[0].id;

      const patchRes = await request(app)
        .patch(`/api/admin/enrollments/${enrollmentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ enrollment_status: 'completed', notes: 'Completed all live cohorts' });
      assert.strictEqual(patchRes.status, 200);

      const [statusNotifs] = await pool.query(
        `SELECT * FROM notifications WHERE event_type = 'enrollment_status_changed' AND event_id = ?`,
        [String(enrollmentId)]
      );
      assert.ok(statusNotifs.some((n) => n.recipient === studentPrimary.email));
      assert.ok(statusNotifs.some((n) => n.recipient === instructorUser.email));
      assert.ok(statusNotifs.some((n) => n.recipient === superAdminUser.email));
    });
  });

  describe('3. Email, SMS & WhatsApp Transports + Notifications Hub API', () => {
    it('supports EMAIL_NOTIFICATIONS_ENABLED=false, SMS mock/unconfigured skipping, and WhatsApp disable flag', async () => {
      const prevEmailEn = process.env.EMAIL_NOTIFICATIONS_ENABLED;
      const prevSmsEn = process.env.SMS_NOTIFICATIONS_ENABLED;
      const prevWaEn = process.env.WHATSAPP_NOTIFICATIONS_ENABLED;
      const prevNodeEnv = process.env.NODE_ENV;
      const prevMock = process.env.MOCK_NOTIFICATIONS;

      try {
        process.env.EMAIL_NOTIFICATIONS_ENABLED = 'false';
        const mailSkipped = await sendEmail({
          to: 'user@example.com',
          subject: 'Test Skip',
          html: '<p>Hi</p>',
          text: 'Hi',
        });
        assert.strictEqual(mailSkipped.skipped, true);

        // SMS mock in test env
        process.env.SMS_NOTIFICATIONS_ENABLED = 'true';
        const smsMock = await sendSmsMessage({ to: '+919876543210', text: 'Test SMS' });
        assert.strictEqual(smsMock.success, true);
        assert.strictEqual(smsMock.mock, true);

        // SMS disabled explicitly
        process.env.SMS_NOTIFICATIONS_ENABLED = 'false';
        const smsDisabled = await sendSmsMessage({ to: '+919876543210', text: 'Test SMS' });
        assert.strictEqual(smsDisabled.skipped, true);

        // Never fake live delivery when unconfigured outside test/mock
        process.env.SMS_NOTIFICATIONS_ENABLED = 'true';
        process.env.NODE_ENV = 'development';
        process.env.MOCK_NOTIFICATIONS = 'false';
        delete process.env.SMS_API_KEY;
        const smsUnconfigured = await sendSmsMessage({ to: '+919876543210', text: 'Live check' });
        assert.strictEqual(smsUnconfigured.skipped, true);
        assert.notStrictEqual(smsUnconfigured.success, true);

        // Record opted-in consent before testing WHATSAPP_NOTIFICATIONS_ENABLED=false
        const waTestPhone = `+91987${String(runId).slice(-7)}`;
        await notifRepo.recordWhatsAppConsent({
          phone: waTestPhone,
          source: 'test_suite',
          evidence: 'Notification transport toggle test',
        });
        process.env.WHATSAPP_NOTIFICATIONS_ENABLED = 'false';
        const waSkipped = await sendWhatsAppMessage({ to: waTestPhone, text: 'Hi' });
        assert.ok(waSkipped.skipped === true);
      } finally {
        if (prevEmailEn === undefined) delete process.env.EMAIL_NOTIFICATIONS_ENABLED;
        else process.env.EMAIL_NOTIFICATIONS_ENABLED = prevEmailEn;
        if (prevSmsEn === undefined) delete process.env.SMS_NOTIFICATIONS_ENABLED;
        else process.env.SMS_NOTIFICATIONS_ENABLED = prevSmsEn;
        if (prevWaEn === undefined) delete process.env.WHATSAPP_NOTIFICATIONS_ENABLED;
        else process.env.WHATSAPP_NOTIFICATIONS_ENABLED = prevWaEn;
        process.env.NODE_ENV = prevNodeEnv;
        process.env.MOCK_NOTIFICATIONS = prevMock;
      }
    });

    it('queries Notification Hub logs with filters and authorizes admin Retry cleanly', async () => {
      const queued = await notifRepo.queueNotification({
        idempotency_key: `hub_retry_${runId}`,
        user_id: studentPrimary.id,
        type: 'enrollment_status_changed',
        event_type: 'enrollment_status_changed',
        event_id: `SYS_${runId}`,
        title: 'Retry Test Alert',
        channel: 'email',
        recipient: studentPrimary.email,
        recipient_role: 'student',
        payload: { subject: 'Retry Test Alert', text: 'Testing retry', recipient_role: 'student', title: 'Retry Test Alert' },
      });
      createdNotificationIds.push(queued.id);

      await pool.query(`UPDATE notifications SET status = 'failed', error_message = 'Temporary SMTP timeout' WHERE id = ?`, [queued.id]);

      const forbiddenRetry = await request(app)
        .post(`/api/admin/notifications/logs/${queued.id}/retry`)
        .set('Authorization', `Bearer ${studentToken}`);
      assert.strictEqual(forbiddenRetry.status, 403);

      const failedLogsRes = await request(app)
        .get('/api/admin/notifications/logs')
        .query({ channel: 'email', status: 'failed', search: 'Temporary SMTP' })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(failedLogsRes.status, 200);
      assert.ok(failedLogsRes.body.logs.some((l) => l.id === queued.id && l.recipient_role === 'student'));

      const retryRes = await request(app)
        .post(`/api/admin/notifications/logs/${queued.id}/retry`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      assert.strictEqual(retryRes.status, 200);

      // Pending alias maps to queued/processing
      const pendingRes = await request(app)
        .get('/api/admin/notifications/logs')
        .query({ status: 'pending', search: studentPrimary.email })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(pendingRes.status, 200);
      assert.ok(pendingRes.body.logs.some((l) => l.id === queued.id && l.status === 'queued'));

      // Process queued item with worker in mock mode -> Delivered
      await runWorkerIteration(1, { targetId: queued.id });
      const deliveredRes = await request(app)
        .get('/api/admin/notifications/logs')
        .query({ status: 'delivered', search: studentPrimary.email })
        .set('Authorization', `Bearer ${adminToken}`);
      assert.strictEqual(deliveredRes.status, 200);
      assert.ok(deliveredRes.body.logs.some((l) => l.id === queued.id && l.status === 'sent'));
    });
  });
});
