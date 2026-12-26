import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import request from 'supertest';
import app from '../src/app.js';
import env from '../src/config/env.js';
import { getPool, closePool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import { seedDefaultCertificateTemplate } from '../seeds/002_default_certificate_template.js';
import {
  VIDYARTHIWALA_DEFAULT_TEMPLATE_NAME,
  VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG,
  SYSTEM_CERTIFICATE_ASSETS,
  buildVidyarthiwalaNavyGoldLayout,
  isLegacyVidyarthiwalaDefaultLayout,
} from '../src/modules/certificates/vidyarthiwala-default-template.js';

function createTestPngBuffer(width = 24, height = 10, [r, g, b, a] = [16, 38, 84, 220]) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
import {
  computePdfSha256,
  readPrivateCertificatePdf,
} from '../src/modules/certificates/certificate-storage.service.js';
import {
  ALLOWED_PLACEHOLDER_KEYS,
  renderPdfKitCertificate,
} from '../src/modules/certificates/certificate-pdfkit.renderer.js';
import * as certService from '../src/modules/certificates/certificate.service.js';
import * as templateService from '../src/modules/certificates/certificate-template.service.js';

describe('Vidyarthiwala Premium Navy & Gold Default Certificate Template Suite', () => {
  let pool;
  let prevUploadDir;
  let tempUploadRoot;
  const ts = Date.now();

  let priorDefaultTemplateId = null;
  let preExistingNavyGoldId = null;
  let seededDefaultTemplateId = null;
  let clonedDraftVersionId = null;

  let adminId;
  let noPermAdminId;
  let studentId;
  let studentId2;
  let adminCookie;
  let studentCookie;

  let categoryId;
  let subcategoryId;
  let unmappedCourseId;
  let mappedCourseId;
  let customTemplateId;
  let customVersionId;

  const createdCertIds = [];
  const createdModuleIds = [];
  const createdLessonIds = [];
  const createdEnrollmentIds = [];

  before(async () => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-default-tpl-'));
    env.UPLOAD_DIR = tempUploadRoot;

    certService._resetRepo();
    certService._resetTemplateResolver();
    certService._resetNotificationEmitter();
    templateService._resetTemplateRepo();

    pool = getPool();
    const [dbRows] = await pool.query('SELECT DATABASE() AS db');
    assert.equal(dbRows[0]?.db, 'course_platform_db');

    // Snapshot any prior active default and pre-existing Navy & Gold record so we preserve host state in after()
    const [existingNavyRows] = await pool.query(
      `SELECT id FROM certificate_templates WHERE slug = ? AND deleted_at IS NULL LIMIT 1`,
      [VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG]
    );
    if (existingNavyRows?.length) {
      preExistingNavyGoldId = Number(existingNavyRows[0].id);
    }

    const [defRows] = await pool.query(
      `SELECT id FROM certificate_templates WHERE is_default = 1 AND deleted_at IS NULL LIMIT 1`
    );
    if (defRows?.length) {
      priorDefaultTemplateId = Number(defRows[0].id);
      if (priorDefaultTemplateId !== null) {
        await pool.query(`UPDATE certificate_templates SET is_default = 0 WHERE id = ?`, [
          priorDefaultTemplateId,
        ]);
      }
    }

    // Create isolated test admin & student
    const [admRes] = await pool.query(
      `INSERT INTO users (google_id, email, name, role, permissions, status)
       VALUES (?, ?, 'Default Tpl Admin', 'admin', ?, 'active')`,
      [`g_def_adm_${ts}`, `def_adm_${ts}@example.com`, JSON.stringify(['dashboard', 'certificates'])]
    );
    adminId = Number(admRes.insertId);
    adminCookie = `access_token=${generateAccessToken({ id: adminId, role: 'admin', permissions: ['dashboard', 'certificates'] })}`;

    const [stuRes] = await pool.query(
      `INSERT INTO users (google_id, email, name, role, status)
       VALUES (?, ?, 'Kapil Chilhate · कपिल चिल्हाटे (Long Bilingual Test Name)', 'user', 'active')`,
      [`g_def_stu_${ts}`, `def_stu_${ts}@example.com`]
    );
    studentId = Number(stuRes.insertId);
    studentCookie = `access_token=${generateAccessToken({ id: studentId, role: 'user', permissions: null })}`;

    // Category + Subcategory + Two Completed Courses (one unmapped, one explicitly mapped)
    const [catRes] = await pool.query(
      `INSERT INTO categories (name, slug, description, status) VALUES (?, ?, 'Def Tpl Cat', 'active')`,
      [`DefCat ${ts}`, `def-cat-${ts}`]
    );
    categoryId = Number(catRes.insertId);

    const [subRes] = await pool.query(
      `INSERT INTO subcategories (category_id, name, slug, description, status) VALUES (?, ?, ?, 'Def Tpl Sub', 'active')`,
      [categoryId, `DefSub ${ts}`, `def-sub-${ts}`]
    );
    subcategoryId = Number(subRes.insertId);

    const createCompletedCourse = async (codeSuffix, title, durationHours) => {
      const [cRes] = await pool.query(
        `INSERT INTO courses (
           course_code, course_name, slug, short_description, description,
           category_id, subcategory_id, course_level, language, mode,
           duration_hours, price, offer_price, status, published_at
         ) VALUES (?, ?, ?, 'Short', '<p>Desc</p>', ?, ?, 'beginner', 'English', 'online', ?, 0, 0, 'published', NOW())`,
        [`DEF${codeSuffix}`, title, `def-course-${codeSuffix}-${ts}`, categoryId, subcategoryId, durationHours]
      );
      const cid = Number(cRes.insertId);
      await pool.query(
        `INSERT INTO course_benefits (course_id, certificate_enabled, certificate_type) VALUES (?, 1, 'Certificate of Completion')`,
        [cid]
      );
      const [mRes] = await pool.query(
        `INSERT INTO course_modules (course_id, title, display_order, is_published) VALUES (?, 'Mod 1', 1, 1)`,
        [cid]
      );
      createdModuleIds.push(Number(mRes.insertId));
      const [lRes] = await pool.query(
        `INSERT INTO course_lessons (module_id, title, lesson_type, display_order, is_published) VALUES (?, 'Lesson 1', 'video', 1, 1)`,
        [mRes.insertId]
      );
      createdLessonIds.push(Number(lRes.insertId));
      const [enRes] = await pool.query(
        `INSERT INTO course_enrollments (user_id, course_id, enrollment_source, enrollment_status, enrolled_at)
         VALUES (?, ?, 'free', 'active', NOW())`,
        [studentId, cid]
      );
      createdEnrollmentIds.push(Number(enRes.insertId));
      await pool.query(`INSERT INTO lesson_progress (user_id, lesson_id, completed) VALUES (?, ?, 1)`, [
        studentId,
        lRes.insertId,
      ]);
      return cid;
    };

    unmappedCourseId = await createCompletedCourse(
      `U${String(ts).slice(-4)}`,
      `फुल स्टैक वेब डेवलपमेंट & Cloud Mastery Program ${ts}`,
      24
    );
    mappedCourseId = await createCompletedCourse(
      `M${String(ts).slice(-4)}`,
      `Explicitly Mapped Security Track ${ts}`,
      0
    );

    // Create a custom mapped template (must NOT be overwritten by default seed)
    const customTpl = await templateService.createTemplate(
      {
        name: `Custom Mapped Track ${ts}`,
        slug: `custom-mapped-${ts}`,
      },
      { id: adminId, role: 'admin', permissions: ['certificates'] }
    );
    customTemplateId = customTpl.template.id;
    customVersionId = customTpl.initial_version.id;
    await templateService.publishTemplateVersion(
      customTemplateId,
      customVersionId,
      { activate_on_template: true },
      { id: adminId, role: 'admin', permissions: ['certificates'] }
    );
    await templateService.upsertCourseMapping(
      mappedCourseId,
      {
        template_id: customTemplateId,
        active_template_version_id: customVersionId,
        issuance_policy: 'auto',
        mapping_status: 'active',
      },
      { id: adminId, role: 'admin', permissions: ['certificates'] }
    );
  });

  after(async () => {
    try {
      if (createdCertIds.length > 0) {
        const ph = createdCertIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM certificate_reissue_history WHERE certificate_id IN (${ph})`, createdCertIds);
        await pool.query(`DELETE FROM notifications WHERE user_id IN (?, ?)`, [studentId, studentId2 || studentId]);
        await pool.query(`DELETE FROM course_certificates WHERE id IN (${ph})`, createdCertIds);
      }

      const cIds = [unmappedCourseId, mappedCourseId].filter(Boolean);
      if (cIds.length > 0) {
        const ph = cIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM course_certificate_mappings WHERE course_id IN (${ph})`, cIds);
      }

      const cleanupTplIds = [
        customTemplateId,
        seededDefaultTemplateId && seededDefaultTemplateId !== preExistingNavyGoldId
          ? seededDefaultTemplateId
          : null,
      ].filter(Boolean);
      if (clonedDraftVersionId && seededDefaultTemplateId === preExistingNavyGoldId) {
        await pool.query(`DELETE FROM certificate_template_versions WHERE id = ?`, [
          clonedDraftVersionId,
        ]);
      }
      if (cleanupTplIds.length > 0) {
        const ph = cleanupTplIds.map(() => '?').join(',');
        await pool.query(
          `UPDATE certificate_templates SET active_version_id = NULL, is_default = 0 WHERE id IN (${ph})`,
          cleanupTplIds
        );
        await pool.query(`DELETE FROM certificate_template_versions WHERE template_id IN (${ph})`, cleanupTplIds);
        await pool.query(`DELETE FROM certificate_templates WHERE id IN (${ph})`, cleanupTplIds);
      }

      if (priorDefaultTemplateId) {
        await pool.query(`UPDATE certificate_templates SET is_default = 1 WHERE id = ?`, [
          priorDefaultTemplateId,
        ]);
      }

      if (createdLessonIds.length) {
        const ph = createdLessonIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM lesson_progress WHERE lesson_id IN (${ph})`, createdLessonIds);
        await pool.query(`DELETE FROM course_lessons WHERE id IN (${ph})`, createdLessonIds);
      }
      if (createdModuleIds.length) {
        const ph = createdModuleIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM course_modules WHERE id IN (${ph})`, createdModuleIds);
      }
      if (createdEnrollmentIds.length) {
        const ph = createdEnrollmentIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM course_enrollments WHERE id IN (${ph})`, createdEnrollmentIds);
      }
      if (cIds.length > 0) {
        const ph = cIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM course_benefits WHERE course_id IN (${ph})`, cIds);
        await pool.query(`DELETE FROM courses WHERE id IN (${ph})`, cIds);
      }
      if (subcategoryId) await pool.query(`DELETE FROM subcategories WHERE id = ?`, [subcategoryId]);
      if (categoryId) await pool.query(`DELETE FROM categories WHERE id = ?`, [categoryId]);
      if (adminId || noPermAdminId || studentId || studentId2) {
        const uIds = [adminId, noPermAdminId, studentId, studentId2].filter(Boolean);
        await pool.query(`DELETE FROM users WHERE id IN (${uIds.map(() => '?').join(',')})`, uIds);
      }
    } finally {
      env.UPLOAD_DIR = prevUploadDir;
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
      await closePool();
    }
  });

  it('1. Default template layout definition contains required institutional text, clean header/signature branding, placeholders, QR, assets, and footer', () => {
    assert.ok(ALLOWED_PLACEHOLDER_KEYS.includes('duration_or_grade'));
    for (const orient of ['landscape', 'portrait']) {
      const layout = buildVidyarthiwalaNavyGoldLayout(orient);
      assert.equal(layout.page_size, 'A4');
      assert.equal(layout.orientation, orient);
      assert.equal(layout.background.asset_path, SYSTEM_CERTIFICATE_ASSETS.background);
      assert.equal(layout.qr.enabled, true);
      assert.equal(isLegacyVidyarthiwalaDefaultLayout(layout), false);

      const allTexts = layout.elements.filter((e) => e.type === 'text').map((e) => e.text).join(' | ');
      assert.doesNotMatch(allTexts, /SOFTMAXS SOLUTION LLP/);
      assert.doesNotMatch(allTexts, /Registered Educational Provider/);
      assert.doesNotMatch(allTexts, /Authorized Signatory/);
      assert.doesNotMatch(allTexts, /Director – Vidyarthiwala/);

      assert.match(allTexts, /CERTIFICATE OF COMPLETION/);
      assert.match(allTexts, /COURSE COMPLETION & ACHIEVEMENT/);
      assert.match(allTexts, /THIS IS PROUDLY PRESENTED TO/);
      assert.match(allTexts, /Director of Vidyarthiwala/);
      assert.match(allTexts, /SCAN TO VERIFY/);
      assert.match(allTexts, /vidyarthiwala\.live/);
      assert.match(allTexts, /Under Softmaxs Solution LLP/);

      const sigImageEl = layout.elements.find((e) => e.id === 'director-signature');
      assert.ok(sigImageEl && sigImageEl.type === 'image');
      assert.equal(sigImageEl.asset_path, SYSTEM_CERTIFICATE_ASSETS.directorSignature);
      assert.equal(sigImageEl.fit, 'contain');

      const placeholders = new Set(
        layout.elements.filter((e) => e.type === 'placeholder').map((e) => e.placeholder_key)
      );
      assert.ok(placeholders.has('student_name'));
      assert.ok(placeholders.has('course_name'));
      if (orient === 'landscape') {
        assert.ok(placeholders.has('certificate_number'));
        assert.ok(placeholders.has('completion_date'));
        assert.ok(placeholders.has('issue_date'));
      } else {
        assert.match(allTexts, /\{\{certificate_number\}\}/);
        assert.match(allTexts, /\{\{completion_date\}\}/);
        assert.match(allTexts, /\{\{issue_date\}\}/);
      }
    }
  });

  it('2. Idempotent seed initializes active Navy & Gold default, safely promotes over existing default, preserves mappings/issued certs, and rolls back on failure', async () => {
    // 2A. Fresh DB scenario (no active default) -> creates & activates vidyarthiwala-navy-gold-default
    const res1 = await seedDefaultCertificateTemplate();
    assert.equal(res1.success, true);
    assert.ok(['created_default', 'reactivated_default'].includes(res1.action));
    assert.equal(res1.previousDefaultTemplateId, null);
    seededDefaultTemplateId = res1.templateId;
    assert.ok(seededDefaultTemplateId > 0);
    const initialPublishedVersionId = res1.versionId;

    // Synced system assets exist on disk under UPLOAD_DIR
    assert.ok(
      fs.existsSync(
        path.join(tempUploadRoot, 'public', 'certificate-assets', 'system', 'vidyarthiwala-navy-gold-bg.png')
      )
    );

    // 2B. Second run is strictly idempotent and creates 0 duplicates or extra versions
    const res2 = await seedDefaultCertificateTemplate();
    assert.equal(res2.success, true);
    assert.equal(res2.action, 'already_exists');
    assert.equal(res2.templateId, seededDefaultTemplateId);
    assert.equal(res2.versionId, initialPublishedVersionId);

    // 2C. Switch active default to another custom template and issue a mapped certificate BEFORE re-running seed
    await templateService.setDefaultTemplate(
      customTemplateId,
      { id: adminId, role: 'admin', permissions: ['certificates'] }
    );
    const mappedClaimRes = await request(app)
      .post(`/api/certificates/claim/${mappedCourseId}`)
      .set('Cookie', studentCookie);
    assert.equal(mappedClaimRes.statusCode, 201, mappedClaimRes.body?.message);
    const issuedMappedCert = mappedClaimRes.body.data;
    createdCertIds.push(issuedMappedCert.id);
    const mappedOrigToken = issuedMappedCert.verification_token;
    const mappedOrigSha = issuedMappedCert.pdf_sha256;
    const [[beforeMappedDb]] = await pool.query(`SELECT pdf_storage_path, template_version_id FROM course_certificates WHERE id = ?`, [issuedMappedCert.id]);

    // 2D. Simulate mid-activation error -> MariaDB transaction rollback MUST restore customTemplateId as active default!
    await assert.rejects(
      () =>
        seedDefaultCertificateTemplate({
          beforeActivateHook: async () => {
            throw new Error('Simulated activation failure');
          },
        }),
      /Simulated activation failure/
    );
    const [afterRollbackDefaults] = await pool.query(
      `SELECT id FROM certificate_templates WHERE is_default = 1 AND status = 'active' AND deleted_at IS NULL`
    );
    assert.equal(afterRollbackDefaults.length, 1);
    assert.equal(Number(afterRollbackDefaults[0].id), customTemplateId, 'Rollback must restore prior active default');

    // 2E. Existing DB WITH another active default -> seed safely promotes Navy & Gold without deleting custom template, mappings, or issued certs!
    const resPromoted = await seedDefaultCertificateTemplate();
    assert.equal(resPromoted.success, true);
    assert.equal(resPromoted.action, 'promoted_default');
    assert.equal(resPromoted.templateId, seededDefaultTemplateId);
    assert.equal(resPromoted.versionId, initialPublishedVersionId);
    assert.equal(resPromoted.previousDefaultTemplateId, customTemplateId);

    // Exactly ONE active default exists, respecting MariaDB unique constraint
    const [finalDefaults] = await pool.query(
      `SELECT id, slug FROM certificate_templates WHERE is_default = 1 AND status = 'active' AND deleted_at IS NULL`
    );
    assert.equal(finalDefaults.length, 1);
    assert.equal(finalDefaults[0].slug, VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG);

    // Prior default custom template remains active & preserved cleanly (not deleted/archived!)
    const [[prevCustomTpl]] = await pool.query(
      `SELECT id, status, is_default, active_version_id FROM certificate_templates WHERE id = ?`,
      [customTemplateId]
    );
    assert.equal(prevCustomTpl.status, 'active');
    assert.equal(Number(prevCustomTpl.is_default), 0);
    assert.equal(Number(prevCustomTpl.active_version_id), customVersionId);

    // Verify 0 duplicate slug rows
    const [dupRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM certificate_templates WHERE slug = ? AND deleted_at IS NULL`,
      [VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG]
    );
    assert.equal(Number(dupRows[0].cnt), 1);

    // Verify course-specific mapping stays pinned to customTemplateId
    const [mappingRows] = await pool.query(
      `SELECT template_id, active_template_version_id FROM course_certificate_mappings WHERE course_id = ?`,
      [mappedCourseId]
    );
    assert.equal(Number(mappingRows[0].template_id), customTemplateId);
    assert.equal(Number(mappingRows[0].active_template_version_id), customVersionId);

    // Verify previously issued cert, PDF file, version & verification token remained 100% untouched
    const [[afterMappedDb]] = await pool.query(
      `SELECT verification_token, pdf_sha256, pdf_storage_path, template_version_id FROM course_certificates WHERE id = ?`,
      [issuedMappedCert.id]
    );
    assert.equal(afterMappedDb.verification_token, mappedOrigToken);
    assert.equal(afterMappedDb.pdf_sha256, mappedOrigSha);
    assert.equal(afterMappedDb.pdf_storage_path, beforeMappedDb.pdf_storage_path);
    assert.equal(afterMappedDb.template_version_id, beforeMappedDb.template_version_id);
    await readPrivateCertificatePdf(afterMappedDb.pdf_storage_path, mappedOrigSha);

    // 2F. Running seed again after promotion remains cleanly idempotent
    const res3 = await seedDefaultCertificateTemplate();
    assert.equal(res3.action, 'already_exists');
    assert.equal(res3.templateId, seededDefaultTemplateId);
  });

  it('3. Resolution respects explicit course mapping vs automatic Navy & Gold default fallback', async () => {
    const resolvedUnmapped = await templateService.resolveEffectiveTemplateForCourse(unmappedCourseId);
    assert.equal(resolvedUnmapped.source, 'default_template');
    assert.equal(resolvedUnmapped.template_id, seededDefaultTemplateId);

    const resolvedMapped = await templateService.resolveEffectiveTemplateForCourse(mappedCourseId);
    assert.equal(resolvedMapped.source, 'course_mapping');
    assert.equal(resolvedMapped.template_id, customTemplateId);
  });

  it('4. Student claim on unmapped course issues Navy & Gold PDF with dynamic QR, SHA-256, Devanagari + English, and Under Softmaxs Solution LLP footer', async () => {
    const claimRes = await request(app)
      .post(`/api/certificates/claim/${unmappedCourseId}`)
      .set('Cookie', studentCookie);
    assert.equal(claimRes.statusCode, 201, claimRes.body?.message);
    const cert = claimRes.body.data;
    createdCertIds.push(cert.id);

    assert.equal(cert.template_id, seededDefaultTemplateId);
    assert.match(cert.pdf_sha256, /^[a-f0-9]{64}$/);
    assert.equal(cert.pdf_storage_path, undefined);

    const [[dbRow]] = await pool.query(`SELECT * FROM course_certificates WHERE id = ?`, [cert.id]);
    const renderSnap =
      typeof dbRow.render_snapshot_json === 'string'
        ? JSON.parse(dbRow.render_snapshot_json)
        : dbRow.render_snapshot_json;
    assert.equal(renderSnap.duration_or_grade, '24 Hours');
    assert.equal(renderSnap.organization_name, 'Vidyarthiwala');

    const stored = await readPrivateCertificatePdf(dbRow.pdf_storage_path, dbRow.pdf_sha256);
    assert.equal(computePdfSha256(stored.buffer), dbRow.pdf_sha256);
    assert.equal(stored.buffer.subarray(0, 8).toString('latin1').startsWith('%PDF-1.'), true);

    const latin = stored.buffer.toString('latin1');
    assert.match(latin, /\/MediaBox\s*\[\s*0 0 842 595\s*\]/);
    assert.match(latin, /NotoSans-Regular/);
    assert.match(latin, /NotoSans-Bold/);
    assert.match(latin, /NotoSansDevanagari-Bold/);
    const imageCount = (latin.match(/\/Subtype\s*\/Image/g) || []).length;
    assert.ok(imageCount >= 4, `Expected >=4 embedded images (bg, logo, seal, QR), got ${imageCount}`);

    // Verify footer string is explicitly persisted inside active template layout JSON
    const [[verRow]] = await pool.query(
      `SELECT layout_config_json FROM certificate_template_versions WHERE id = ?`,
      [cert.template_version_id]
    );
    const verLayout =
      typeof verRow.layout_config_json === 'string'
        ? JSON.parse(verRow.layout_config_json)
        : verRow.layout_config_json;
    const footerEl = verLayout.elements.find((e) => e.id === 'footer-llp');
    assert.equal(footerEl?.text, 'Under Softmaxs Solution LLP');
    // Dynamic verification token must verify publicly cleanly
    const verifyRes = await request(app).get(`/api/certificates/verify/${cert.verification_token}`);
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.data.status, 'active');

    // Download endpoint serves identical SHA-256 PDF
    const dlRes = await request(app)
      .get(`/api/certificates/${cert.id}/download`)
      .set('Cookie', studentCookie);
    assert.equal(dlRes.statusCode, 200);
    assert.equal(computePdfSha256(dlRes.body), dbRow.pdf_sha256);
  });

  it('5. Conditional Duration / Grade suppression and published template immutability + draft clone work cleanly', async () => {
    const layout = buildVidyarthiwalaNavyGoldLayout('landscape');
    const pdfWithoutGrade = await renderPdfKitCertificate(
      {
        certificate_number: 'VW-2026-COND-0001',
        verification_url: 'https://vidyarthiwala.live/verify/cond0001',
        student_name: 'Student Without Duration',
        course_name: 'Course Without Duration Or Grade',
        duration_or_grade: '',
      },
      { designJson: layout }
    );
    assert.equal(pdfWithoutGrade.subarray(0, 5).toString('latin1'), '%PDF-');

    // Default template published v1 cannot be mutated in-place (409), but CAN be cloned to draft v2
    const tplDetails = await request(app)
      .get(`/api/admin/certificates/templates/${seededDefaultTemplateId}`)
      .set('Cookie', adminCookie);
    assert.equal(tplDetails.statusCode, 200);
    assert.equal(tplDetails.body.data.name, VIDYARTHIWALA_DEFAULT_TEMPLATE_NAME);
    const pubVerId = tplDetails.body.data.active_version_id;
    const pubVerNumber = Number(tplDetails.body.data.active_version_number || 1);

    const patchPubRes = await request(app)
      .patch(`/api/admin/certificates/templates/${seededDefaultTemplateId}/versions/${pubVerId}`)
      .set('Cookie', adminCookie)
      .send({ layout_config_json: layout });
    assert.equal(patchPubRes.statusCode, 409);

    const cloneDraftRes = await request(app)
      .post(`/api/admin/certificates/templates/${seededDefaultTemplateId}/versions`)
      .set('Cookie', adminCookie)
      .send({ base_version_id: pubVerId });
    assert.equal(cloneDraftRes.statusCode, 201);
    assert.equal(cloneDraftRes.body.data.publication_status, 'draft');
    assert.ok(cloneDraftRes.body.data.version_number > pubVerNumber);
    clonedDraftVersionId = Number(cloneDraftRes.body.data.id);
  });

  it('6. Reusable Director signature upload enforces security, renders in new PDFs without breaking unuploaded/historical PDFs, and supports replace/remove', async () => {
    const [noPermResIns] = await pool.query(
      `INSERT INTO users (google_id, email, name, role, permissions, status)
       VALUES (?, ?, 'No Cert Perm Admin', 'admin', ?, 'active')`,
      [`g_noperm_adm_${ts}`, `noperm_adm_${ts}@example.com`, JSON.stringify(['dashboard'])]
    );
    noPermAdminId = Number(noPermResIns.insertId);
    const noPermAdminCookie = `access_token=${generateAccessToken({ id: noPermAdminId, role: 'admin', permissions: ['dashboard'] })}`;

    // 6A. Auth & RBAC enforcement
    const unauthRes = await request(app).get('/api/admin/certificates/system-assets/director-signature');
    assert.equal(unauthRes.statusCode, 401);
    const studentRes = await request(app)
      .get('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', studentCookie);
    assert.equal(studentRes.statusCode, 403);
    const noPermRes = await request(app)
      .get('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', noPermAdminCookie);
    assert.equal(noPermRes.statusCode, 403);

    // Initially absent
    const initStat = await request(app)
      .get('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie);
    assert.equal(initStat.statusCode, 200);
    assert.equal(initStat.body.data.exists, false);

    // 6B. Reject dangerous/unsupported uploads (SVG, HTML disguised as PNG, WebP disguised as PNG)
    const svgReject = await request(app)
      .post('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie)
      .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
        filename: 'sig.svg',
        contentType: 'image/svg+xml',
      });
    assert.equal(svgReject.statusCode, 400);

    const htmlSpoofReject = await request(app)
      .post('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie)
      .attach('file', Buffer.from('<!doctype html><script>alert(1)</script>'), {
        filename: 'sig.png',
        contentType: 'image/png',
      });
    assert.equal(htmlSpoofReject.statusCode, 400);

    const webpHeader = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
    const webpReject = await request(app)
      .post('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie)
      .attach('file', webpHeader, { filename: 'sig.png', contentType: 'image/png' });
    assert.equal(webpReject.statusCode, 400);

    // 6C. Valid PNG upload persists & is served canonically
    const sigPng1 = createTestPngBuffer(32, 12, [15, 37, 87, 240]);
    const upRes = await request(app)
      .post('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie)
      .attach('file', sigPng1, { filename: 'director-sign.png', contentType: 'image/png' });
    assert.equal(upRes.statusCode, 200);
    assert.equal(upRes.body.data.exists, true);
    assert.equal(upRes.body.data.asset_path, SYSTEM_CERTIFICATE_ASSETS.directorSignature);
    assert.equal(upRes.body.data.mime_type, 'image/png');

    const serveRes = await request(app).get(SYSTEM_CERTIFICATE_ASSETS.directorSignature);
    assert.equal(serveRes.statusCode, 200);
    assert.match(serveRes.headers['cache-control'] || '', /no-store/);
    assert.equal(Buffer.compare(serveRes.body, sigPng1), 0);

    const [stu2Res] = await pool.query(
      `INSERT INTO users (google_id, email, name, role, status)
       VALUES (?, ?, 'Director Sig Student 2', 'user', 'active')`,
      [`g_sig_stu2_${ts}`, `sig_stu2_${ts}@example.com`]
    );
    studentId2 = Number(stu2Res.insertId);

    // 6D. Newly issued manual certificate (for isolated user studentId2) embeds uploaded Director signature (>= 5 images)
    const manualRes1 = await request(app)
      .post('/api/admin/certificates/manual-issue')
      .set('Cookie', adminCookie)
      .send({
        user_id: studentId2,
        course_id: unmappedCourseId,
        template_id: seededDefaultTemplateId,
        reason: 'Director signature verification issuance #1',
      });
    assert.equal(manualRes1.statusCode, 201, manualRes1.body?.message);
    const certWithSig1 = manualRes1.body.data;
    createdCertIds.push(certWithSig1.id);

    const [[dbRow1]] = await pool.query(`SELECT pdf_storage_path, pdf_sha256 FROM course_certificates WHERE id = ?`, [certWithSig1.id]);
    const storedPdf1 = await readPrivateCertificatePdf(dbRow1.pdf_storage_path, dbRow1.pdf_sha256);
    const imgCount1 = (storedPdf1.buffer.toString('latin1').match(/\/Subtype\s*\/Image/g) || []).length;
    assert.ok(imgCount1 >= 5, `Expected >=5 images with director signature (got ${imgCount1})`);

    // 6E. Replace signature with new image -> historical PDF remains byte-identical; remove clears canonical URL cleanly
    const sigPng2 = createTestPngBuffer(36, 14, [180, 120, 20, 255]);
    const repRes = await request(app)
      .post('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie)
      .attach('file', sigPng2, { filename: 'director-sign-v2.png', contentType: 'image/png' });
    assert.equal(repRes.statusCode, 200);
    assert.equal(repRes.body.data.exists, true);

    const delRes = await request(app)
      .delete('/api/admin/certificates/system-assets/director-signature')
      .set('Cookie', adminCookie);
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.body.data.exists, false);

    const afterDelServe = await request(app).get(SYSTEM_CERTIFICATE_ASSETS.directorSignature);
    assert.equal(afterDelServe.statusCode, 404);

    // Prior issued certificate PDF & hash remained completely intact after replace & delete
    const storedPdf1After = await readPrivateCertificatePdf(dbRow1.pdf_storage_path, dbRow1.pdf_sha256);
    assert.equal(Buffer.compare(storedPdf1After.buffer, storedPdf1.buffer), 0);

    // Issuing AFTER signature removal succeeds cleanly without throwing 404
    const manualRes2 = await request(app)
      .post('/api/admin/certificates/manual-issue')
      .set('Cookie', adminCookie)
      .send({
        user_id: studentId2,
        course_id: mappedCourseId,
        template_id: seededDefaultTemplateId,
        reason: 'Director signature removal tolerance issuance #2',
      });
    assert.equal(manualRes2.statusCode, 201, manualRes2.body?.message);
    createdCertIds.push(manualRes2.body.data.id);
  });
});
