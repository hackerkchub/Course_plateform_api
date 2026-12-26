import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import env from '../src/config/env.js';
import { getPool, closePool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import { readPrivateCertificatePdf } from '../src/modules/certificates/certificate-storage.service.js';
import * as certService from '../src/modules/certificates/certificate.service.js';
import * as templateService from '../src/modules/certificates/certificate-template.service.js';
import { seedDefaultCertificateTemplate } from '../src/../seeds/002_default_certificate_template.js';

describe('Manual Certificate Creation & Issuance — Live MariaDB 10.4.32 Integration Suite', () => {
  let pool;
  let prevUploadDir;
  let tempUploadRoot;

  const ts = Date.now();
  let priorDefaultTemplateId = null;
  let seededDefaultTemplateId = null;

  let superAdminId;
  let certAdminId;
  let deniedAdminId;
  let instructorUserId;
  let studentUserId;
  let otherStudentUserId;

  let superAdminCookie;
  let certAdminCookie;
  let deniedAdminCookie;
  let instructorCookie;
  let studentCookie;

  let categoryId;
  let subcategoryId;
  let courseAId;
  let courseBId;
  let courseCId;
  let moduleAId;
  let lessonAId;
  let enrollmentAId;

  const createdCertificateIds = [];

  before(async () => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-manual-mariadb-'));
    env.UPLOAD_DIR = tempUploadRoot;

    certService._resetRepo();
    certService._resetTemplateResolver();
    certService._resetNotificationEmitter();
    templateService._resetTemplateRepo();

    pool = getPool();
    const [dbRows] = await pool.query('SELECT DATABASE() AS db');
    assert.equal(dbRows[0]?.db, 'course_platform_db', 'Must run strictly against local course_platform_db');

    const [defRows] = await pool.query(
      `SELECT id FROM certificate_templates WHERE is_default = 1 AND deleted_at IS NULL LIMIT 1`
    );
    if (defRows?.length > 0) {
      priorDefaultTemplateId = Number(defRows[0].id);
    }
    if (!priorDefaultTemplateId) {
      const seeded = await seedDefaultCertificateTemplate({ connection: pool });
      if (seeded?.template?.id) {
        seededDefaultTemplateId = Number(seeded.template.id);
      }
    }

    const insertUser = async (tag, role, permissions = null) => {
      const [res] = await pool.query(
        `INSERT INTO users (google_id, email, name, phone, role, permissions, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`,
        [
          `g_mc_${tag}_${ts}`,
          `mc_${tag}_${ts}@example.com`,
          `MC ${tag}`,
          tag === 'stu1' ? `99${String(ts).slice(-8)}` : null,
          role,
          permissions ? JSON.stringify(permissions) : null,
        ]
      );
      return Number(res.insertId);
    };

    superAdminId = await insertUser('sa', 'super_admin', null);
    certAdminId = await insertUser('ca', 'admin', ['dashboard', 'certificates']);
    deniedAdminId = await insertUser('da', 'admin', ['dashboard', 'courses']);
    instructorUserId = await insertUser('inst', 'instructor', null);
    studentUserId = await insertUser('stu1', 'user', null);
    otherStudentUserId = await insertUser('stu2', 'user', null);

    superAdminCookie = `access_token=${generateAccessToken({ id: superAdminId, role: 'super_admin', permissions: null })}`;
    certAdminCookie = `access_token=${generateAccessToken({ id: certAdminId, role: 'admin', permissions: ['dashboard', 'certificates'] })}`;
    deniedAdminCookie = `access_token=${generateAccessToken({ id: deniedAdminId, role: 'admin', permissions: ['dashboard', 'courses'] })}`;
    instructorCookie = `access_token=${generateAccessToken({ id: instructorUserId, role: 'instructor', permissions: null })}`;
    studentCookie = `access_token=${generateAccessToken({ id: studentUserId, role: 'user', permissions: null })}`;

    const [catRes] = await pool.query(
      `INSERT INTO categories (name, slug, description, status) VALUES (?, ?, 'MC Cat', 'active')`,
      [`MC Cat ${ts}`, `mc-cat-${ts}`]
    );
    categoryId = Number(catRes.insertId);

    const [subRes] = await pool.query(
      `INSERT INTO subcategories (category_id, name, slug, description, status) VALUES (?, ?, ?, 'MC Sub', 'active')`,
      [categoryId, `MC Sub ${ts}`, `mc-sub-${ts}`]
    );
    subcategoryId = Number(subRes.insertId);

    const createCourse = async (suffix, hours = 40) => {
      const [res] = await pool.query(
        `INSERT INTO courses (
          course_code, course_name, slug, short_description, description,
          category_id, subcategory_id, language, course_level, mode, duration_hours, price, offer_price, status, published_at
        ) VALUES (?, ?, ?, 'Short desc', 'Full desc', ?, ?, 'English', 'beginner', 'online', ?, 0, 0, 'published', NOW())`,
        [`MC-${suffix}-${String(ts).slice(-5)}`, `MC Course ${suffix} ${ts}`, `mc-course-${suffix}-${ts}`, categoryId, subcategoryId, hours]
      );
      const cid = Number(res.insertId);
      await pool.query(
        `INSERT INTO course_benefits (course_id, certificate_enabled, certificate_type) VALUES (?, 1, 'Certificate of Completion')`,
        [cid]
      );
      return cid;
    };

    courseAId = await createCourse('EnrolledIncomplete', 24);
    courseBId = await createCourse('UnenrolledOne', 40);
    courseCId = await createCourse('UnenrolledTwo', 16);

    // Module + Lesson for Course A so enrollment remains unfinished (0% progress)
    const [modRes] = await pool.query(
      `INSERT INTO course_modules (course_id, title, display_order, is_published) VALUES (?, 'Mod 1', 1, 1)`,
      [courseAId]
    );
    moduleAId = Number(modRes.insertId);
    const [lesRes] = await pool.query(
      `INSERT INTO course_lessons (module_id, title, lesson_type, display_order, is_published) VALUES (?, 'Lesson 1', 'article', 1, 1)`,
      [moduleAId]
    );
    lessonAId = Number(lesRes.insertId);

    // Enroll studentUserId in courseAId (status active, incomplete!)
    const [enrRes] = await pool.query(
      `INSERT INTO course_enrollments (user_id, course_id, enrollment_status, enrolled_at) VALUES (?, ?, 'active', NOW())`,
      [studentUserId, courseAId]
    );
    enrollmentAId = Number(enrRes.insertId);
  });

  after(async () => {
    try {
      if (pool) {
        if (createdCertificateIds.length > 0) {
          await pool.query(
            `DELETE FROM certificate_reissue_history WHERE certificate_id IN (?)`,
            [createdCertificateIds]
          );
          await pool.query(
            `DELETE FROM course_certificates WHERE id IN (?)`,
            [createdCertificateIds]
          );
        }
        if (seededDefaultTemplateId) {
          await pool.query(
            `UPDATE certificate_templates SET active_version_id = NULL, is_default = 0 WHERE id = ?`,
            [seededDefaultTemplateId]
          );
          await pool.query(
            `DELETE FROM certificate_template_versions WHERE template_id = ?`,
            [seededDefaultTemplateId]
          );
          await pool.query(
            `DELETE FROM certificate_templates WHERE id = ?`,
            [seededDefaultTemplateId]
          );
        }
        await pool.query(`DELETE FROM notifications WHERE user_id IN (?)`, [
          [studentUserId, otherStudentUserId],
        ]);
        if (enrollmentAId) {
          await pool.query(`DELETE FROM course_enrollments WHERE id = ?`, [enrollmentAId]);
        }
        if (lessonAId) await pool.query(`DELETE FROM course_lessons WHERE id = ?`, [lessonAId]);
        if (moduleAId) await pool.query(`DELETE FROM course_modules WHERE id = ?`, [moduleAId]);
        for (const cid of [courseAId, courseBId, courseCId]) {
          if (cid) {
            await pool.query(`DELETE FROM course_benefits WHERE course_id = ?`, [cid]);
            await pool.query(`DELETE FROM courses WHERE id = ?`, [cid]);
          }
        }
        if (subcategoryId) await pool.query(`DELETE FROM subcategories WHERE id = ?`, [subcategoryId]);
        if (categoryId) await pool.query(`DELETE FROM categories WHERE id = ?`, [categoryId]);

        const userIds = [
          superAdminId,
          certAdminId,
          deniedAdminId,
          instructorUserId,
          studentUserId,
          otherStudentUserId,
        ].filter(Boolean);
        if (userIds.length > 0) {
          await pool.query(`DELETE FROM users WHERE id IN (?)`, [userIds]);
        }

        if (priorDefaultTemplateId) {
          await pool.query(`UPDATE certificate_templates SET is_default = 0 WHERE is_default = 1 AND id != ?`, [
            priorDefaultTemplateId,
          ]);
          await pool.query(`UPDATE certificate_templates SET is_default = 1 WHERE id = ?`, [
            priorDefaultTemplateId,
          ]);
        }
      }
    } finally {
      env.UPLOAD_DIR = prevUploadDir;
      if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
        fs.rmSync(tempUploadRoot, { recursive: true, force: true });
      }
      await closePool();
    }
  });

  it('0. Lists admin courses (independent of student enrollment) with server-side search and returns active Navy & Gold default template', async () => {
    const courseListRes = await request(app)
      .get('/api/admin/courses')
      .query({ page: 1, limit: 50, search: `MC Course UnenrolledOne ${ts}` })
      .set('Cookie', certAdminCookie)
      .expect(200);

    assert.equal(courseListRes.body.success, true);
    assert.ok(Array.isArray(courseListRes.body.data));
    const matchedCourse = courseListRes.body.data.find((c) => Number(c.id) === courseBId);
    assert.ok(matchedCourse, 'Admin course search must return matching non-enrolled course');
    assert.equal(matchedCourse.duration_hours, 40);

    const tplListRes = await request(app)
      .get('/api/admin/certificates/templates')
      .query({ status: 'active', page: 1, limit: 100 })
      .set('Cookie', certAdminCookie)
      .expect(200);

    assert.equal(tplListRes.body.success, true);
    assert.ok(Array.isArray(tplListRes.body.data));
    const navyDefault = tplListRes.body.data.find(
      (t) => t.slug === 'vidyarthiwala-navy-gold-default'
    );
    assert.ok(navyDefault, 'Vidyarthiwala Official Navy & Gold default template must load when active');
    assert.equal(navyDefault.status, 'active');
    assert.equal(navyDefault.is_default, true);
    assert.ok(navyDefault.active_version_id);
    assert.equal(navyDefault.active_version_status, 'published');
  });

  it('1. Enforces RBAC on /api/admin/certificates/manual-* and /api/certificates/admin/manual-*', async () => {
    await request(app)
      .post('/api/admin/certificates/manual-issue')
      .send({ user_id: studentUserId, course_id: courseBId, reason: 'No auth' })
      .expect(401);

    for (const cookie of [deniedAdminCookie, instructorCookie, studentCookie]) {
      await request(app)
        .post('/api/admin/certificates/manual-preview')
        .set('Cookie', cookie)
        .send({ user_id: studentUserId, course_id: courseBId })
        .expect(403);

      await request(app)
        .post('/api/certificates/admin/manual-issue')
        .set('Cookie', cookie)
        .send({ user_id: studentUserId, course_id: courseBId, reason: 'Denied RBAC test' })
        .expect(403);
    }
  });

  it('2. Previews PDFKit certificate in-memory cleanly without inserting DB rows', async () => {
    const res = await request(app)
      .post('/api/admin/certificates/manual-preview')
      .set('Cookie', certAdminCookie)
      .send({
        user_id: studentUserId,
        course_id: courseBId,
        student_name: 'Display Preview Name',
        duration_or_grade: '40 Hours | Grade: A+',
      })
      .expect(200);

    assert.match(res.headers['content-type'], /application\/pdf/);
    assert.equal(res.body.subarray(0, 5).toString('latin1'), '%PDF-');

    const [rows] = await pool.query(
      `SELECT id FROM course_certificates WHERE user_id = ? AND course_id = ?`,
      [studentUserId, courseBId]
    );
    assert.equal(rows.length, 0);
  });

  it('3. Supports non-enrolled manual issuance (enrollment_id = NULL) across multiple courses without violating UNIQUE(enrollment_id)', async () => {
    // Issue manual certificate for unenrolled student -> Course B via /api/certificates/admin/manual-issue
    const issueB = await request(app)
      .post('/api/certificates/admin/manual-issue')
      .set('Cookie', certAdminCookie)
      .send({
        user_id: studentUserId,
        course_id: courseBId,
        student_name: 'Custom Certificate Display Name',
        course_name: 'Custom Course Display Title',
        completion_date: '2026-12-20',
        issue_date: '2026-12-25',
        duration_or_grade: '40 Hours | Honors',
        reason: 'Recognized prior offline completion under Vidyarthiwala academic board',
      })
      .expect(201);

    const certB = issueB.body.data;
    createdCertificateIds.push(certB.id);
    assert.equal(certB.enrollment_id, null);
    assert.equal(certB.issuance_mode, 'manual');
    assert.equal(certB.issued_by, certAdminId);
    assert.equal(certB.student_name_snapshot, 'Custom Certificate Display Name');
    assert.equal(certB.course_name_snapshot, 'Custom Course Display Title');

    // Confirm underlying master student & course rows remain completely untouched
    const [stuRows] = await pool.query(`SELECT name FROM users WHERE id = ?`, [studentUserId]);
    assert.equal(stuRows[0].name, 'MC stu1');
    const [crsRows] = await pool.query(`SELECT course_name FROM courses WHERE id = ?`, [courseBId]);
    assert.equal(crsRows[0].course_name, `MC Course UnenrolledOne ${ts}`);

    // Issue second non-enrolled manual certificate for Course C on SAME student -> confirms UNIQUE(enrollment_id) allows multiple NULLs!
    const issueC = await request(app)
      .post('/api/admin/certificates/manual-issue')
      .set('Cookie', superAdminCookie)
      .send({
        user_id: studentUserId,
        course_id: courseCId,
        reason: 'Second non-enrolled certificate verifying NULL uniqueness in MariaDB',
      })
      .expect(201);
    createdCertificateIds.push(issueC.body.data.id);
    assert.equal(issueC.body.data.enrollment_id, null);
    assert.equal(issueC.body.data.issuance_mode, 'manual');

    // Confirm disk PDF & SHA-256 on certB
    const [dbCertRows] = await pool.query(
      `SELECT pdf_storage_path, pdf_sha256, issuance_mode, issued_by, manual_reason FROM course_certificates WHERE id = ?`,
      [certB.id]
    );
    const pdfCheck = await readPrivateCertificatePdf(dbCertRows[0].pdf_storage_path, dbCertRows[0].pdf_sha256);
    assert.equal(pdfCheck.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
    assert.equal(dbCertRows[0].issuance_mode, 'manual');
    assert.equal(Number(dbCertRows[0].issued_by), certAdminId);

    // Duplicate manual issuance on same (studentUserId, courseBId) must return 409 Conflict!
    await request(app)
      .post('/api/admin/certificates/manual-issue')
      .set('Cookie', certAdminCookie)
      .send({
        user_id: studentUserId,
        course_id: courseBId,
        reason: 'Should fail due to duplicate active certificate',
      })
      .expect(409);
  });

  it('4. Allows manual issuance for enrolled student with incomplete progress without weakening normal student claim gates', async () => {
    // Verify normal student self-claim STILL rejects incomplete Course A
    await request(app)
      .post(`/api/certificates/claim/${courseAId}`)
      .set('Cookie', studentCookie)
      .expect(400);

    // Now admin manually issues certificate for incomplete Course A
    const issueA = await request(app)
      .post('/api/admin/certificates/manual-issue')
      .set('Cookie', certAdminCookie)
      .send({
        user_id: studentUserId,
        course_id: courseAId,
        reason: 'Manual completion equivalence granted for incomplete online course',
      })
      .expect(201);

    createdCertificateIds.push(issueA.body.data.id);
    assert.equal(issueA.body.data.enrollment_id, enrollmentAId);
    assert.equal(issueA.body.data.issuance_mode, 'manual');

    // Detail endpoint with enrollment_id present AND with enrollment_id NULL both succeed
    const detailNull = await request(app)
      .get(`/api/admin/certificates/${createdCertificateIds[0]}`)
      .set('Cookie', certAdminCookie)
      .expect(200);
    assert.equal(detailNull.body.data.issuance_mode, 'manual');
    assert.ok(detailNull.body.data.manual_reason);
    assert.equal(detailNull.body.data.issued_by_name, 'MC ca');
  });

  it('5. Ledger filters (manual / automatic), Student portal, Public Verify isolation, Reissue & Revoke all work end-to-end', async () => {
    const manualCertId = createdCertificateIds[0];

    // Ledger filter ?issuance_mode=manual
    const ledgerManual = await request(app)
      .get('/api/admin/certificates')
      .query({ issuance_mode: 'manual', course_id: courseBId })
      .set('Cookie', certAdminCookie)
      .expect(200);
    assert.equal(ledgerManual.body.data.length, 1);
    assert.equal(ledgerManual.body.data[0].id, manualCertId);
    assert.equal(ledgerManual.body.data[0].issued_by_name, 'MC ca');

    // Ledger filter ?issuance_mode=automatic must exclude manual records
    const ledgerAuto = await request(app)
      .get('/api/admin/certificates')
      .query({ issuance_mode: 'automatic', course_id: courseBId })
      .set('Cookie', certAdminCookie)
      .expect(200);
    assert.equal(ledgerAuto.body.data.length, 0);

    // Student portal list, detail & download (must NOT expose manual_reason or issued_by)
    const stuList = await request(app)
      .get('/api/certificates/me')
      .set('Cookie', studentCookie)
      .expect(200);
    const foundStu = stuList.body.data.find((c) => c.id === manualCertId);
    assert.ok(foundStu);
    assert.equal(foundStu.manual_reason, undefined);
    assert.equal(foundStu.issued_by, undefined);

    const stuDetail = await request(app)
      .get(`/api/certificates/${manualCertId}`)
      .set('Cookie', studentCookie)
      .expect(200);
    assert.equal(stuDetail.body.data.manual_reason, undefined);
    assert.equal(stuDetail.body.data.issued_by_email, undefined);

    const pdfDownload = await request(app)
      .get(`/api/certificates/${manualCertId}/download`)
      .set('Cookie', studentCookie)
      .expect(200);
    assert.equal(pdfDownload.body.subarray(0, 5).toString('latin1'), '%PDF-');

    // Public verification works with opaque token & strips internal reason/IDs
    const verifyToken = foundStu.verification_token;
    const verifyRes = await request(app)
      .get(`/api/certificates/verify/${verifyToken}`)
      .expect(200);
    assert.equal(verifyRes.body.data.is_valid, true);
    assert.equal(verifyRes.body.data.status, 'active');
    assert.equal(verifyRes.body.data.student_name, 'Custom Certificate Display Name');
    assert.equal(verifyRes.body.data.manual_reason, undefined);
    assert.equal(verifyRes.body.data.issued_by, undefined);

    // Reissue and Revoke on enrollmentless manual cert
    const reissueRes = await request(app)
      .post(`/api/admin/certificates/${manualCertId}/reissue`)
      .set('Cookie', certAdminCookie)
      .send({ reason: 'Rotate QR verification token on manual certificate' })
      .expect(200);
    assert.notEqual(reissueRes.body.data.verification_token, verifyToken);

    const oldTokenCheck = await request(app)
      .get(`/api/certificates/verify/${verifyToken}`)
      .expect(200);
    assert.equal(oldTokenCheck.body.data.status, 'superseded');

    await request(app)
      .post(`/api/admin/certificates/${manualCertId}/revoke`)
      .set('Cookie', certAdminCookie)
      .send({ reason: 'Integration test cleanup revocation' })
      .expect(200);

    const revokedVerify = await request(app)
      .get(`/api/certificates/verify/${reissueRes.body.data.verification_token}`)
      .expect(200);
    assert.equal(revokedVerify.body.data.status, 'revoked');
  });
});
