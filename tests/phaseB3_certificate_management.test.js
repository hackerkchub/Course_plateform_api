import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import env from '../src/config/env.js';
import * as templateService from '../src/modules/certificates/certificate-template.service.js';
import * as certService from '../src/modules/certificates/certificate.service.js';
import * as controller from '../src/modules/certificates/certificate.controller.js';
import {
  adminCertificateRoutes,
  publicCertificateRoutes,
  studentCertificateRoutes,
} from '../src/modules/certificates/certificate.routes.js';
import { PDFKIT_QR_ENGINE } from '../src/modules/certificates/certificate-pdf.constants.js';
import { readPrivateCertificatePdf } from '../src/modules/certificates/certificate-storage.service.js';

function createHttpMocks({ method = 'GET', url = '/', body = {}, query = {}, user = null, headers = {} } = {}) {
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
    headers: {
      ...(user ? { authorization: `Bearer ${jwt.sign({ sub: user.id, role: user.role, permissions: user.permissions ?? null }, env.JWT_ACCESS_SECRET)}` } : {}),
      ...headers,
    },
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

async function invokeRouter(router, opts) {
  const { req, res, done } = createHttpMocks(opts);
  // Bypass DB user lookup only if controller direct invocation or supply mock? Wait: authenticate queries DB!
  // For full route tests without DB, we test authorizePermission + route ordering after req.user or call router on error cases.
  router(req, res, (err) => {
    if (err) {
      res.status(err.statusCode || 500).json({ success: false, message: err.message });
    } else {
      res.status(404).json({ success: false, message: 'Route not found' });
    }
  });
  return done;
}

/**
 * Strips `authenticate` layer from a copy of router layers? Better: inspect route middleware after `authenticate`
 * by calling router handlers cleanly on mock req.user for unit tests (MariaDB integration covers real JWT).
 */
function findMatchingRouteLayers(router, method, pathname) {
  const upper = method.toUpperCase();
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const routeMethods = layer.route.methods || {};
    if (!routeMethods[upper.toLowerCase()]) continue;
    const pattern = layer.route.path
      .replace(/:[^/]+/g, '([^/]+)')
      .replace(/\//g, '\\/');
    const regex = new RegExp(`^${pattern}$`);
    const match = pathname.match(regex);
    if (match) {
      const paramNames = Array.from(layer.route.path.matchAll(/:([^/]+)/g)).map((m) => m[1]);
      const params = {};
      paramNames.forEach((name, idx) => {
        params[name] = decodeURIComponent(match[idx + 1]);
      });
      return { stack: layer.route.stack.map((s) => s.handle), params };
    }
  }
  return null;
}

async function dispatchRoute(router, { method, url, body = {}, query = {}, user = null }) {
  const [pathname] = url.split('?');
  const found = findMatchingRouteLayers(router, method, pathname);
  if (!found) {
    return { statusCode: 404, body: { success: false, message: 'Not matched' } };
  }

  const req = {
    method,
    url,
    originalUrl: url,
    body,
    query,
    params: found.params,
    headers: {},
    user,
    ip: '127.0.0.1',
    app: { get: () => false },
  };

  return new Promise((resolve) => {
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
        resolve({ statusCode: this.statusCode, body: payload, headers: this.headers });
        return this;
      },
      send(payload) {
        this.sentBuffer = payload;
        resolve({ statusCode: this.statusCode, buffer: payload, headers: this.headers });
        return this;
      },
    };

    let idx = 0;
    const stack = found.stack;
    function next(err) {
      if (err) {
        resolve({
          statusCode: err.statusCode || 500,
          body: { success: false, message: err.message },
          error: err,
        });
        return;
      }
      if (idx >= stack.length) {
        resolve({ statusCode: res.statusCode, body: res.body, headers: res.headers });
        return;
      }
      const handler = stack[idx++];
      try {
        const ret = handler(req, res, next);
        if (ret && typeof ret.then === 'function') {
          ret.catch((asyncErr) =>
            resolve({
              statusCode: asyncErr.statusCode || 500,
              body: { success: false, message: asyncErr.message },
              error: asyncErr,
            })
          );
        }
      } catch (syncErr) {
        resolve({
          statusCode: syncErr.statusCode || 500,
          body: { success: false, message: syncErr.message },
          error: syncErr,
        });
      }
    }
    next();
  });
}

describe('Phase B Batch B3: Complete Dynamic Certificate Management System (Mocked Suite)', () => {
  let prevUploadDir;
  let tempUploadRoot;

  // In-memory state shared cleanly between mock templateRepo & mock certRepo
  let state;

  function resetState() {
    state = {
      nextTplId: 1,
      nextVerId: 1,
      nextMapId: 1,
      nextCertId: 100,
      nextHistoryId: 1,
      nextAuditId: 1,
      templates: [],
      versions: [],
      mappings: [],
      courses: [
        { id: 1, course_name: 'Full Stack Architecture', slug: 'full-stack-architecture', status: 'published' },
        { id: 2, course_name: 'DevOps & Cloud Systems', slug: 'devops-cloud-systems', status: 'published' },
        { id: 3, course_name: 'Manual Issuance Bootcamp', slug: 'manual-issuance-bootcamp', status: 'published' },
      ],
      enrollments: {
        '10:1': {
          enrollment_id: 201,
          user_id: 10,
          course_id: 1,
          enrollment_status: 'active',
          enrolled_at: '2026-01-01T00:00:00Z',
          access_expires_at: null,
          completed_at: null,
          user_name: 'Aarav Mehta',
          user_email: 'aarav@example.com',
          course_name: 'Full Stack Architecture',
          course_slug: 'full-stack-architecture',
          course_status: 'published',
          certificate_enabled: 1,
          certificate_type: 'Master Certification',
          instructor_name: 'Dr. Priya Nair',
        },
        '10:2': {
          enrollment_id: 202,
          user_id: 10,
          course_id: 2,
          enrollment_status: 'active',
          enrolled_at: '2026-01-01T00:00:00Z',
          access_expires_at: null,
          completed_at: null,
          user_name: 'Aarav Mehta',
          user_email: 'aarav@example.com',
          course_name: 'DevOps & Cloud Systems',
          course_slug: 'devops-cloud-systems',
          course_status: 'published',
          certificate_enabled: 1,
          certificate_type: 'Specialist Certificate',
          instructor_name: 'Prof. Vikram Joshi',
        },
        '10:3': {
          enrollment_id: 203,
          user_id: 10,
          course_id: 3,
          enrollment_status: 'active',
          enrolled_at: '2026-01-01T00:00:00Z',
          access_expires_at: null,
          completed_at: null,
          user_name: 'Aarav Mehta',
          user_email: 'aarav@example.com',
          course_name: 'Manual Issuance Bootcamp',
          course_slug: 'manual-issuance-bootcamp',
          course_status: 'published',
          certificate_enabled: 1,
          certificate_type: 'Honors Diploma',
          instructor_name: 'Dr. Priya Nair',
        },
        '11:1': {
          enrollment_id: 204,
          user_id: 11,
          course_id: 1,
          enrollment_status: 'active',
          enrolled_at: '2025-01-01T00:00:00Z',
          access_expires_at: '2025-06-01T00:00:00Z', // Expired before completion
          completed_at: null,
          user_name: 'Expired Active User',
          user_email: 'expired@example.com',
          course_name: 'Full Stack Architecture',
          course_slug: 'full-stack-architecture',
          course_status: 'published',
          certificate_enabled: 1,
          certificate_type: 'Master Certification',
          instructor_name: 'Dr. Priya Nair',
        },
        '12:1': {
          enrollment_id: 205,
          user_id: 12,
          course_id: 1,
          enrollment_status: 'completed',
          enrolled_at: '2025-01-01T00:00:00Z',
          access_expires_at: '2025-06-01T00:00:00Z', // Completed BEFORE access expired
          completed_at: '2025-05-15T10:00:00Z',
          user_name: 'Completed Before Expiry User',
          user_email: 'completed@example.com',
          course_name: 'Full Stack Architecture',
          course_slug: 'full-stack-architecture',
          course_status: 'published',
          certificate_enabled: 1,
          certificate_type: 'Master Certification',
          instructor_name: 'Dr. Priya Nair',
        },
      },
      certificates: [],
      reissueHistory: [],
      audits: [],
      notifications: [],
      instructorAssignments: { 50: [1] }, // Instructor 50 owns Course 1 ONLY
      failOnCreateCertificate: false,
      failOnAudit: false,
      simulateRaceConditionOnInsert: false,
    };
  }

  function snapshot(v) {
    return structuredClone(v);
  }

  const mockTemplateRepo = {
    withTransaction: async (cb) => {
      const snap = {
        templates: snapshot(state.templates),
        versions: snapshot(state.versions),
        mappings: snapshot(state.mappings),
        audits: snapshot(state.audits),
      };
      try {
        return await cb({ __tx: true });
      } catch (err) {
        state.templates = snap.templates;
        state.versions = snap.versions;
        state.mappings = snap.mappings;
        state.audits = snap.audits;
        throw err;
      }
    },
    findTemplateById: async (id) => {
      const tpl = state.templates.find((t) => t.id === Number(id));
      if (!tpl) return null;
      const activeVer = state.versions.find((v) => v.id === tpl.active_version_id);
      return {
        ...tpl,
        active_version_number: activeVer?.version_number || null,
        active_version_status: activeVer?.publication_status || null,
        active_layout_config_json: activeVer?.layout_config_json || null,
      };
    },
    findTemplateBySlug: async (slug) => {
      return state.templates.find((t) => t.slug === slug) || null;
    },
    findDefaultActiveTemplate: async () => {
      return state.templates.find((t) => t.is_default && t.status === 'active') || null;
    },
    findTemplates: async (filters = {}) => {
      let items = [...state.templates];
      if (filters.status) items = items.filter((t) => t.status === filters.status);
      if (filters.search) {
        const s = filters.search.toLowerCase();
        items = items.filter(
          (t) =>
            t.name.toLowerCase().includes(s) ||
            t.slug.toLowerCase().includes(s)
        );
      }
      const page = Number(filters.page) || 1;
      const limit = Number(filters.limit) || 20;
      return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit };
    },
    createTemplate: async (data) => {
      const row = {
        id: state.nextTplId++,
        slug: data.slug,
        name: data.name,
        description: data.description || null,
        status: data.status || 'draft',
        is_default: Boolean(data.is_default),
        active_version_id: null,
        created_by: data.created_by || null,
        updated_by: data.updated_by || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.templates.push(row);
      return mockTemplateRepo.findTemplateById(row.id);
    },
    updateTemplateMetadata: async (templateId, updates) => {
      const tpl = state.templates.find((t) => t.id === Number(templateId));
      if (!tpl) return null;
      Object.assign(tpl, updates, { updated_at: new Date().toISOString() });
      return mockTemplateRepo.findTemplateById(tpl.id);
    },
    clearOtherActiveDefaults: async (excludeTemplateId = 0, updatedBy = null) => {
      for (const t of state.templates) {
        if (t.is_default && t.id !== Number(excludeTemplateId)) {
          t.is_default = false;
          t.updated_by = updatedBy || t.updated_by;
        }
      }
    },
    findVersionsByTemplateId: async (templateId) => {
      return state.versions
        .filter((v) => v.template_id === Number(templateId))
        .sort((a, b) => b.version_number - a.version_number);
    },
    findVersionById: async (versionId) => {
      return state.versions.find((v) => v.id === Number(versionId)) || null;
    },
    getNextVersionNumber: async (templateId) => {
      const vers = state.versions.filter((v) => v.template_id === Number(templateId));
      return vers.length === 0 ? 1 : Math.max(...vers.map((v) => v.version_number)) + 1;
    },
    createTemplateVersion: async (data) => {
      const row = {
        id: state.nextVerId++,
        template_id: Number(data.template_id),
        version_number: Number(data.version_number),
        publication_status: data.publication_status || 'draft',
        schema_version: Number(data.schema_version || 1),
        page_size: data.page_size || 'A4',
        orientation: data.orientation || 'landscape',
        page_width_pt: Number(data.page_width_pt || 842),
        page_height_pt: Number(data.page_height_pt || 595),
        background_asset_path: data.background_asset_path || null,
        font_config_json: data.font_config_json || null,
        placeholder_config_json: data.placeholder_config_json || null,
        qr_config_json: data.qr_config_json || null,
        layout_config_json: snapshot(data.layout_config_json),
        published_at: null,
        published_by: null,
        created_by: data.created_by || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.versions.push(row);
      return mockTemplateRepo.findVersionById(row.id);
    },
    updateDraftVersion: async (templateId, versionId, updates) => {
      const ver = state.versions.find(
        (v) =>
          v.id === Number(versionId) &&
          v.template_id === Number(templateId) &&
          v.publication_status === 'draft'
      );
      if (!ver) return { affectedRows: 0, version: null };
      Object.assign(ver, updates, { updated_at: new Date().toISOString() });
      return { affectedRows: 1, version: await mockTemplateRepo.findVersionById(ver.id) };
    },
    supersedePublishedVersions: async (templateId, excludeVersionId) => {
      for (const v of state.versions) {
        if (
          v.template_id === Number(templateId) &&
          v.publication_status === 'published' &&
          v.id !== Number(excludeVersionId)
        ) {
          v.publication_status = 'superseded';
        }
      }
    },
    markVersionPublished: async (templateId, versionId, actorId) => {
      const v = state.versions.find(
        (ver) =>
          ver.id === Number(versionId) &&
          ver.template_id === Number(templateId) &&
          ver.publication_status === 'draft'
      );
      if (!v) return { affectedRows: 0, version: null };
      v.publication_status = 'published';
      v.published_at = new Date().toISOString();
      v.published_by = actorId;
      return { affectedRows: 1, version: v };
    },
    findCourseById: async (courseId) => {
      return state.courses.find((c) => c.id === Number(courseId)) || null;
    },
    countActiveMappingsForTemplate: async (templateId) => {
      return state.mappings.filter(
        (m) => m.template_id === Number(templateId) && m.mapping_status === 'active'
      ).length;
    },
    findCourseMappings: async (filters = {}) => {
      let items = state.mappings.map((m) => {
        const course = state.courses.find((c) => c.id === m.course_id);
        const tpl = state.templates.find((t) => t.id === m.template_id);
        const ver = state.versions.find((v) => v.id === m.active_template_version_id);
        return {
          ...m,
          course_name: course?.course_name || null,
          course_slug: course?.slug || null,
          template_name: tpl?.name || null,
          template_slug: tpl?.slug || null,
          template_status: tpl?.status || null,
          pinned_version_number: ver?.version_number || null,
        };
      });
      if (filters.template_id) items = items.filter((m) => m.template_id === Number(filters.template_id));
      if (filters.mapping_status) items = items.filter((m) => m.mapping_status === filters.mapping_status);
      return { items, total: items.length, page: 1, limit: 20 };
    },
    findCourseCertificateMapping: async (courseId) => {
      const m = state.mappings.find((row) => row.course_id === Number(courseId));
      if (!m) return null;
      const tpl = state.templates.find((t) => t.id === m.template_id);
      return {
        ...m,
        template_name: tpl?.name || null,
        template_slug: tpl?.slug || null,
        template_status: tpl?.status || null,
        template_active_version_id: tpl?.active_version_id || null,
      };
    },
    upsertCourseCertificateMapping: async (data) => {
      let m = state.mappings.find((row) => row.course_id === Number(data.course_id));
      if (!m) {
        m = {
          id: state.nextMapId++,
          course_id: Number(data.course_id),
          template_id: Number(data.template_id),
          active_template_version_id: data.active_template_version_id
            ? Number(data.active_template_version_id)
            : null,
          issuance_policy: data.issuance_policy || 'auto',
          mapping_status: data.mapping_status || 'active',
          created_by: data.actor_id,
          updated_by: data.actor_id,
        };
        state.mappings.push(m);
      } else {
        Object.assign(m, {
          template_id: Number(data.template_id),
          active_template_version_id: data.active_template_version_id
            ? Number(data.active_template_version_id)
            : null,
          issuance_policy: data.issuance_policy || 'auto',
          mapping_status: data.mapping_status || 'active',
          updated_by: data.actor_id,
        });
      }
      return mockTemplateRepo.findCourseCertificateMapping(data.course_id);
    },
    updateCourseMappingStatus: async (courseId, status, actorId) => {
      const m = state.mappings.find((row) => row.course_id === Number(courseId));
      if (!m) return null;
      m.mapping_status = status;
      m.updated_by = actorId;
      return mockTemplateRepo.findCourseCertificateMapping(courseId);
    },
    deleteCourseCertificateMapping: async (courseId) => {
      const before = state.mappings.length;
      state.mappings = state.mappings.filter((row) => row.course_id !== Number(courseId));
      return before - state.mappings.length > 0;
    },
    recordTemplateAudit: async (entry) => {
      state.audits.push({ id: state.nextAuditId++, ...entry, created_at: new Date().toISOString() });
    },
  };

  const mockCertRepo = {
    withTransaction: async (cb) => {
      const snap = {
        enrollments: snapshot(state.enrollments),
        certificates: snapshot(state.certificates),
        reissueHistory: snapshot(state.reissueHistory),
        audits: snapshot(state.audits),
      };
      try {
        return await cb({ __tx: true });
      } catch (err) {
        state.enrollments = snap.enrollments;
        state.certificates = snap.certificates;
        state.reissueHistory = snap.reissueHistory;
        state.audits = snap.audits;
        throw err;
      }
    },
    isInstructorAssignedToCourse: async (actorId, courseId) => {
      return (state.instructorAssignments[Number(actorId)] || []).includes(Number(courseId));
    },
    getInstructorAssignedCourseIds: async (actorId) => {
      return [...(state.instructorAssignments[Number(actorId)] || [])];
    },
    getEnrollmentByUserAndCourse: async (userId, courseId) => {
      return state.enrollments[`${userId}:${courseId}`] || null;
    },
    getEnrollmentWithCourseAndUser: async (enrollmentId) => {
      return Object.values(state.enrollments).find((e) => e.enrollment_id === Number(enrollmentId)) || null;
    },
    countCourseLessonsAndProgress: async () => ({ totalLessons: 3, completedLessons: 3 }),
    getCourseAssessmentsAndResults: async () => [
      { assessment_id: 1, title: 'Final Exam', assessment_type: 'final_assessment', passing_percentage: 70, has_passed: true },
    ],
    markEnrollmentCompleted: async (enrollmentId, completedAt) => {
      const en = Object.values(state.enrollments).find((e) => e.enrollment_id === Number(enrollmentId));
      if (en && en.enrollment_status === 'active') {
        en.enrollment_status = 'completed';
        en.completed_at = completedAt.toISOString();
      }
      return true;
    },
    findCertificateByEnrollment: async (enrollmentId) => {
      return state.certificates.find((c) => c.enrollment_id === Number(enrollmentId)) || null;
    },
    findCertificateById: async (id) => {
      const c = state.certificates.find((row) => row.id === Number(id));
      if (!c) return null;
      const en = Object.values(state.enrollments).find((e) => e.enrollment_id === c.enrollment_id);
      return {
        ...c,
        current_student_name: en?.user_name || c.student_name_snapshot,
        student_email: en?.user_email || 'student@example.com',
        current_course_name: en?.course_name || c.course_name_snapshot,
      };
    },
    findCertificateByIdentifier: async (identifier) => {
      const t = String(identifier).trim();
      return (
        state.certificates.find(
          (c) => c.certificate_number.toUpperCase() === t.toUpperCase() || c.verification_token === t
        ) || null
      );
    },
    createCertificate: async (data) => {
      if (state.failOnCreateCertificate) {
        throw new Error('Simulated DB insert failure after PDF write');
      }
      if (state.simulateRaceConditionOnInsert) {
        state.simulateRaceConditionOnInsert = false;
        // Another concurrent worker already inserted this enrollment's certificate
        state.certificates.push({
          id: state.nextCertId++,
          certificate_number: 'VW-2026-RACE-WINN-01',
          verification_token: 'winnertoken'.padEnd(48, 'a'),
          enrollment_id: Number(data.enrollment_id),
          user_id: Number(data.user_id),
          course_id: Number(data.course_id),
          student_name_snapshot: data.student_name_snapshot,
          course_name_snapshot: data.course_name_snapshot,
          organization_snapshot: data.organization_snapshot,
          instructor_name_snapshot: data.instructor_name_snapshot,
          course_completed_at: data.course_completed_at,
          issued_at: data.issued_at,
          status: 'active',
          pdf_storage_path: null,
          pdf_sha256: 'racewinnerhash'.padEnd(64, '0'),
          template_id: data.template_id,
          template_version_id: data.template_version_id,
          render_snapshot_json: data.render_snapshot_json,
          issuance_mode: data.issuance_mode || 'auto',
          reissue_count: 0,
        });
        const dup = new Error('Duplicate enrollment_id');
        dup.code = 'ER_DUP_ENTRY';
        throw dup;
      }

      const row = {
        id: state.nextCertId++,
        ...data,
        reissue_count: 0,
        last_reissued_at: null,
        last_reissued_by: null,
        revoked_at: null,
        revoked_by: null,
        revocation_reason: null,
        course_slug: 'course-slug',
      };
      state.certificates.push(row);
      return row;
    },
    updateCertificateForReissue: async (certId, updateData) => {
      const c = state.certificates.find((row) => row.id === Number(certId));
      if (!c) return null;
      Object.assign(c, updateData, { issuance_mode: 'reissue' });
      return c;
    },
    createReissueHistory: async (entry) => {
      const row = {
        id: state.nextHistoryId++,
        ...entry,
        created_at: new Date().toISOString(),
      };
      state.reissueHistory.push(row);
      return row;
    },
    findReissueHistoryByCertificateId: async (certId) => {
      return state.reissueHistory
        .filter((h) => h.certificate_id === Number(certId))
        .slice()
        .reverse();
    },
    findReissueHistoryByPreviousToken: async (token) => {
      const hit = [...state.reissueHistory]
        .reverse()
        .find((h) => h.previous_verification_token === token);
      if (!hit) return null;
      const cert = state.certificates.find((c) => c.id === hit.certificate_id);
      return {
        id: hit.id,
        certificate_id: hit.certificate_id,
        created_at: hit.created_at,
        current_certificate_number: cert?.certificate_number,
        course_name_snapshot: cert?.course_name_snapshot,
        current_status: cert?.status,
      };
    },
    updateCertificateStatus: async (id, updateData) => {
      const c = state.certificates.find((row) => row.id === Number(id));
      if (!c) return null;
      Object.assign(c, updateData);
      return c;
    },
    findCertificates: async (filters = {}) => {
      let items = [...state.certificates];
      if (filters.course_id) items = items.filter((c) => c.course_id === Number(filters.course_id));
      if (Array.isArray(filters.instructor_course_ids)) {
        items = items.filter((c) => filters.instructor_course_ids.includes(c.course_id));
      }
      if (filters.issuance_mode) items = items.filter((c) => c.issuance_mode === filters.issuance_mode);
      if (filters.certificate_number) items = items.filter((c) => c.certificate_number === filters.certificate_number);
      if (filters.status) items = items.filter((c) => c.status === filters.status);
      return { items, total: items.length, page: 1, limit: 20 };
    },
    findStudentCertificates: async (userId) => {
      const items = state.certificates.filter((c) => c.user_id === Number(userId));
      return { items, total: items.length, page: 1, limit: 20 };
    },
    recordCertificateAudit: async (actorId, action, entityId, details, ipAddress) => {
      if (state.failOnAudit) {
        throw new Error('Simulated audit log failure');
      }
      state.audits.push({
        id: state.nextAuditId++,
        actor_id: actorId,
        action: `certificate.${action}`,
        entity_type: 'certificate',
        entity_id: entityId,
        new_value: details,
        ip_address: ipAddress,
        created_at: new Date().toISOString(),
      });
    },
    findCertificateAuditLogs: async (certId) => {
      const items = state.audits
        .filter((a) => a.entity_type === 'certificate' && a.entity_id === Number(certId))
        .slice()
        .reverse();
      return { items, total: items.length, page: 1, limit: 25 };
    },
  };

  const superAdmin = { id: 1, role: 'super_admin', permissions: null };
  const certAdmin = { id: 2, role: 'admin', permissions: ['dashboard', 'certificates'] };
  const deniedAdmin = { id: 3, role: 'admin', permissions: ['dashboard', 'courses'] };
  const instructor50 = { id: 50, role: 'instructor', permissions: null };
  const student10 = { id: 10, role: 'user', permissions: null };

  let seededDefaultTemplate;

  beforeEach(async () => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-b3-mock-'));
    env.UPLOAD_DIR = tempUploadRoot;

    resetState();
    templateService._setActiveTemplateRepo(mockTemplateRepo);
    certService._setActiveRepo(mockCertRepo);
    certService._resetTemplateResolver();
    certService._setNotificationEmitter(async (eventType, eventData) => {
      state.notifications.push({ eventType, eventData });
      return [{ id: state.notifications.length }];
    });

    // Seed and publish an initial active default template so issuance works seamlessly
    const created = await templateService.createTemplate(
      {
        name: 'Vidyarthiwala Executive Landscape',
        slug: 'executive-landscape',
        description: 'Default institutional certificate layout',
      },
      superAdmin
    );
    const pub = await templateService.publishTemplateVersion(
      created.template.id,
      created.initial_version.id,
      { activate_on_template: true },
      superAdmin
    );
    const defTpl = await templateService.setDefaultTemplate(created.template.id, superAdmin);
    seededDefaultTemplate = { template: defTpl, version: pub.published_version };
  });

  afterEach(() => {
    templateService._resetTemplateRepo();
    certService._resetRepo();
    certService._resetTemplateResolver();
    certService._resetNotificationEmitter();
    env.UPLOAD_DIR = prevUploadDir;
    if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 1-6. Template Creation, Versioning, Immutability, Preview, Publish, Default
  // -------------------------------------------------------------------------
  describe('1. Template & Version Lifecycle Management', () => {
    it('1.1 creates draft template with initial v1 layout, edits draft, and previews PDF without persistence', async () => {
      const created = await templateService.createTemplate(
        {
          name: 'Portrait Honors Design',
          initial_layout: templateService.buildDefaultStarterLayout('portrait'),
        },
        certAdmin
      );
      assert.equal(created.template.status, 'draft');
      assert.equal(created.initial_version.version_number, 1);
      assert.equal(created.initial_version.publication_status, 'draft');

      const editedLayout = templateService.buildDefaultStarterLayout('portrait');
      editedLayout.safe_margin_pt = 28;
      const updated = await templateService.updateDraftVersion(
        created.template.id,
        created.initial_version.id,
        { layout_config_json: editedLayout },
        certAdmin
      );
      assert.equal(updated.layout_config_json.safe_margin_pt, 28);

      const beforeCertCount = state.certificates.length;
      const beforeNotifCount = state.notifications.length;
      const preview = await templateService.previewDraftVersion(
        created.template.id,
        created.initial_version.id,
        { student_name: 'Preview Candidate' },
        certAdmin
      );
      assert.equal(preview.contentType, 'application/pdf');
      assert.ok(Buffer.isBuffer(preview.buffer));
      assert.ok(preview.buffer.slice(0, 5).toString('latin1').startsWith('%PDF-'));
      assert.equal(state.certificates.length, beforeCertCount, 'Preview must not insert certificates');
      assert.equal(state.notifications.length, beforeNotifCount, 'Preview must not emit notifications');

      // Unsaved draft layout preview override works without mutating saved DB draft
      const unsavedLayout = templateService.buildDefaultStarterLayout('landscape');
      const customPreview = await templateService.previewDraftVersion(
        created.template.id,
        created.initial_version.id,
        { student_name: 'Unsaved Override Candidate', layout_config_json: unsavedLayout },
        certAdmin
      );
      assert.equal(customPreview.contentType, 'application/pdf');
      const afterVer = await templateService.getTemplateDetails(created.template.id, certAdmin);
      assert.equal(afterVer.versions[0].orientation, 'portrait', 'Preview override must not mutate saved draft');
    });

    it('1.2 published version is strictly immutable (409 on edit) and creating v2 supersedes v1 only after publish', async () => {
      const tplId = seededDefaultTemplate.template.id;
      const v1Id = seededDefaultTemplate.version.id;

      await assert.rejects(
        () =>
          templateService.updateDraftVersion(
            tplId,
            v1Id,
            { layout_config_json: templateService.buildDefaultStarterLayout('landscape') },
            superAdmin
          ),
        (err) => err.statusCode === 409
      );

      const v2 = await templateService.createDraftVersion(tplId, { base_version_id: v1Id }, superAdmin);
      assert.equal(v2.version_number, 2);
      assert.equal(v2.publication_status, 'draft');

      await templateService.publishTemplateVersion(tplId, v2.id, { activate_on_template: true }, superAdmin);
      const versions = await templateService.getVersionHistory(tplId, superAdmin);
      const v1After = versions.find((v) => v.id === v1Id);
      const v2After = versions.find((v) => v.id === v2.id);
      assert.equal(v1After.publication_status, 'superseded');
      assert.equal(v2After.publication_status, 'published');
    });

    it('1.3 replaces active default template cleanly while rejecting draft/unmapped defaults', async () => {
      const draftTpl = await templateService.createTemplate(
        { name: 'Unpublished Draft Only' },
        superAdmin
      );
      await assert.rejects(
        () => templateService.setDefaultTemplate(draftTpl.template.id, superAdmin),
        (err) => err.statusCode === 400
      );

      await templateService.publishTemplateVersion(
        draftTpl.template.id,
        draftTpl.initial_version.id,
        { activate_on_template: true },
        superAdmin
      );
      await templateService.setDefaultTemplate(draftTpl.template.id, superAdmin);

      const defaults = state.templates.filter((t) => t.is_default);
      assert.equal(defaults.length, 1);
      assert.equal(defaults[0].id, draftTpl.template.id);
    });

    it('1.4 rejects cross-template version attachment and out-of-bounds/invalid layouts', async () => {
      const tplB = await templateService.createTemplate({ name: 'Template B' }, superAdmin);
      await templateService.publishTemplateVersion(tplB.template.id, tplB.initial_version.id, {}, superAdmin);

      // Cross-template version ID mismatch in mapping must throw 400
      await assert.rejects(
        () =>
          templateService.upsertCourseMapping(
            1,
            {
              template_id: seededDefaultTemplate.template.id,
              active_template_version_id: tplB.initial_version.id,
            },
            superAdmin
          ),
        (err) => err.statusCode === 400
      );

      // Out-of-bounds element rejected cleanly on draft update
      const badTpl = await templateService.createTemplate({ name: 'OutOfBounds' }, superAdmin);
      const badLayout = templateService.buildDefaultStarterLayout('landscape');
      badLayout.elements[0].x = 5000;
      await assert.rejects(
        () =>
          templateService.updateDraftVersion(
            badTpl.template.id,
            badTpl.initial_version.id,
            { layout_config_json: badLayout },
            superAdmin
          ),
        (err) => err.statusCode === 400 || err.statusCode === 422
      );
    });
  });

  // -------------------------------------------------------------------------
  // 7-12. Course Mappings, Auto/Manual Issuance, Expiry, Failure Cleanup & Races
  // -------------------------------------------------------------------------
  describe('2. Course Mapping Resolution, Auto/Manual Issuance, Expiry & Failure Safety', () => {
    it('2.1 resolves default template ONLY when no explicit mapping exists; blocks inactive mapping', async () => {
      const unmapped = await templateService.resolveEffectiveTemplateForCourse(1);
      assert.equal(unmapped.source, 'default_template');
      assert.equal(unmapped.template_id, seededDefaultTemplate.template.id);

      const customTpl = await templateService.createTemplate({ name: 'Cloud Specialty' }, superAdmin);
      await templateService.publishTemplateVersion(
        customTpl.template.id,
        customTpl.initial_version.id,
        { activate_on_template: true },
        superAdmin
      );

      await templateService.upsertCourseMapping(
        2,
        { template_id: customTpl.template.id, issuance_policy: 'manual', mapping_status: 'active' },
        superAdmin
      );

      const mapped = await templateService.resolveEffectiveTemplateForCourse(2);
      assert.equal(mapped.source, 'course_mapping');
      assert.equal(mapped.template_id, customTpl.template.id);
      assert.equal(mapped.issuance_policy, 'manual');

      // Deactivating mapping must block rather than silently falling back to default
      await templateService.updateCourseMappingStatus(2, 'inactive', superAdmin);
      await assert.rejects(
        () => templateService.resolveEffectiveTemplateForCourse(2),
        (err) => err.statusCode === 400
      );
    });

    it('2.2 automatic issuance generates private PDFKit-QR PDF, stores SHA-256, and emits notification after commit', async () => {
      const res = await certService.finalizeCourseCompletion(10, 1, '127.0.0.1');
      assert.equal(res.issuance_policy, 'auto');
      assert.ok(res.certificate);
      assert.equal(res.certificate.issuance_mode, 'auto');
      assert.equal(res.certificate.pdf_storage_path, undefined, 'API response must sanitize pdf_storage_path');
      assert.equal(res.certificate.has_pdf, true);
      assert.match(res.certificate.pdf_sha256, /^[a-f0-9]{64}$/);
      assert.equal(state.notifications.length, 1);
      assert.equal(state.notifications[0].eventType, 'certificate_issued');

      // Raw DB row has pdf_storage_path on disk
      const dbCert = state.certificates[0];
      assert.ok(dbCert.pdf_storage_path);
      const readBack = await readPrivateCertificatePdf(dbCert.pdf_storage_path, dbCert.pdf_sha256);
      assert.equal(readBack.sha256, dbCert.pdf_sha256);
    });

    it('2.3 manual course policy skips auto-issuance until admin issues with issuance_mode=admin', async () => {
      await templateService.upsertCourseMapping(
        3,
        {
          template_id: seededDefaultTemplate.template.id,
          issuance_policy: 'manual',
          mapping_status: 'active',
        },
        superAdmin
      );

      const finalized = await certService.finalizeCourseCompletion(10, 3);
      assert.equal(finalized.completion.is_course_completed, true);
      assert.equal(finalized.issuance_policy, 'manual');
      assert.equal(finalized.certificate, null);
      assert.equal(state.certificates.length, 0);
      assert.equal(state.notifications.length, 0);

      const issued = await certService.issueCertificateForEnrollment({
        userId: 10,
        courseId: 3,
        issuedBy: certAdmin.id,
        issuanceMode: 'admin',
        actor: certAdmin,
      });
      assert.equal(issued.issuance_mode, 'admin');
      assert.equal(state.notifications.length, 1);
    });

    it('2.4 rejects expired active enrollment before completion, while completed-before-expiry retains eligibility', async () => {
      // User 11: active enrollment whose access_expires_at is in the past
      const expiredElig = await certService.evaluateCourseCompletionEligibility(11, 1);
      assert.equal(expiredElig.enrollment_valid, false);
      assert.equal(expiredElig.is_certificate_eligible, false);
      await assert.rejects(
        () => certService.finalizeCourseCompletion(11, 1),
        (err) => err.statusCode === 403
      );

      // User 12: completed BEFORE access_expires_at elapsed
      const completedElig = await certService.evaluateCourseCompletionEligibility(12, 1);
      assert.equal(completedElig.enrollment_valid, true);
      assert.equal(completedElig.is_certificate_eligible, true);
      const issued = await certService.issueCertificateForEnrollment({
        enrollmentId: 205,
        issuedBy: superAdmin.id,
        actor: superAdmin,
      });
      assert.equal(issued.status, 'active');
    });

    it('2.5 cleans up private PDF file and skips notification when DB transaction rolls back', async () => {
      state.failOnCreateCertificate = true;
      await assert.rejects(() => certService.finalizeCourseCompletion(10, 1));

      assert.equal(state.certificates.length, 0);
      assert.equal(state.notifications.length, 0);

      const certRoot = path.join(tempUploadRoot, 'certificates');
      const leftover = fs.existsSync(certRoot)
        ? fs.readdirSync(certRoot, { recursive: true }).filter((f) => String(f).endsWith('.pdf'))
        : [];
      assert.deepEqual(leftover, [], 'Uncommitted PDF must be deleted on transaction failure');
    });

    it('2.6 concurrent duplicate issuance race cleans up orphan PDF and returns winning certificate', async () => {
      state.simulateRaceConditionOnInsert = true;
      const result = await certService.issueCertificateForEnrollment({
        enrollmentId: 201,
        issuedBy: superAdmin.id,
        actor: superAdmin,
      });
      assert.equal(result.certificate_number, 'VW-2026-RACE-WINN-01');
      assert.equal(state.certificates.length, 1);

      const certRoot = path.join(tempUploadRoot, 'certificates');
      const files = fs.existsSync(certRoot)
        ? fs.readdirSync(certRoot, { recursive: true }).filter((f) => String(f).endsWith('.pdf'))
        : [];
      assert.equal(files.length, 0, 'Losing concurrent transaction must clean up its uncommitted PDF');
    });
  });

  // -------------------------------------------------------------------------
  // 13-16. Reissue, Superseded Token Public Verification, Revocation & Audits
  // -------------------------------------------------------------------------
  describe('3. Controlled Reissue, Superseded Tokens, Revocation & Audits', () => {
    it('3.1 reissue preserves certificate_number & old PDF, rotates token, creates history, and marks old QR token superseded', async () => {
      const issued = await certService.issueCertificateForEnrollment({
        enrollmentId: 201,
        issuedBy: superAdmin.id,
        actor: superAdmin,
      });
      const dbCert = state.certificates[0];
      const oldToken = dbCert.verification_token;
      const oldPath = dbCert.pdf_storage_path;
      const oldSha = dbCert.pdf_sha256;

      // Publish a v2 version so reissue advances template_version_id
      const v2 = await templateService.createDraftVersion(
        seededDefaultTemplate.template.id,
        { base_version_id: seededDefaultTemplate.version.id },
        superAdmin
      );
      await templateService.publishTemplateVersion(seededDefaultTemplate.template.id, v2.id, {}, superAdmin);

      // Update student profile name and refresh snapshot
      state.enrollments['10:1'].user_name = 'Aarav R. Mehta';

      const reissued = await certService.reissueCertificate(
        issued.id,
        {
          reason: 'Student requested legal middle initial update',
          template_version_id: v2.id,
          refresh_snapshots: true,
        },
        certAdmin.id,
        '10.0.0.1',
        certAdmin
      );

      assert.equal(reissued.certificate_number, issued.certificate_number);
      assert.equal(reissued.student_name_snapshot, 'Aarav R. Mehta');
      assert.equal(reissued.issuance_mode, 'reissue');
      assert.equal(reissued.reissue_count, 1);
      assert.equal(reissued.pdf_storage_path, undefined, 'Reissue API response must sanitize storage path');

      const dbCertAfter = state.certificates[0];
      assert.notEqual(dbCertAfter.verification_token, oldToken);
      assert.notEqual(dbCertAfter.pdf_storage_path, oldPath);
      assert.notEqual(dbCertAfter.pdf_sha256, oldSha);

      // Verify BOTH old and new PDFs remain intact on disk
      const oldRead = await readPrivateCertificatePdf(oldPath, oldSha);
      const newRead = await readPrivateCertificatePdf(dbCertAfter.pdf_storage_path, dbCertAfter.pdf_sha256);
      assert.ok(oldRead.buffer.length > 500 && newRead.buffer.length > 500);

      // Public verify on old token returns superseded without leaking PII or reasons
      const oldVerify = await certService.verifyCertificate(oldToken);
      assert.equal(oldVerify.is_valid, false);
      assert.equal(oldVerify.status, 'superseded');
      assert.equal(oldVerify.certificate_number, issued.certificate_number);
      assert.equal('reissue_reason' in oldVerify, false);
      assert.equal('email' in oldVerify, false);
      assert.equal('user_id' in oldVerify, false);
      assert.equal('previous_pdf_storage_path' in oldVerify, false);

      // New token & certificate_number verify active
      const newVerify = await certService.verifyCertificate(dbCertAfter.verification_token);
      assert.equal(newVerify.is_valid, true);
      assert.equal(newVerify.status, 'active');
      assert.equal(newVerify.student_name, 'Aarav R. Mehta');

      // History endpoint sanitized
      const history = await certService.getCertificateReissueHistory(issued.id, certAdmin);
      assert.equal(history.length, 1);
      assert.equal(history[0].previous_template_version_id, seededDefaultTemplate.version.id);
      assert.equal(history[0].new_template_version_id, v2.id);
      assert.equal(history[0].previous_pdf_storage_path, undefined);
      assert.equal(history[0].had_previous_pdf, true);

      // Distinct idempotent notification event_id for reissue
      assert.equal(state.notifications.length, 2);
      assert.equal(state.notifications[1].eventData.event_id, `${issued.id}_reissue_1`);
    });

    it('3.2 revocation blocks reissue & download while preserving reissue history & emitting certificate_revoked', async () => {
      const issued = await certService.issueCertificateForEnrollment({
        enrollmentId: 201,
        issuedBy: superAdmin.id,
        actor: superAdmin,
      });
      await certService.reissueCertificate(
        issued.id,
        { reason: 'Routine layout refresh before revocation' },
        superAdmin.id,
        null,
        superAdmin
      );

      const revoked = await certService.revokeCertificate(
        issued.id,
        'Duplicate fraudulent submission',
        superAdmin.id,
        '127.0.0.1',
        superAdmin
      );
      assert.equal(revoked.status, 'revoked');
      assert.equal(revoked.pdf_storage_path, undefined);
      assert.equal(state.reissueHistory.length, 1, 'History preserved on revocation');
      assert.equal(state.notifications[2].eventType, 'certificate_revoked');

      await assert.rejects(
        () =>
          certService.reissueCertificate(
            issued.id,
            { reason: 'Try reissuing revoked cert' },
            superAdmin.id,
            null,
            superAdmin
          ),
        (err) => err.statusCode === 400
      );

      await assert.rejects(
        () => certService.downloadCertificatePdf(issued.id, 10, 'user'),
        (err) => err.statusCode === 400
      );

      const audits = await certService.getCertificateAuditHistory(issued.id, {}, certAdmin);
      assert.ok(audits.total >= 3);
    });
  });

  // -------------------------------------------------------------------------
  // 17-19. Strict RBAC, Router Ordering, Sanitization & Legacy GDX Compat
  // -------------------------------------------------------------------------
  describe('4. Strict RBAC Route Enforcement & Legacy Compatibility', () => {
    it('4.1 instructor has strictly read-only access on assigned courses and 403 on all writes/templates/mappings', async () => {
      const cert1 = await certService.issueCertificateForEnrollment({
        enrollmentId: 201,
        issuedBy: superAdmin.id,
        actor: superAdmin,
      });
      const cert2 = await certService.issueCertificateForEnrollment({
        enrollmentId: 202,
        issuedBy: superAdmin.id,
        actor: superAdmin,
      });

      // Route-level checks simulating Express route chain (auth req.user populated)
      // Allowed reads for assigned Course 1
      const listRes = await dispatchRoute(adminCertificateRoutes, {
        method: 'GET',
        url: '/',
        user: instructor50,
      });
      assert.equal(listRes.statusCode, 200);
      assert.equal(listRes.body.data.length, 1);
      assert.equal(listRes.body.data[0].id, cert1.id);
      assert.equal(listRes.body.data[0].pdf_storage_path, undefined);

      const assignedDetail = await dispatchRoute(adminCertificateRoutes, {
        method: 'GET',
        url: `/${cert1.id}`,
        user: instructor50,
      });
      assert.equal(assignedDetail.statusCode, 200);

      // Unassigned course 2 read -> 403
      const unassignedDetail = await dispatchRoute(adminCertificateRoutes, {
        method: 'GET',
        url: `/${cert2.id}`,
        user: instructor50,
      });
      assert.equal(unassignedDetail.statusCode, 403);

      // Templates, Mappings, Issue, Reissue, Revoke -> 403 for instructor
      for (const reqSpec of [
        { method: 'GET', url: '/templates' },
        { method: 'POST', url: '/templates', body: { name: 'Bad' } },
        { method: 'GET', url: '/mappings' },
        { method: 'PUT', url: '/mappings/1', body: { template_id: 1 } },
        { method: 'POST', url: '/issue', body: { enrollment_id: 201 } },
        { method: 'POST', url: `/${cert1.id}/reissue`, body: { reason: 'Instructor try' } },
        { method: 'POST', url: `/${cert1.id}/revoke`, body: { reason: 'Instructor revoke' } },
      ]) {
        const res = await dispatchRoute(adminCertificateRoutes, { ...reqSpec, user: instructor50 });
        assert.equal(
          res.statusCode,
          403,
          `Expected 403 for instructor on ${reqSpec.method} ${reqSpec.url}, got ${res.statusCode}`
        );
      }

      // Admin without certificates permission -> 403 on templates & reads
      const deniedTplRes = await dispatchRoute(adminCertificateRoutes, {
        method: 'GET',
        url: '/templates',
        user: deniedAdmin,
      });
      assert.equal(deniedTplRes.statusCode, 403);

      // Admin WITH certificates permission -> 200 on templates & reissue history
      const allowedTplRes = await dispatchRoute(adminCertificateRoutes, {
        method: 'GET',
        url: '/templates',
        user: certAdmin,
      });
      assert.equal(allowedTplRes.statusCode, 200);

      // Student denied admin endpoints
      const studentAdminRes = await dispatchRoute(adminCertificateRoutes, {
        method: 'GET',
        url: '/',
        user: student10,
      });
      // authorizePermission/admin check denies non-admin/non-instructor if outer middleware ran; test router-level via invokeRouter?
      // Note dispatchRoute invokes per-route middleware; service also throws 403 for student!
      assert.equal(studentAdminRes.statusCode, 403);
    });

    it('4.2 legacy GDX certificate record without pdf_storage_path verifies cleanly and downloads via legacy-static-v1', async () => {
      state.certificates.push({
        id: 901,
        certificate_number: 'GDX-2025-9999-8888-77',
        verification_token: 'legacygdxtoken'.padEnd(48, '0'),
        enrollment_id: 999,
        user_id: 10,
        course_id: 1,
        student_name_snapshot: 'Legacy Graduate',
        course_name_snapshot: 'Legacy Bootcamp',
        organization_snapshot: 'Vidyarthiwala',
        instructor_name_snapshot: 'Legacy Dean',
        course_completed_at: '2025-02-01T00:00:00Z',
        issued_at: '2025-02-02T00:00:00Z',
        status: 'active',
        pdf_storage_path: null,
        pdf_sha256: null,
        template_id: null,
        template_version_id: null,
        course_slug: 'legacy-bootcamp',
      });

      const verified = await certService.verifyCertificate('GDX-2025-9999-8888-77');
      assert.equal(verified.is_valid, true);
      assert.equal(verified.certificate_number, 'GDX-2025-9999-8888-77');

      const dl = await certService.downloadCertificatePdf(901, 10, 'user');
      assert.equal(dl.contentType, 'application/pdf');
      assert.ok(dl.buffer.slice(0, 8).toString('latin1').startsWith('%PDF-1.4'));

      // Check student controller route returns sanitized record
      const myRes = await dispatchRoute(studentCertificateRoutes, {
        method: 'GET',
        url: '/me',
        user: student10,
      });
      assert.equal(myRes.statusCode, 200);
      assert.equal(myRes.body.data[0].pdf_storage_path, undefined);

      // Check public verify route works and hides storage internals
      const pubRes = await dispatchRoute(publicCertificateRoutes, {
        method: 'GET',
        url: '/verify/GDX-2025-9999-8888-77',
      });
      assert.equal(pubRes.statusCode, 200);
      assert.equal(pubRes.body.data.is_valid, true);
      assert.equal(pubRes.body.data.pdf_storage_path, undefined);
    });
  });
});
