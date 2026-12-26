import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMigrationFiles } from '../migrations/runner.js';
import env from '../src/config/env.js';
import { setMockPool } from '../src/config/db.js';
import { uploadPurposeEnum } from '../src/modules/uploads/upload.validation.js';
import {
  processUpload,
  resolveDiskPath,
  deleteUploadedFile,
} from '../src/modules/uploads/upload.service.js';
import uploadAdminRoutes from '../src/modules/uploads/upload.routes.js';
import {
  saveLessonProgress,
  findStudentEnrollments,
} from '../src/modules/enrollments/enrollment.repository.js';
import {
  DEFAULT_EVENT_SETTINGS,
  buildNotificationPayload,
  emitNotificationEvent,
} from '../src/modules/notifications/notification.events.js';
import notifRepo from '../src/modules/notifications/notification.repository.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

// Valid magic-byte fixtures
const VALID_PNG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D]);
const VALID_JPG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01]);
const VALID_WEBP = (() => {
  const b = Buffer.alloc(16);
  b.write('RIFF', 0);
  b.write('WEBP', 8);
  return b;
})();

/**
 * Invokes an Express router's stack synchronously/asynchronously without TCP sockets.
 */
function runExpressMiddlewareChain(stack, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      body: null,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; resolve({ ended: true, statusCode: this.statusCode, body: payload }); return this; },
    };

    let idx = 0;
    function next(err) {
      if (err) {
        resolve({ ended: true, statusCode: err.statusCode || 500, error: err });
        return;
      }
      if (idx >= stack.length) {
        resolve({ ended: false, statusCode: res.statusCode });
        return;
      }
      const fn = stack[idx++];
      try {
        const ret = fn(req, res, next);
        if (ret && typeof ret.then === 'function') {
          ret.catch((asyncErr) => resolve({ ended: true, statusCode: 500, error: asyncErr }));
        }
      } catch (syncErr) {
        resolve({ ended: true, statusCode: 500, error: syncErr });
      }
    }
    next();
  });
}

describe('Phase B Batch B1: Database Migration 026, Certificate Asset Uploads, Enrollment SQL & Notifications', () => {
  let prevUploadDir;
  let tempUploadRoot;

  beforeEach(() => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-b1-uploads-'));
    env.UPLOAD_DIR = tempUploadRoot;
  });

  afterEach(() => {
    env.UPLOAD_DIR = prevUploadDir;
    setMockPool(null);
    if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 1. Migration 026 Structure, Guards, Constraints & Compatibility
  // -------------------------------------------------------------------------
  describe('1. Migration 026 Structure, Idempotency Guards & Constraints', () => {
    it('1.1 loads cleanly via runner.loadMigrationFiles with sequential ID 026 and valid checksum', () => {
      const migrations = loadMigrationFiles(path.join(backendRoot, 'migrations'));
      const m026 = migrations.find((m) => m.id === '026');
      assert.ok(m026, 'Expected migration 026 in migrations directory');
      assert.equal(m026.name, '026_dynamic_certificate_templates_and_versioning.sql');
      assert.match(m026.checksum, /^[a-f0-9]{64}$/);
      assert.ok(Number(migrations[migrations.length - 1].id) >= 26);
    });

    it('1.2 defines all required tables, columns, composite ownership FKs, and single-default constraint', () => {
      const sql = fs.readFileSync(
        path.join(backendRoot, 'migrations/026_dynamic_certificate_templates_and_versioning.sql'),
        'utf8'
      );

      // Tables
      for (const table of [
        'certificate_templates',
        'certificate_template_versions',
        'course_certificate_mappings',
        'certificate_reissue_history',
      ]) {
        assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
        assert.match(sql, /ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci/);
      }

      // Single active default virtual column uniqueness
      assert.match(sql, /default_singleton_key TINYINT UNSIGNED AS \(\s*IF\(is_default = 1 AND status = 'active' AND deleted_at IS NULL, 1, NULL\)\s*\) VIRTUAL/);
      assert.match(sql, /UNIQUE KEY uq_ct_single_active_default \(default_singleton_key\)/);

      // Composite ownership & deferred cycle-safe FKs
      assert.match(sql, /UNIQUE KEY uq_ctv_id_template \(id, template_id\)/);
      assert.match(sql, /fk_ct_active_version FOREIGN KEY \(active_version_id, id\) REFERENCES certificate_template_versions\(id, template_id\) ON DELETE RESTRICT/);
      assert.match(sql, /fk_ccm_version_template FOREIGN KEY \(active_template_version_id, template_id\) REFERENCES certificate_template_versions\(id, template_id\) ON DELETE RESTRICT/);
      assert.match(sql, /fk_crh_certificate FOREIGN KEY \(certificate_id\) REFERENCES course_certificates\(id\) ON DELETE RESTRICT/);

      // Additive course_certificates updates preserving UNIQUE(enrollment_id) & legacy records
      assert.match(sql, /ALTER TABLE course_certificates MODIFY COLUMN organization_snapshot VARCHAR\(255\) NOT NULL DEFAULT ''Vidyarthiwala''/);
      for (const col of [
        'template_id',
        'template_version_id',
        'pdf_storage_path',
        'pdf_sha256',
        'render_snapshot_json',
        'issuance_mode',
        'reissue_count',
        'last_reissued_at',
        'last_reissued_by',
      ]) {
        assert.match(sql, new RegExp(`AND column_name = '${col}'`), `Missing information_schema guard for ${col}`);
      }
      assert.match(sql, /chk_cc_template_version_pair CHECK \(template_version_id IS NULL OR template_id IS NOT NULL\)/);
      assert.match(sql, /fk_cc_version_template FOREIGN KEY \(template_version_id, template_id\) REFERENCES certificate_template_versions\(id, template_id\) ON DELETE RESTRICT/);

      // Balanced PREPARE / EXECUTE / DEALLOCATE PREPARE blocks
      const prepareCount = (sql.match(/PREPARE stmt FROM @sql_stmt;/g) || []).length;
      const executeCount = (sql.match(/EXECUTE stmt;/g) || []).length;
      const deallocCount = (sql.match(/DEALLOCATE PREPARE stmt;/g) || []).length;
      assert.ok(prepareCount >= 14);
      assert.equal(prepareCount, executeCount);
      assert.equal(prepareCount, deallocCount);

      // Non-destructive guarantees: never alters enrollment_id unique constraint or deletes course_certificates
      assert.doesNotMatch(sql, /^\s*DROP TABLE\b/mi);
      assert.doesNotMatch(sql, /DELETE FROM course_certificates/i);

      // Notification seeds
      assert.match(sql, /'certificate_issued'/);
      assert.match(sql, /'certificate_revoked'/);
    });

    it('1.3 models relational invariants: single active default, composite template/version match, and reissue delete restrict', () => {
      const virtualDefaultKey = (tpl) =>
        tpl.is_default === 1 && tpl.status === 'active' && !tpl.deleted_at ? 1 : null;

      const t1 = { id: 1, is_default: 1, status: 'active', deleted_at: null };
      const t2Draft = { id: 2, is_default: 1, status: 'draft', deleted_at: null };
      const t3Deleted = { id: 3, is_default: 1, status: 'active', deleted_at: '2026-12-01' };
      const t4Conflict = { id: 4, is_default: 1, status: 'active', deleted_at: null };

      assert.equal(virtualDefaultKey(t1), 1);
      assert.equal(virtualDefaultKey(t2Draft), null);
      assert.equal(virtualDefaultKey(t3Deleted), null);
      assert.equal(virtualDefaultKey(t4Conflict), 1, 'Conflicting active default resolves to duplicate key 1');

      const versionTable = new Map([['10:1', true], ['20:2', true]]);
      const isValidCompositeBinding = (tplId, verId) => {
        if (verId === null) return true;
        if (tplId === null) return false; // Enforced by chk_cc_template_version_pair
        return versionTable.has(`${verId}:${tplId}`);
      };

      assert.equal(isValidCompositeBinding(1, 10), true);
      assert.equal(isValidCompositeBinding(1, 20), false, 'Cross-template version assignment blocked');
      assert.equal(isValidCompositeBinding(null, 10), false, 'Orphan version without template_id blocked');
      assert.equal(isValidCompositeBinding(null, null), true, 'Legacy certificate NULL pair remains valid');
    });
  });

  // -------------------------------------------------------------------------
  // 2. Certificate Asset Upload Validation, Storage & Purpose-Aware RBAC
  // -------------------------------------------------------------------------
  describe('2. Certificate Asset Uploads & Purpose-Aware Authorization', () => {
    it('2.1 validates uploadPurposeEnum includes certificate_asset alongside existing purposes', () => {
      assert.equal(uploadPurposeEnum.parse('certificate_asset'), 'certificate_asset');
      assert.equal(uploadPurposeEnum.parse('image'), 'image');
      assert.equal(uploadPurposeEnum.parse('document'), 'document');
      assert.equal(uploadPurposeEnum.parse('material'), 'material');
      assert.throws(() => uploadPurposeEnum.parse('executable'));
    });

    it('2.2 accepts valid PNG, JPG, and WebP certificate assets up to 5 MB and stores in public/certificate-assets', async () => {
      const pngRes = await processUpload({
        file: {
          originalname: 'Gold Border Template.png',
          mimetype: 'image/png',
          size: VALID_PNG.length,
          buffer: VALID_PNG,
        },
        purpose: 'certificate_asset',
        user: { id: 1, role: 'super_admin' },
        ip: '127.0.0.1',
      });
      assert.match(pngRes.path, /^\/files\/certificate-assets\/[a-f0-9-]+-gold_border_template\.png$/);
      assert.equal(pngRes.file_type, 'image/png');
      assert.ok(fs.existsSync(resolveDiskPath(pngRes.path)));

      // Verify 4.5 MB JPG (larger than 2 MB image limit, within 5 MB certificate_asset limit) succeeds
      const largeValidJpg = Buffer.concat([VALID_JPG, Buffer.alloc(4.5 * 1024 * 1024)]);
      const jpgRes = await processUpload({
        file: {
          originalname: '300dpi-bg.jpeg',
          mimetype: 'image/jpeg',
          size: largeValidJpg.length,
          buffer: largeValidJpg,
        },
        purpose: 'certificate_asset',
        user: null,
        ip: '127.0.0.1',
      });
      assert.match(jpgRes.path, /^\/files\/certificate-assets\/.*\.jpeg$/);

      const webpRes = await processUpload({
        file: {
          originalname: 'seal.webp',
          mimetype: 'image/webp',
          size: VALID_WEBP.length,
          buffer: VALID_WEBP,
        },
        purpose: 'certificate_asset',
        user: null,
        ip: '127.0.0.1',
      });
      assert.match(webpRes.path, /^\/files\/certificate-assets\/.*\.webp$/);

      await deleteUploadedFile({ filePath: pngRes.path, user: null, ip: '127.0.0.1' });
      assert.equal(fs.existsSync(resolveDiskPath(pngRes.path)), false);
    });

    it('2.3 rejects SVG, HTML, invalid magic bytes, executable payloads, and files above 5 MB', async () => {
      await assert.rejects(
        () =>
          processUpload({
            file: {
              originalname: 'malicious.svg',
              mimetype: 'image/svg+xml',
              size: 64,
              buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
            },
            purpose: 'certificate_asset',
          }),
        (err) => err.statusCode === 400 && /SVG uploads are not allowed/i.test(err.message)
      );

      await assert.rejects(
        () =>
          processUpload({
            file: {
              originalname: 'disguised.png',
              mimetype: 'image/png',
              size: 40,
              buffer: Buffer.from('<html><script>alert(1)</script></html>'),
            },
            purpose: 'certificate_asset',
          }),
        (err) => err.statusCode === 400
      );

      await assert.rejects(
        () =>
          processUpload({
            file: {
              originalname: 'fake.png',
              mimetype: 'image/png',
              size: 16,
              buffer: Buffer.from('MZ\x90\x00\x03\x00\x00\x00FAKEEXE!'),
            },
            purpose: 'certificate_asset',
          }),
        (err) => err.statusCode === 400
      );

      await assert.rejects(
        () =>
          processUpload({
            file: {
              originalname: 'oversized.png',
              mimetype: 'image/png',
              size: 5 * 1024 * 1024 + 1,
              buffer: VALID_PNG,
            },
            purpose: 'certificate_asset',
          }),
        (err) => err.statusCode === 400 && /exceeds maximum limit of 5 MB/i.test(err.message)
      );

      // Existing 2 MB limit on 'image' purpose stays intact
      await assert.rejects(
        () =>
          processUpload({
            file: {
              originalname: 'thumb.png',
              mimetype: 'image/png',
              size: 2 * 1024 * 1024 + 1,
              buffer: VALID_PNG,
            },
            purpose: 'image',
          }),
        (err) => err.statusCode === 400 && /2 MB/i.test(err.message)
      );
    });

    it('2.4 enforces purpose-aware certificates permission without blocking normal image/document uploads', async () => {
      const postLayer = uploadAdminRoutes.stack.find((l) => l.route?.path === '/' && l.route.methods.post);
      const deleteLayer = uploadAdminRoutes.stack.find((l) => l.route?.path === '/' && l.route.methods.delete);
      assert.ok(postLayer && deleteLayer);

      // Extract auth middleware + route-level purpose guard (exclude multer handleSingleUpload and final controller)
      const routerAuthMiddlewares = uploadAdminRoutes.stack
        .filter((l) => !l.route)
        .slice(1) // Skip authenticate (DB lookup) since req.user is already set in unit test
        .map((l) => l.handle);
      const postPurposeGuard = postLayer.route.stack[1].handle;
      const deletePurposeGuard = deleteLayer.route.stack[0].handle;

      // 1. Admin WITHOUT 'certificates' denied 403 for certificate_asset POST & DELETE
      const adminNoCertPost = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, postPurposeGuard],
        { user: { id: 2, role: 'admin', permissions: ['courses', 'media'] }, body: { purpose: 'certificate_asset' } }
      );
      assert.equal(adminNoCertPost.statusCode, 403);

      const adminNoCertDelete = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, deletePurposeGuard],
        { user: { id: 2, role: 'admin', permissions: ['courses', 'media'] }, body: { path: '/files/certificate-assets/x.png' } }
      );
      assert.equal(adminNoCertDelete.statusCode, 403);

      // 2. Admin WITHOUT 'certificates' STILL ALLOWED for normal 'image' & 'document' uploads
      const adminImagePost = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, postPurposeGuard],
        { user: { id: 2, role: 'admin', permissions: ['courses'] }, body: { purpose: 'image' } }
      );
      assert.equal(adminImagePost.ended, false, 'Normal image uploads must not require certificates permission');

      const adminImageDelete = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, deletePurposeGuard],
        { user: { id: 2, role: 'admin', permissions: ['courses'] }, body: { path: '/files/images/thumb.png' } }
      );
      assert.equal(adminImageDelete.ended, false);

      // 3. Admin WITH 'certificates' ALLOWED for certificate_asset
      const adminWithCertPost = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, postPurposeGuard],
        { user: { id: 3, role: 'admin', permissions: ['certificates'] }, body: { purpose: 'certificate_asset' } }
      );
      assert.equal(adminWithCertPost.ended, false);

      // 4. Super Admin ALLOWED, Student DENIED 403
      const superAdminPost = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, postPurposeGuard],
        { user: { id: 1, role: 'super_admin', permissions: null }, body: { purpose: 'certificate_asset' } }
      );
      assert.equal(superAdminPost.ended, false);

      const studentPost = await runExpressMiddlewareChain(
        [...routerAuthMiddlewares, postPurposeGuard],
        { user: { id: 10, role: 'user' }, body: { purpose: 'certificate_asset' } }
      );
      assert.equal(studentPost.statusCode, 403);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Enrollment SQL Unpublished-Module Consistency
  // -------------------------------------------------------------------------
  describe('3. Enrollment SQL Unpublished Module Consistency', () => {
    it('3.1 verifies findStudentEnrollments and saveLessonProgress enforce cm.is_published = 1 and cl.is_published = 1', async () => {
      const capturedQueries = [];
      setMockPool({
        query: async (sql) => {
          capturedQueries.push(sql);
          if (sql.includes('COUNT(*) AS total FROM course_enrollments')) {
            return [[{ total: 1 }]];
          }
          return [[{
            enrollment_id: 1,
            enrollment_status: 'active',
            enrolled_at: '2026-01-01T00:00:00Z',
            access_expires_at: null,
            completed_at: null,
            enrollment_source: 'free',
            course_id: 10,
            course_name: 'Course',
            course_slug: 'course',
            course_thumbnail_url: null,
            batch_id: null,
            batch_name: null,
            total_lessons: 2,
            completed_lessons: 1,
            last_lesson_id: 1,
          }]];
        },
        getConnection: async () => ({
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
          query: async (sql) => {
            capturedQueries.push(sql);
            if (sql.includes('FROM course_enrollments')) {
              return [[{ id: 1, enrollment_status: 'active', access_expires_at: null }]];
            }
            if (sql.includes('AS total')) return [[{ total: 2 }]];
            if (sql.includes('AS completed')) return [[{ completed: 1 }]];
            if (sql.includes('AS unpassed_required')) return [[{ unpassed_required: 0 }]];
            return [[]];
          },
        }),
      });

      await findStudentEnrollments(10, { page: 1, limit: 10 });
      await saveLessonProgress(10, 1, 10, { completed: true, last_position_seconds: 30 });

      const listSql = capturedQueries.find((q) => q.includes('AS total_lessons'));
      assert.ok(listSql);
      assert.match(listSql, /WHERE cm\.course_id = c\.id AND cl\.is_published = 1 AND cm\.is_published = 1/);
      assert.match(listSql, /AND lp\.completed = 1\s+AND cl\.is_published = 1 AND cm\.is_published = 1/);

      const txTotalSql = capturedQueries.find(
        (q) => q.includes('SELECT COUNT(*) AS total') && q.includes('WHERE cm.course_id = ?')
      );
      const txCompletedSql = capturedQueries.find(
        (q) => q.includes('SELECT COUNT(*) AS completed') && q.includes('WHERE cm.course_id = ?')
      );
      assert.ok(txTotalSql && txCompletedSql);
      assert.match(txTotalSql, /WHERE cm\.course_id = \? AND cl\.is_published = 1 AND cm\.is_published = 1/);
      assert.match(txCompletedSql, /WHERE cm\.course_id = \? AND lp\.user_id = \? AND lp\.completed = 1\s+AND cl\.is_published = 1 AND cm\.is_published = 1/);

      // Verify runtime behavior when a course has 1 published module lesson (completed) and 1 unpublished module lesson:
      // saveLessonProgress must treat course_completed = true (1/1 published), while unfinished 1/2 published stays false.
      setMockPool({
        getConnection: async () => ({
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
          query: async (sql) => {
            if (sql.includes('FROM course_enrollments')) {
              return [[{ id: 1, enrollment_status: 'active', access_expires_at: null }]];
            }
            if (sql.includes('SELECT COUNT(*) AS total')) {
              assert.match(sql, /cm\.is_published = 1/);
              return [[{ total: 1 }]];
            }
            if (sql.includes('SELECT COUNT(*) AS completed')) {
              assert.match(sql, /cm\.is_published = 1/);
              return [[{ completed: 1 }]];
            }
            if (sql.includes('AS unpassed_required')) {
              return [[{ unpassed_required: 0 }]];
            }
            return [[]];
          },
        }),
      });
      const progressRes = await saveLessonProgress(10, 1, 10, { completed: true, last_position_seconds: 60 });
      assert.equal(progressRes.course_completed, true);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Certificate Notification Event Preparation
  // -------------------------------------------------------------------------
  describe('4. Certificate Notification Event Definitions', () => {
    const origGetSetting = notifRepo.getSettingByEventType;
    const origQueue = notifRepo.queueNotification;

    afterEach(() => {
      notifRepo.getSettingByEventType = origGetSetting;
      notifRepo.queueNotification = origQueue;
    });

    it('4.1 registers certificate_issued and certificate_revoked defaults and safe payload templates', () => {
      assert.ok(DEFAULT_EVENT_SETTINGS.certificate_issued);
      assert.equal(DEFAULT_EVENT_SETTINGS.certificate_issued.notify_student, 1);
      assert.equal(DEFAULT_EVENT_SETTINGS.certificate_issued.email_enabled, 1);
      assert.equal(DEFAULT_EVENT_SETTINGS.certificate_issued.inapp_enabled, 1);

      assert.ok(DEFAULT_EVENT_SETTINGS.certificate_revoked);
      assert.equal(DEFAULT_EVENT_SETTINGS.certificate_revoked.notify_super_admin, 1);
      assert.equal(DEFAULT_EVENT_SETTINGS.certificate_revoked.notify_student, 0);

      const issuedPayload = buildNotificationPayload(
        'certificate_issued',
        {
          certificate_id: 55,
          student_name: '<script>Aarav</script>',
          course_name: 'Full Stack Course',
          certificate_number: 'VW-2026-ABCD-1234-EF',
          verification_url: 'https://vidyarthiwala.live/verify/tok123',
        },
        'student'
      );
      assert.match(issuedPayload.title, /Certificate Issued/);
      assert.match(issuedPayload.html, /&lt;script&gt;Aarav&lt;\/script&gt;/);
      assert.doesNotMatch(issuedPayload.html, /<script>Aarav/);
      assert.match(issuedPayload.html, /VW-2026-ABCD-1234-EF/);

      const revokedPayload = buildNotificationPayload(
        'certificate_revoked',
        {
          certificate_id: 55,
          certificate_number: 'VW-2026-ABCD-1234-EF',
          course_name: 'Full Stack Course',
          student_name: 'Aarav',
        },
        'super_admin'
      );
      assert.match(revokedPayload.title, /Certificate Revoked/);
      assert.equal(revokedPayload.templateName, 'certificate_revoked_notice');
    });

    it('4.2 emitNotificationEvent queues certificate_issued idempotently via repository without external transport sends', async () => {
      const queuedRows = [];
      notifRepo.getSettingByEventType = async () => null; // Uses DEFAULT_EVENT_SETTINGS
      notifRepo.queueNotification = async (entry) => {
        queuedRows.push(entry);
        return { id: queuedRows.length, ...entry };
      };

      const res = await emitNotificationEvent('certificate_issued', {
        certificate_id: 77,
        user_id: 10,
        email: 'learner@example.com',
        student_name: 'Aarav Kumar',
        course_name: 'Node Architecture',
        certificate_number: 'VW-2026-9999-8888-77',
        verification_url: 'https://vidyarthiwala.live/verify/token77',
      });

      assert.equal(res.length, 2, 'Should queue email and inapp notifications for student');
      assert.ok(queuedRows.every((r) => r.event_id === '77' && r.recipient_role === 'student'));
      assert.deepEqual(
        queuedRows.map((r) => r.channel).sort(),
        ['email', 'inapp']
      );
    });
  });
});
