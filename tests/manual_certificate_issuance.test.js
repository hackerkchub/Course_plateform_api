import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import env from '../src/config/env.js';
import * as certService from '../src/modules/certificates/certificate.service.js';
import * as controller from '../src/modules/certificates/certificate.controller.js';
import {
  manualCertificatePreviewSchema,
  manualCertificateIssueSchema,
  certificateAdminQuerySchema,
} from '../src/modules/certificates/certificate.validation.js';
import {
  adminCertificateRoutes,
  studentCertificateRoutes,
} from '../src/modules/certificates/certificate.routes.js';
import { buildVidyarthiwalaNavyGoldLayout } from '../src/modules/certificates/vidyarthiwala-default-template.js';
import { readPrivateCertificatePdf } from '../src/modules/certificates/certificate-storage.service.js';

function createHttpMocks({ method = 'POST', url = '/', body = {}, query = {}, user = null } = {}) {
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });

  const req = {
    method,
    url,
    originalUrl: url,
    body,
    query,
    params: {},
    headers: {},
    user,
    ip: '127.0.0.1',
    app: { get: () => false },
  };

  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    sentBuffer: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    getHeader(k) {
      return this.headers[k];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      resolveDone({ finished: true, statusCode: this.statusCode, body: payload, headers: this.headers });
      return this;
    },
    send(payload) {
      this.sentBuffer = payload;
      resolveDone({ finished: true, statusCode: this.statusCode, buffer: payload, headers: this.headers });
      return this;
    },
  };

  return { req, res, done };
}

function findMatchingRouteMiddlewares(router, method, pathname) {
  const upper = method.toUpperCase();
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const methods = layer.route.methods || {};
    if (!methods[upper.toLowerCase()]) continue;
    if (layer.route.path === pathname) {
      return layer.route.stack.map((s) => s.handle);
    }
  }
  return null;
}

async function runMiddlewaresWithoutAuthenticate(router, prefixMiddlewares, { method, path: routePath, user, body = {}, query = {} }) {
  const routeStack = findMatchingRouteMiddlewares(router, method, routePath);
  assert.ok(routeStack, `Route ${method} ${routePath} should exist`);
  const fullStack = [...prefixMiddlewares, ...routeStack];
  const { req, res, done } = createHttpMocks({ method, url: routePath, user, body, query });

  let idx = 0;
  function next(err) {
    if (err) {
      res.status(err.statusCode || 500).json({ success: false, message: err.message });
      return;
    }
    if (idx >= fullStack.length) {
      return;
    }
    const fn = fullStack[idx++];
    Promise.resolve(fn(req, res, next)).catch((asyncErr) =>
      res.status(asyncErr.statusCode || 500).json({ success: false, message: asyncErr.message })
    );
  }
  next();
  return done;
}

describe('Manual Certificate Creation & Issuance — Unit, RBAC, Preview, Duplicate & Cleanup Suite', () => {
  let prevUploadDir;
  let tempUploadRoot;

  beforeEach(() => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-manual-cert-unit-'));
    env.UPLOAD_DIR = tempUploadRoot;
    certService._resetRepo();
    certService._resetTemplateResolver();
    certService._resetNotificationEmitter();
  });

  afterEach(() => {
    env.UPLOAD_DIR = prevUploadDir;
    certService._resetRepo();
    certService._resetTemplateResolver();
    certService._resetNotificationEmitter();
    if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
    }
  });

  describe('1. Validation Schemas', () => {
    it('1.1 manualCertificateIssueSchema requires valid user_id, course_id, and reason >= 5 chars', () => {
      const missingReason = manualCertificateIssueSchema.safeParse({
        user_id: 10,
        course_id: 20,
        reason: 'ok',
      });
      assert.equal(missingReason.success, false);

      const badDate = manualCertificateIssueSchema.safeParse({
        user_id: 10,
        course_id: 20,
        completion_date: 'not-a-date',
        reason: 'Valid reason for manual issuance',
      });
      assert.equal(badDate.success, false);

      const valid = manualCertificateIssueSchema.safeParse({
        user_id: '10',
        course_id: '20',
        student_name: 'Aarav Sharma',
        course_name: 'Full Stack Web Development',
        completion_date: '2026-12-20',
        issue_date: '2026-12-25',
        duration_or_grade: '60 Hours | Grade: A+',
        reason: 'Approved offline workshop equivalency',
      });
      assert.equal(valid.success, true);
      assert.equal(valid.data.user_id, 10);
      assert.equal(valid.data.course_id, 20);
      assert.equal(valid.data.duration_or_grade, '60 Hours | Grade: A+');
    });

    it('1.2 manualCertificatePreviewSchema allows previewing without final reason while validating dates', () => {
      const ok = manualCertificatePreviewSchema.safeParse({
        user_id: 5,
        course_id: 7,
        student_name: 'Diya Patel',
      });
      assert.equal(ok.success, true);
    });

    it('1.3 certificateAdminQuerySchema accepts auto, automatic, and manual modes cleanly', () => {
      for (const mode of ['auto', 'automatic', 'manual', 'admin', 'reissue']) {
        const res = certificateAdminQuerySchema.safeParse({ issuance_mode: mode });
        assert.equal(res.success, true, `Expected mode '${mode}' to validate`);
      }
    });
  });

  describe('2. RBAC & Route Middleware Authorization', () => {
    it('2.1 denies students, instructors, and admins without certificates permission on both manual routes', async () => {
      const adminPrefixMiddlewares = adminCertificateRoutes.stack
        .filter((layer) => !layer.route && layer.name !== 'authenticate')
        .map((layer) => layer.handle);

      const studentRouterMiddlewares = studentCertificateRoutes.stack
        .filter((layer) => !layer.route && layer.name !== 'authenticate')
        .map((layer) => layer.handle);

      for (const unauthorizedUser of [
        { id: 100, role: 'user', permissions: null },
        { id: 101, role: 'instructor', permissions: null },
        { id: 102, role: 'admin', permissions: ['dashboard', 'courses'] },
      ]) {
        const resAdminRoute = await runMiddlewaresWithoutAuthenticate(
          adminCertificateRoutes,
          adminPrefixMiddlewares,
          {
            method: 'POST',
            path: '/manual-issue',
            user: unauthorizedUser,
            body: { user_id: 1, course_id: 2, reason: 'Manual override test' },
          }
        );
        assert.equal(resAdminRoute.statusCode, 403);

        const resStudentMountedRoute = await runMiddlewaresWithoutAuthenticate(
          studentCertificateRoutes,
          studentRouterMiddlewares,
          {
            method: 'POST',
            path: '/admin/manual-issue',
            user: unauthorizedUser,
            body: { user_id: 1, course_id: 2, reason: 'Manual override test' },
          }
        );
        assert.equal(resStudentMountedRoute.statusCode, 403);
      }
    });
  });

  describe('3. Service Behavior: Preview, Non-Enrolled & Incomplete Issuance, Duplicate Protection & Rollback Cleanup', () => {
    const baseRecord = {
      user_id: 42,
      user_name: 'Original Student Name',
      user_email: 'student42@example.com',
      user_phone: '9876543210',
      user_role: 'user',
      user_status: 'active',
      course_id: 9,
      course_name: 'Original Course Name',
      course_slug: 'original-course-name',
      course_status: 'published',
      duration_hours: 36,
      enrollment_id: null,
      enrollment_status: null,
      completed_at: null,
      best_assessment_percentage: null,
      certificate_enabled: 1,
      certificate_type: 'Certificate of Completion',
      instructor_name: 'Dr. Kavita Rao',
    };

    const publishedNavyGoldVersion = {
      id: 11,
      template_id: 3,
      version_number: 1,
      publication_status: 'published',
      schema_version: 1,
      page_size: 'A4',
      orientation: 'landscape',
      page_width_pt: 842,
      page_height_pt: 595,
      layout_config_json: buildVidyarthiwalaNavyGoldLayout(),
    };

    it('3.1 previewManualCertificatePdf renders a valid PDF buffer without mutating DB or storing disk files', async () => {
      let createCalled = 0;
      certService._setActiveRepo({
        getStudentAndCourseForManualIssuance: async () => baseRecord,
        createCertificate: async () => {
          createCalled++;
          return null;
        },
      });
      certService._setTemplateResolver(async () => ({
        source: 'default_template',
        template_id: 3,
        template_version_id: 11,
        version: publishedNavyGoldVersion,
        issuance_policy: 'auto',
      }));

      const preview = await certService.previewManualCertificatePdf(
        {
          user_id: 42,
          course_id: 9,
          student_name: 'Custom Certificate Name',
          course_name: 'Custom Course Display Title',
          duration_or_grade: '48 Hours | Distinction',
        },
        { id: 1, role: 'super_admin' }
      );

      assert.equal(preview.contentType, 'application/pdf');
      assert.ok(Buffer.isBuffer(preview.buffer));
      assert.ok(preview.buffer.subarray(0, 5).toString('latin1') === '%PDF-');
      assert.equal(createCalled, 0);

      const privateCertsDir = path.join(tempUploadRoot, 'private', 'certificates');
      assert.equal(fs.existsSync(privateCertsDir), false);
    });

    it('3.2 manualIssueCertificate issues PDFKit+QR certificate for non-enrolled student, records audit + SHA-256 + notification, and isolates student/public outputs', async () => {
      const store = {
        createdData: null,
        audits: [],
        notifications: [],
      };

      certService._setActiveRepo({
        withTransaction: async (cb) => cb({ tx: true }),
        getStudentAndCourseForManualIssuance: async () => baseRecord,
        findCertificateByUserAndCourse: async () => null,
        findCertificateByIdentifier: async () => null,
        createCertificate: async (data) => {
          store.createdData = {
            ...data,
            id: 501,
            issued_by_name: 'Super Admin',
            issued_by_email: 'admin@example.com',
            template_name: 'Vidyarthiwala Official Navy & Gold',
            template_version_number: 1,
          };
          return store.createdData;
        },
        recordCertificateAudit: async (actorId, action, entityId, details) => {
          store.audits.push({ actorId, action, entityId, details });
        },
      });
      certService._setTemplateResolver(async () => ({
        source: 'default_template',
        template_id: 3,
        template_version_id: 11,
        version: publishedNavyGoldVersion,
        issuance_policy: 'auto',
      }));
      certService._setNotificationEmitter(async (eventType, payload) => {
        store.notifications.push({ eventType, payload });
      });

      const issued = await certService.manualIssueCertificate(
        {
          user_id: 42,
          course_id: 9,
          student_name: 'Aarav Custom Snapshot',
          course_name: 'Full Stack Cohort Special Recognition',
          completion_date: '2026-12-20',
          issue_date: '2026-12-25',
          duration_or_grade: '60 Hours | Grade: A+',
          reason: 'Offline capstone recognition verified by academic committee',
        },
        7,
        '127.0.0.1',
        { id: 7, role: 'admin', permissions: ['certificates'] }
      );

      assert.equal(issued.id, 501);
      assert.equal(issued.enrollment_id, null);
      assert.equal(issued.issuance_mode, 'manual');
      assert.equal(issued.issued_by, 7);
      assert.equal(issued.manual_reason, 'Offline capstone recognition verified by academic committee');
      assert.equal(issued.student_name_snapshot, 'Aarav Custom Snapshot');
      assert.equal(issued.course_name_snapshot, 'Full Stack Cohort Special Recognition');
      assert.equal(issued.has_pdf, true);
      assert.equal((issued).pdf_storage_path, undefined);

      // Verify actual stored PDF and SHA-256
      const diskPdf = await readPrivateCertificatePdf(
        store.createdData.pdf_storage_path,
        store.createdData.pdf_sha256
      );
      assert.equal(diskPdf.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
      assert.equal(
        crypto.createHash('sha256').update(diskPdf.buffer).digest('hex'),
        store.createdData.pdf_sha256
      );

      // Verify audit entry and notification
      assert.equal(store.audits.length, 1);
      assert.equal(store.audits[0].action, 'manual_issued');
      assert.equal(store.audits[0].details.issuance_mode, 'manual');
      assert.equal(
        store.audits[0].details.reason,
        'Offline capstone recognition verified by academic committee'
      );
      assert.equal(store.notifications.length, 1);
      assert.equal(store.notifications[0].eventType, 'certificate_issued');
      assert.equal(store.notifications[0].payload.is_manual, true);

      // Student & Public Verify sanitization checks
      certService._setActiveRepo({
        findStudentCertificates: async () => ({ items: [store.createdData], total: 1, page: 1, limit: 20 }),
        findCertificateById: async () => store.createdData,
        findCertificateByIdentifier: async () => store.createdData,
        recordCertificateAudit: async () => {},
      });

      const stuList = await certService.getStudentCertificates(42);
      assert.equal(stuList.items.length, 1);
      assert.equal(stuList.items[0].manual_reason, undefined);
      assert.equal(stuList.items[0].issued_by, undefined);
      assert.equal(stuList.items[0].issued_by_name, undefined);
      assert.equal(stuList.items[0].issued_by_email, undefined);

      const stuDetail = await certService.getStudentCertificateById(501, 42);
      assert.equal(stuDetail.manual_reason, undefined);
      assert.equal(stuDetail.issued_by, undefined);

      const verifyRes = await certService.verifyCertificate(store.createdData.verification_token);
      assert.equal(verifyRes.is_valid, true);
      assert.equal(verifyRes.status, 'active');
      assert.equal(verifyRes.manual_reason, undefined);
      assert.equal(verifyRes.issued_by, undefined);
      assert.equal(verifyRes.user_id, undefined);
    });

    it('3.3 rejects duplicate active certificates (409) and never overwrites existing certs', async () => {
      certService._setActiveRepo({
        withTransaction: async (cb) => cb({ tx: true }),
        getStudentAndCourseForManualIssuance: async () => baseRecord,
        findCertificateByUserAndCourse: async () => ({
          id: 99,
          certificate_number: 'VW-2026-EXIST-1111',
          status: 'active',
        }),
      });
      certService._setTemplateResolver(async () => ({
        source: 'default_template',
        template_id: 3,
        template_version_id: 11,
        version: publishedNavyGoldVersion,
        issuance_policy: 'auto',
      }));

      await assert.rejects(
        () =>
          certService.manualIssueCertificate(
            { user_id: 42, course_id: 9, reason: 'Duplicate check test' },
            1,
            '127.0.0.1',
            { id: 1, role: 'super_admin' }
          ),
        (err) => err.statusCode === 409 && /already exists/i.test(err.message)
      );
    });

    it('3.4 unlinks orphan PDF when DB insert fails inside transaction (zero orphan files on rollback)', async () => {
      certService._setActiveRepo({
        withTransaction: async (cb) => cb({ tx: true }),
        getStudentAndCourseForManualIssuance: async () => baseRecord,
        findCertificateByUserAndCourse: async () => null,
        findCertificateByIdentifier: async () => null,
        createCertificate: async () => {
          throw new Error('Simulated DB failure');
        },
      });
      certService._setTemplateResolver(async () => ({
        source: 'default_template',
        template_id: 3,
        template_version_id: 11,
        version: publishedNavyGoldVersion,
        issuance_policy: 'auto',
      }));

      await assert.rejects(
        () =>
          certService.manualIssueCertificate(
            { user_id: 42, course_id: 9, reason: 'Rollback file cleanup test' },
            1,
            '127.0.0.1',
            { id: 1, role: 'super_admin' }
          ),
        /Simulated DB failure/
      );

      const privateRoot = path.join(tempUploadRoot, 'private', 'certificates');
      const remainingFiles = fs.existsSync(privateRoot)
        ? fs.readdirSync(privateRoot, { recursive: true }).filter((entry) => String(entry).endsWith('.pdf'))
        : [];
      assert.deepEqual(remainingFiles, []);
    });

    it('3.5 controller manualIssueCertificateAdmin returns HTTP 201 and preview returns 200 PDF', async () => {
      certService._setActiveRepo({
        withTransaction: async (cb) => cb({ tx: true }),
        getStudentAndCourseForManualIssuance: async () => baseRecord,
        findCertificateByUserAndCourse: async () => null,
        findCertificateByIdentifier: async () => null,
        createCertificate: async (data) => ({ ...data, id: 777 }),
        recordCertificateAudit: async () => {},
      });
      certService._setTemplateResolver(async () => ({
        source: 'default_template',
        template_id: 3,
        template_version_id: 11,
        version: publishedNavyGoldVersion,
        issuance_policy: 'auto',
      }));
      certService._setNotificationEmitter(async () => {});

      const previewMock = createHttpMocks({
        body: { user_id: 42, course_id: 9 },
        user: { id: 1, role: 'super_admin' },
      });
      await controller.previewManualCertificateAdmin(previewMock.req, previewMock.res, () => {});
      const previewOut = await previewMock.done;
      assert.equal(previewOut.statusCode, 200);
      assert.equal(previewOut.headers['Content-Type'], 'application/pdf');
      assert.ok(previewOut.buffer.subarray(0, 5).toString('latin1') === '%PDF-');

      const issueMock = createHttpMocks({
        body: { user_id: 42, course_id: 9, reason: 'Controller happy path' },
        user: { id: 1, role: 'super_admin' },
      });
      await controller.manualIssueCertificateAdmin(issueMock.req, issueMock.res, () => {});
      const issueOut = await issueMock.done;
      assert.equal(issueOut.statusCode, 201);
      assert.equal(issueOut.body.success, true);
      assert.equal(issueOut.body.data.issuance_mode, 'manual');
    });
  });
});
