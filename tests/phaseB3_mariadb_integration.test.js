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
import * as templateService from '../src/modules/certificates/certificate-template.service.js';
import * as certService from '../src/modules/certificates/certificate.service.js';

describe('Phase B Batch B3: Live MariaDB 10.4.32 Dynamic Certificate Integration Suite', () => {
  let pool;
  let prevUploadDir;
  let tempUploadRoot;

  const ts = Date.now();
  let priorDefaultTemplateId = null;

  let superAdminId;
  let certAdminId;
  let deniedAdminId;
  let instructorUserId;
  let instructorRowId;
  let studentUserId;
  let otherStudentUserId;

  let superAdminCookie;
  let certAdminCookie;
  let deniedAdminCookie;
  let instructorCookie;
  let studentCookie;
  let otherStudentCookie;

  let categoryId;
  let subcategoryId;
  let courseAId;
  let courseBId;
  let moduleAId;
  let lessonAId;
  let enrollmentAId;

  const createdTemplateIds = [];
  const createdCertificateIds = [];

  before(async () => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-b3-mariadb-'));
    env.UPLOAD_DIR = tempUploadRoot;

    certService._resetRepo();
    certService._resetTemplateResolver();
    certService._resetNotificationEmitter();
    templateService._resetTemplateRepo();

    pool = getPool();
    const [dbRows] = await pool.query('SELECT DATABASE() AS db');
    assert.equal(dbRows[0]?.db, 'course_platform_db', 'Must run ONLY against local course_platform_db');

    // Snapshot any existing default template so we restore it faithfully in after()
    const [defRows] = await pool.query(
      `SELECT id FROM certificate_templates WHERE is_default = 1 AND deleted_at IS NULL LIMIT 1`
    );
    if (defRows?.length > 0) {
      priorDefaultTemplateId = Number(defRows[0].id);
    }

    // Create synthetic users for each RBAC role
    const insertUser = async (tag, role, permissions = null) => {
      const [res] = await pool.query(
        `INSERT INTO users (google_id, email, name, role, permissions, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        [
          `g_b3_${tag}_${ts}`,
          `b3_${tag}_${ts}@example.com`,
          `B3 ${tag}`,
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
    otherStudentCookie = `access_token=${generateAccessToken({ id: otherStudentUserId, role: 'user', permissions: null })}`;

    // Synthetic instructor row mapped to Course A ONLY
    const [instRes] = await pool.query(
      `INSERT INTO instructors (user_id, name, email, status)
       VALUES (?, 'Dr. B3 Mentor', ?, 'active')`,
      [instructorUserId, `b3_inst_${ts}@example.com`]
    );
    instructorRowId = Number(instRes.insertId);

    // Synthetic category/subcategory/courses
    const [catRes] = await pool.query(
      `INSERT INTO categories (name, slug, description, status) VALUES (?, ?, 'B3 Cat', 'active')`,
      [`B3 Cat ${ts}`, `b3-cat-${ts}`]
    );
    categoryId = Number(catRes.insertId);

    const [subRes] = await pool.query(
      `INSERT INTO subcategories (category_id, name, slug, description, status) VALUES (?, ?, ?, 'B3 Sub', 'active')`,
      [categoryId, `B3 Sub ${ts}`, `b3-sub-${ts}`]
    );
    subcategoryId = Number(subRes.insertId);

    const [cARes] = await pool.query(
      `INSERT INTO courses (
         course_code, course_name, slug, short_description, description,
         category_id, subcategory_id, instructor_id, course_level, language, mode,
         duration_hours, price, offer_price, status, published_at
       ) VALUES (?, ?, ?, 'Short', '<p>Desc</p>', ?, ?, ?, 'beginner', 'English', 'online', 10, 0, 0, 'published', NOW())`,
      [`B3A-${String(ts).slice(-5)}`, `B3 Course Alpha ${ts}`, `b3-course-a-${ts}`, categoryId, subcategoryId, instructorRowId]
    );
    courseAId = Number(cARes.insertId);

    const [cBRes] = await pool.query(
      `INSERT INTO courses (
         course_code, course_name, slug, short_description, description,
         category_id, subcategory_id, course_level, language, mode,
         duration_hours, price, offer_price, status, published_at
       ) VALUES (?, ?, ?, 'Short B', '<p>Desc B</p>', ?, ?, 'beginner', 'English', 'online', 5, 0, 0, 'published', NOW())`,
      [`B3B-${String(ts).slice(-5)}`, `B3 Course Beta ${ts}`, `b3-course-b-${ts}`, categoryId, subcategoryId]
    );
    courseBId = Number(cBRes.insertId);

    await pool.query(
      `INSERT INTO course_benefits (course_id, certificate_enabled, certificate_type)
       VALUES (?, 1, 'Course Diploma'), (?, 1, 'Honors Track')`,
      [courseAId, courseBId]
    );

    const [modRes] = await pool.query(
      `INSERT INTO course_modules (course_id, title, display_order, is_published) VALUES (?, 'Module 1', 1, 1)`,
      [courseAId]
    );
    moduleAId = Number(modRes.insertId);

    const [lesRes] = await pool.query(
      `INSERT INTO course_lessons (module_id, title, lesson_type, display_order, is_published) VALUES (?, 'Lesson 1', 'video', 1, 1)`,
      [moduleAId]
    );
    lessonAId = Number(lesRes.insertId);

    const [enRes] = await pool.query(
      `INSERT INTO course_enrollments (user_id, course_id, enrollment_source, enrollment_status, enrolled_at)
       VALUES (?, ?, 'free', 'active', NOW())`,
      [studentUserId, courseAId]
    );
    enrollmentAId = Number(enRes.insertId);

    await pool.query(
      `INSERT INTO lesson_progress (user_id, lesson_id, completed) VALUES (?, ?, 1)`,
      [studentUserId, lessonAId]
    );
  });

  after(async () => {
    try {
      if (createdCertificateIds.length > 0) {
        const placeholders = createdCertificateIds.map(() => '?').join(', ');
        await pool.query(
          `DELETE FROM certificate_reissue_history WHERE certificate_id IN (${placeholders})`,
          createdCertificateIds
        );
        await pool.query(
          `DELETE FROM notifications WHERE event_type IN ('certificate_issued', 'certificate_revoked') AND user_id = ?`,
          [studentUserId]
        );
        await pool.query(
          `DELETE FROM course_certificates WHERE id IN (${placeholders})`,
          createdCertificateIds
        );
      }

      if (courseAId || courseBId) {
        const cIds = [courseAId, courseBId].filter(Boolean);
        const ph = cIds.map(() => '?').join(', ');
        await pool.query(`DELETE FROM course_certificate_mappings WHERE course_id IN (${ph})`, cIds);
      }

      if (createdTemplateIds.length > 0) {
        const ph = createdTemplateIds.map(() => '?').join(', ');
        await pool.query(
          `UPDATE certificate_templates SET active_version_id = NULL, is_default = 0 WHERE id IN (${ph})`,
          createdTemplateIds
        );
        await pool.query(
          `DELETE FROM certificate_template_versions WHERE template_id IN (${ph})`,
          createdTemplateIds
        );
        await pool.query(
          `DELETE FROM certificate_templates WHERE id IN (${ph})`,
          createdTemplateIds
        );
      }

      if (priorDefaultTemplateId) {
        await pool.query(
          `UPDATE certificate_templates SET is_default = 1 WHERE id = ?`,
          [priorDefaultTemplateId]
        );
      }

      if (lessonAId) {
        await pool.query(`DELETE FROM lesson_progress WHERE lesson_id = ?`, [lessonAId]);
        await pool.query(`DELETE FROM course_lessons WHERE id = ?`, [lessonAId]);
      }
      if (moduleAId) {
        await pool.query(`DELETE FROM course_modules WHERE id = ?`, [moduleAId]);
      }
      for (const cid of [courseAId, courseBId].filter(Boolean)) {
        await pool.query(`DELETE FROM course_benefits WHERE course_id = ?`, [cid]);
        await pool.query(`DELETE FROM course_enrollments WHERE course_id = ?`, [cid]);
        await pool.query(`DELETE FROM courses WHERE id = ?`, [cid]);
      }
      if (subcategoryId) await pool.query(`DELETE FROM subcategories WHERE id = ?`, [subcategoryId]);
      if (categoryId) await pool.query(`DELETE FROM categories WHERE id = ?`, [categoryId]);
      if (instructorRowId) await pool.query(`DELETE FROM instructors WHERE id = ?`, [instructorRowId]);

      const userIds = [
        superAdminId,
        certAdminId,
        deniedAdminId,
        instructorUserId,
        studentUserId,
        otherStudentUserId,
      ].filter(Boolean);
      if (userIds.length > 0) {
        await pool.query(
          `DELETE FROM users WHERE id IN (${userIds.map(() => '?').join(', ')})`,
          userIds
        );
      }
    } finally {
      env.UPLOAD_DIR = prevUploadDir;
      if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
        fs.rmSync(tempUploadRoot, { recursive: true, force: true });
      }
      await closePool();
    }
  });

  it('M1-M4: HTTP template lifecycle, immutable published v1, composite FK enforcement, and single-default VIRTUAL constraint', async () => {
    // 1. Create Template 1 via HTTP
    const createRes = await request(app)
      .post('/api/admin/certificates/templates')
      .set('Cookie', certAdminCookie)
      .send({
        name: `B3 MariaDB Default ${ts}`,
        slug: `b3-mariadb-default-${ts}`,
        description: 'Live MariaDB template test',
      });
    assert.equal(createRes.statusCode, 201, createRes.body?.message);
    const tpl1Id = createRes.body.data.template.id;
    const v1Id = createRes.body.data.initial_version.id;
    createdTemplateIds.push(tpl1Id);

    // 2. Preview draft PDF via HTTP
    const previewRes = await request(app)
      .post(`/api/admin/certificates/templates/${tpl1Id}/versions/${v1Id}/preview`)
      .set('Cookie', certAdminCookie)
      .send({ student_name: 'MariaDB Preview' });
    assert.equal(previewRes.statusCode, 200);
    assert.equal(previewRes.headers['content-type'], 'application/pdf');
    assert.ok(previewRes.body.slice(0, 5).toString('latin1').startsWith('%PDF-'));

    // 3. Publish v1 via HTTP
    const pubRes = await request(app)
      .post(`/api/admin/certificates/templates/${tpl1Id}/versions/${v1Id}/publish`)
      .set('Cookie', certAdminCookie)
      .send({ activate_on_template: true });
    assert.equal(pubRes.statusCode, 200);
    assert.equal(pubRes.body.data.published_version.publication_status, 'published');

    // 4. Editing published v1 returns 409
    const editPubRes = await request(app)
      .patch(`/api/admin/certificates/templates/${tpl1Id}/versions/${v1Id}`)
      .set('Cookie', certAdminCookie)
      .send({ layout_config_json: templateService.buildDefaultStarterLayout('landscape') });
    assert.equal(editPubRes.statusCode, 409);

    // 5. Set default via HTTP + create/publish Template 2 and switch default (verifies real uq_ct_single_active_default index)
    const def1Res = await request(app)
      .post(`/api/admin/certificates/templates/${tpl1Id}/set-default`)
      .set('Cookie', certAdminCookie)
      .send({});
    assert.equal(def1Res.statusCode, 200);

    const create2Res = await request(app)
      .post('/api/admin/certificates/templates')
      .set('Cookie', superAdminCookie)
      .send({
        name: `B3 Course Override ${ts}`,
        slug: `b3-course-override-${ts}`,
      });
    assert.equal(create2Res.statusCode, 201);
    const tpl2Id = create2Res.body.data.template.id;
    const tpl2v1Id = create2Res.body.data.initial_version.id;
    createdTemplateIds.push(tpl2Id);

    const pub2Res = await request(app)
      .post(`/api/admin/certificates/templates/${tpl2Id}/versions/${tpl2v1Id}/publish`)
      .set('Cookie', superAdminCookie)
      .send({ activate_on_template: true });
    assert.equal(pub2Res.statusCode, 200);

    const def2Res = await request(app)
      .post(`/api/admin/certificates/templates/${tpl2Id}/set-default`)
      .set('Cookie', superAdminCookie)
      .send({});
    assert.equal(def2Res.statusCode, 200);

    const [defaultRows] = await pool.query(
      `SELECT id FROM certificate_templates WHERE is_default = 1 AND deleted_at IS NULL`
    );
    assert.equal(defaultRows.length, 1);
    assert.equal(Number(defaultRows[0].id), tpl2Id);

    // Restore tpl1 as default cleanly
    await request(app)
      .post(`/api/admin/certificates/templates/${tpl1Id}/set-default`)
      .set('Cookie', superAdminCookie)
      .send({});

    // 6. Real MariaDB composite FK rejection on mismatched (template_id, active_template_version_id)
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO course_certificate_mappings (course_id, template_id, active_template_version_id)
           VALUES (?, ?, ?)`,
          [courseBId, tpl1Id, tpl2v1Id]
        ),
      (err) => err.errno === 1452 || err.code === 'ER_NO_REFERENCED_ROW_2'
    );

    // 7. Valid course mapping for Course A using tpl2 (custom template)
    const mapRes = await request(app)
      .put(`/api/admin/certificates/mappings/${courseAId}`)
      .set('Cookie', certAdminCookie)
      .send({
        template_id: tpl2Id,
        active_template_version_id: tpl2v1Id,
        issuance_policy: 'auto',
        mapping_status: 'active',
      });
    assert.equal(mapRes.statusCode, 200);
    assert.equal(mapRes.body.data.template_id, tpl2Id);
  });

  it('M5-M9: End-to-end completion -> PDFKit-QR issuance -> Download -> Reissue -> Superseded Verify -> Revoke -> Strict RBAC', async () => {
    const [tplRows] = await pool.query(
      `SELECT ct.id, ct.active_version_id
       FROM certificate_templates ct
       WHERE ct.slug = ?`,
      [`b3-course-override-${ts}`]
    );
    const tpl2Id = Number(tplRows[0].id);

    // Create a draft v2 and publish v2 for tpl2 so reissue tests version upgrade
    const v2DraftRes = await request(app)
      .post(`/api/admin/certificates/templates/${tpl2Id}/versions`)
      .set('Cookie', superAdminCookie)
      .send({});
    assert.equal(v2DraftRes.statusCode, 201);
    const v2Id = v2DraftRes.body.data.id;
    const v2PubRes = await request(app)
      .post(`/api/admin/certificates/templates/${tpl2Id}/versions/${v2Id}/publish`)
      .set('Cookie', superAdminCookie)
      .send({ activate_on_template: true });
    assert.equal(v2PubRes.statusCode, 200);

    // 1. Student finalizes completion -> triggers real transaction + PDFKit-QR storage + SHA-256 + notification
    const completeRes = await request(app)
      .post(`/api/certificates/complete/${courseAId}`)
      .set('Cookie', studentCookie)
      .send({});
    assert.equal(completeRes.statusCode, 200, completeRes.body?.message);
    const issued = completeRes.body.data.certificate;
    assert.ok(issued && issued.id);
    createdCertificateIds.push(issued.id);
    assert.equal(issued.issuance_mode, 'auto');
    assert.equal(issued.pdf_storage_path, undefined, 'Public/student payload must hide pdf_storage_path');
    assert.match(issued.pdf_sha256, /^[a-f0-9]{64}$/);

    // Verify private PDF exists on disk and passes SHA-256 check
    const [dbCertRows] = await pool.query(`SELECT * FROM course_certificates WHERE id = ?`, [issued.id]);
    const dbCert = dbCertRows[0];
    assert.ok(dbCert.pdf_storage_path);
    const oldToken = dbCert.verification_token;
    const oldStoragePath = dbCert.pdf_storage_path;
    await readPrivateCertificatePdf(oldStoragePath, dbCert.pdf_sha256);

    // 2. Student download & cross-student denial
    const dlRes = await request(app)
      .get(`/api/certificates/${issued.id}/download`)
      .set('Cookie', studentCookie);
    assert.equal(dlRes.statusCode, 200);
    assert.equal(dlRes.headers['content-type'], 'application/pdf');

    const otherDl = await request(app)
      .get(`/api/certificates/${issued.id}/download`)
      .set('Cookie', otherStudentCookie);
    assert.equal(otherDl.statusCode, 403);

    // 3. Instructor HTTP RBAC: assigned Course A read allowed, writes & templates denied (403)
    const instRead = await request(app)
      .get(`/api/admin/certificates/${issued.id}`)
      .set('Cookie', instructorCookie);
    assert.equal(instRead.statusCode, 200);
    assert.equal(instRead.body.data.pdf_storage_path, undefined);

    const instReissueDenied = await request(app)
      .post(`/api/admin/certificates/${issued.id}/reissue`)
      .set('Cookie', instructorCookie)
      .send({ reason: 'Unauthorized instructor reissue' });
    assert.equal(instReissueDenied.statusCode, 403);

    const instTplDenied = await request(app)
      .get('/api/admin/certificates/templates')
      .set('Cookie', instructorCookie);
    assert.equal(instTplDenied.statusCode, 403);

    // Scoped admin without 'certificates' denied 403
    const deniedAdminRes = await request(app)
      .get('/api/admin/certificates/templates')
      .set('Cookie', deniedAdminCookie);
    assert.equal(deniedAdminRes.statusCode, 403);

    // 4. Admin reissues certificate via HTTP to v2Id
    const reissueRes = await request(app)
      .post(`/api/admin/certificates/${issued.id}/reissue`)
      .set('Cookie', certAdminCookie)
      .send({
        reason: 'MariaDB live test reissue to v2',
        template_id: tpl2Id,
        template_version_id: v2Id,
        refresh_snapshots: true,
      });
    assert.equal(reissueRes.statusCode, 200, reissueRes.body?.message);
    assert.equal(reissueRes.body.data.certificate_number, issued.certificate_number);
    assert.equal(reissueRes.body.data.reissue_count, 1);
    assert.equal(reissueRes.body.data.issuance_mode, 'reissue');
    assert.equal(reissueRes.body.data.template_version_id, v2Id);
    assert.equal(reissueRes.body.data.pdf_storage_path, undefined);

    const [reissuedDbRows] = await pool.query(`SELECT * FROM course_certificates WHERE id = ?`, [issued.id]);
    const reissuedDb = reissuedDbRows[0];
    assert.notEqual(reissuedDb.verification_token, oldToken);
    assert.notEqual(reissuedDb.pdf_storage_path, oldStoragePath);
    // Old PDF untouched AND new PDF valid on disk
    await readPrivateCertificatePdf(oldStoragePath, dbCert.pdf_sha256);
    await readPrivateCertificatePdf(reissuedDb.pdf_storage_path, reissuedDb.pdf_sha256);

    // 5. Public verification: old token -> 200 superseded; new token -> 200 active
    const verifyOld = await request(app).get(`/api/certificates/verify/${oldToken}`);
    assert.equal(verifyOld.statusCode, 200);
    assert.equal(verifyOld.body.data.status, 'superseded');
    assert.equal(verifyOld.body.data.is_valid, false);
    assert.equal(verifyOld.body.data.reissue_reason, undefined);

    const verifyNew = await request(app).get(`/api/certificates/verify/${reissuedDb.verification_token}`);
    assert.equal(verifyNew.statusCode, 200);
    assert.equal(verifyNew.body.data.status, 'active');
    assert.equal(verifyNew.body.data.is_valid, true);

    // 6. History & Audits endpoints
    const histRes = await request(app)
      .get(`/api/admin/certificates/${issued.id}/reissue-history`)
      .set('Cookie', instructorCookie); // Instructor CAN read assigned-course history
    assert.equal(histRes.statusCode, 200);
    assert.equal(histRes.body.data.length, 1);
    assert.equal(histRes.body.data[0].previous_pdf_storage_path, undefined);

    const auditRes = await request(app)
      .get(`/api/admin/certificates/${issued.id}/audits`)
      .set('Cookie', certAdminCookie);
    assert.equal(auditRes.statusCode, 200);
    assert.ok(auditRes.body.data.length >= 2);

    // 7. Revoke certificate via HTTP & confirm verification + download behavior
    const revokeRes = await request(app)
      .post(`/api/admin/certificates/${issued.id}/revoke`)
      .set('Cookie', certAdminCookie)
      .send({ reason: 'MariaDB live revocation verification' });
    assert.equal(revokeRes.statusCode, 200);
    assert.equal(revokeRes.body.data.status, 'revoked');

    const verifyRevoked = await request(app).get(`/api/certificates/verify/${issued.certificate_number}`);
    assert.equal(verifyRevoked.statusCode, 200);
    assert.equal(verifyRevoked.body.data.status, 'revoked');
    assert.equal(verifyRevoked.body.data.is_valid, false);
    assert.equal(verifyRevoked.body.data.revocation_reason, undefined);
  });
});
