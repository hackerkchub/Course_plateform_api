import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import env from '../src/config/env.js';
import {
  buildDefaultStarterLayout,
} from '../src/modules/certificates/certificate-template.service.js';
import {
  certificateIdParamSchema,
  courseIdParamSchema,
  verifyIdentifierParamSchema,
  issueCertificateSchema,
  revokeCertificateSchema,
  claimCertificateSchema,
  certificateAdminQuerySchema,
  eligibilityQuerySchema,
  studentCertificateQuerySchema,
} from '../src/modules/certificates/certificate.validation.js';
import {
  generateUniqueCertificateNumber,
  generateVerificationToken,
  evaluateCourseCompletionEligibility,
  finalizeCourseCompletion,
  issueCertificateForEnrollment,
  verifyCertificate,
  getStudentCertificates,
  getStudentCertificateById,
  claimStudentCertificate,
  downloadCertificatePdf,
  getAdminCertificates,
  getAdminCertificateById,
  revokeCertificate,
  syncCourseCompletionOnActivity,
  resolveCertificateIssuancePolicy,
  buildCertificateVerificationUrl,
  getStudentEligibleCourses,
  checkUserCourseEligibility,
  _setActiveRepo,
  _resetRepo,
  _setTemplateResolver,
  _resetTemplateResolver,
  _setNotificationEmitter,
  _resetNotificationEmitter,
} from '../src/modules/certificates/certificate.service.js';
import {
  generateCertificatePdf,
  renderCertificatePdf,
  buildCertificateRenderPayload,
  registerCertificatePdfRenderer,
  getRegisteredPdfRenderers,
  CERTIFICATE_PAGE_SPEC,
} from '../src/modules/certificates/certificate-pdf.service.js';
import {
  BRAND_CONFIG,
  getVerificationBaseUrl,
} from '../src/config/brand.js';
import { createVerifyCertificateRateLimiter } from '../src/middleware/rateLimiter.js';
import * as learningService from '../src/modules/learning/learning.service.js';
import * as contentDeliveryService from '../src/modules/content-delivery/content-delivery.service.js';
import * as assessmentService from '../src/modules/assessments/assessment.service.js';
import * as controller from '../src/modules/certificates/certificate.controller.js';

describe('Phase 8: Course Completion, Certification & Certificate Verification System Test Suite', () => {

  // Mock State Fixtures
  let mockEnrollments = {};
  let mockLessons = {};
  let mockLessonProgress = {};
  let mockAssessments = {};
  let mockAttempts = {};
  let mockCertificates = [];
  let mockAuditLogs = [];
  let mockInstructorAssignments = {};
  let mockTransactionShouldFailOnAudit = false;
  let mockEligibleQueryCalls = 0;
  let nextCertId = 100;

  function resetMockState() {
    mockCertificates = [];
    mockAuditLogs = [];
    mockInstructorAssignments = {
      50: [1], // Instructor user 50 is assigned ONLY to Course 1 (NOT Course 2 or 3)
    };
    mockTransactionShouldFailOnAudit = false;
    mockEligibleQueryCalls = 0;
    nextCertId = 100;

    // Course 1: Standard Course (3 lessons, 1 final assessment, certificate enabled)
    // Course 2: Incomplete Course for User 10
    // Course 3: Assessments-only course (0 lessons, 1 final exam)
    // Course 4: Non-certifiable course (certificate_enabled = false)

    mockEnrollments = {
      // User 10: active in Course 1
      '10:1': {
        enrollment_id: 101,
        user_id: 10,
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-01-01T00:00:00Z',
        completed_at: null,
        user_name: 'Kapil Chilhate',
        user_email: 'kapil@example.com',
        course_name: 'Full Stack Web Development',
        course_slug: 'full-stack-web-development',
        course_status: 'published',
        certificate_enabled: true,
        certificate_type: 'Master Certification',
        instructor_name: 'Dr. Sarah Connor',
      },
      // User 10: active in Course 2 (incomplete)
      '10:2': {
        enrollment_id: 102,
        user_id: 10,
        course_id: 2,
        enrollment_status: 'active',
        enrolled_at: '2026-01-10T00:00:00Z',
        completed_at: null,
        user_name: 'Kapil Chilhate',
        user_email: 'kapil@example.com',
        course_name: 'Advanced Python Architectures',
        course_slug: 'advanced-python',
        course_status: 'published',
        certificate_enabled: true,
        instructor_name: 'Prof. Alex Rivera',
      },
      // User 10: active in Course 3 (assessments only)
      '10:3': {
        enrollment_id: 103,
        user_id: 10,
        course_id: 3,
        enrollment_status: 'active',
        enrolled_at: '2026-01-15T00:00:00Z',
        completed_at: null,
        user_name: 'Kapil Chilhate',
        user_email: 'kapil@example.com',
        course_name: 'Certified Cloud Practitioner Exam Prep',
        course_slug: 'cloud-exam-prep',
        course_status: 'published',
        certificate_enabled: true,
        instructor_name: 'Cloud Team',
      },
      // User 10: active in Course 4 (certificate_enabled = false)
      '10:4': {
        enrollment_id: 104,
        user_id: 10,
        course_id: 4,
        enrollment_status: 'active',
        enrolled_at: '2026-02-01T00:00:00Z',
        completed_at: null,
        user_name: 'Kapil Chilhate',
        user_email: 'kapil@example.com',
        course_name: 'Free Community Workshop',
        course_slug: 'free-workshop',
        course_status: 'published',
        certificate_enabled: false,
        instructor_name: 'Guest Speaker',
      },
      // User 10: cancelled enrollment in Course 5
      '10:5': {
        enrollment_id: 105,
        user_id: 10,
        course_id: 5,
        enrollment_status: 'cancelled',
        enrolled_at: '2026-02-01T00:00:00Z',
        completed_at: null,
        user_name: 'Kapil Chilhate',
        course_name: 'Cancelled Course',
        certificate_enabled: true,
      },
      // User 20: active in Course 1
      '20:1': {
        enrollment_id: 201,
        user_id: 20,
        course_id: 1,
        enrollment_status: 'active',
        enrolled_at: '2026-02-01T00:00:00Z',
        completed_at: null,
        user_name: 'Bob Smith',
        user_email: 'bob@example.com',
        course_name: 'Full Stack Web Development',
        course_slug: 'full-stack-web-development',
        certificate_enabled: true,
      },
    };

    // Course 1 has 3 lessons
    mockLessons[1] = [1, 2, 3];
    // Course 2 has 4 lessons
    mockLessons[2] = [4, 5, 6, 7];
    // Course 3 has 0 lessons
    mockLessons[3] = [];
    // Course 4 has 2 lessons
    mockLessons[4] = [8, 9];

    // User 10 lesson progress:
    // In Course 1: all 3 lessons completed
    mockLessonProgress['10:1'] = new Set([1, 2, 3]);
    // In Course 2: only 1 of 4 completed
    mockLessonProgress['10:2'] = new Set([4]);
    // In Course 4: both 2 completed
    mockLessonProgress['10:4'] = new Set([8, 9]);

    // Assessments:
    // Course 1 has Final Assessment (id: 1) and optional checkpoint Quiz (id: 2)
    mockAssessments[1] = [
      { assessment_id: 1, title: 'Course Final Exam', assessment_type: 'final_assessment', passing_percentage: 60 },
      { assessment_id: 2, title: 'Checkpoint Quiz', assessment_type: 'quiz', passing_percentage: 50 },
    ];
    // Course 2 has 1 final assessment (id: 3)
    mockAssessments[2] = [
      { assessment_id: 3, title: 'Python Capstone Exam', assessment_type: 'final_assessment', passing_percentage: 70 },
    ];
    // Course 3 has 1 final assessment (id: 4)
    mockAssessments[3] = [
      { assessment_id: 4, title: 'Cloud Certification Exam', assessment_type: 'final_assessment', passing_percentage: 75 },
    ];

    // User Assessment Attempts:
    // User 10 in Assessment 1 (Course 1): passed
    mockAttempts['10:1'] = true;
    // User 10 in Assessment 2 (Course 1): passed
    mockAttempts['10:2'] = true;
    // User 10 in Assessment 3 (Course 2): failed
    mockAttempts['10:3'] = false;
    // User 10 in Assessment 4 (Course 3): passed
    mockAttempts['10:4'] = true;
  }

  // Mock Repository Implementation
  const mockRepo = {
    getEnrollmentByUserAndCourse: async (userId, courseId) => {
      return mockEnrollments[`${userId}:${courseId}`] || null;
    },

    getEnrollmentWithCourseAndUser: async (enrollmentId) => {
      return Object.values(mockEnrollments).find(e => e.enrollment_id === Number(enrollmentId)) || null;
    },

    countCourseLessonsAndProgress: async (userId, courseId) => {
      const lessons = mockLessons[courseId] || [];
      const completedSet = mockLessonProgress[`${userId}:${courseId}`] || new Set();
      return {
        totalLessons: lessons.length,
        completedLessons: completedSet.size,
      };
    },

    getCourseAssessmentsAndResults: async (userId, courseId) => {
      const list = mockAssessments[courseId] || [];
      return list.map(a => ({
        ...a,
        has_passed: Boolean(mockAttempts[`${userId}:${a.assessment_id}`]),
      }));
    },

    markEnrollmentCompleted: async (enrollmentId, completedAt = new Date()) => {
      const e = Object.values(mockEnrollments).find(x => x.enrollment_id === Number(enrollmentId));
      if (e) {
        e.enrollment_status = 'completed';
        e.completed_at = completedAt.toISOString();
      }
      return true;
    },

    withTransaction: async (callback) => {
      const enrollmentsSnap = structuredClone(mockEnrollments);
      const certsSnap = structuredClone(mockCertificates);
      const logsSnap = structuredClone(mockAuditLogs);
      const savedNextId = nextCertId;
      try {
        return await callback({ tx: true });
      } catch (err) {
        mockEnrollments = enrollmentsSnap;
        mockCertificates = certsSnap;
        mockAuditLogs = logsSnap;
        nextCertId = savedNextId;
        throw err;
      }
    },

    isInstructorAssignedToCourse: async (actorUserId, courseId) => {
      const courses = mockInstructorAssignments[Number(actorUserId)] || [];
      return courses.includes(Number(courseId));
    },

    getInstructorAssignedCourseIds: async (actorUserId) => {
      return mockInstructorAssignments[Number(actorUserId)] || [];
    },

    findStudentEligibleCoursesData: async (userId) => {
      mockEligibleQueryCalls++;
      return Object.values(mockEnrollments)
        .filter((e) => Number(e.user_id) === Number(userId))
        .map((e) => {
          const lessons = mockLessons[e.course_id] || [];
          const completedSet = mockLessonProgress[`${userId}:${e.course_id}`] || new Set();
          const assessments = mockAssessments[e.course_id] || [];
          const requiredTyped = assessments.filter((a) =>
            ['final_assessment', 'module_test'].includes(a.assessment_type)
          );
          const existingCert = mockCertificates.find(
            (c) => Number(c.enrollment_id) === Number(e.enrollment_id)
          );
          return {
            ...e,
            existing_certificate_id: existingCert ? existingCert.id : null,
            existing_certificate_status: existingCert ? existingCert.status : null,
            total_lessons: lessons.length,
            completed_lessons: completedSet.size,
            required_typed_assessments_count: requiredTyped.length,
            passed_typed_assessments_count: requiredTyped.filter((a) =>
              Boolean(mockAttempts[`${userId}:${a.assessment_id}`])
            ).length,
            total_published_assessments_count: assessments.length,
            passed_published_assessments_count: assessments.filter((a) =>
              Boolean(mockAttempts[`${userId}:${a.assessment_id}`])
            ).length,
          };
        });
    },

    findCertificateById: async (id) => {
      return mockCertificates.find(c => c.id === Number(id)) || null;
    },

    findCertificateByIdentifier: async (identifier) => {
      const target = String(identifier).trim().toUpperCase();
      return (
        mockCertificates.find(
          c => c.certificate_number.toUpperCase() === target || c.verification_token === String(identifier).trim()
        ) || null
      );
    },

    findCertificateByEnrollment: async (enrollmentId) => {
      return mockCertificates.find(c => c.enrollment_id === Number(enrollmentId)) || null;
    },

    createCertificate: async (data) => {
      // Check unique constraint on enrollment_id
      const existing = mockCertificates.find(c => c.enrollment_id === Number(data.enrollment_id));
      if (existing) {
        const err = new Error('Duplicate certificate: Enrollment already has an issued certificate');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }

      const id = nextCertId++;
      const item = {
        id,
        certificate_number: data.certificate_number,
        verification_token: data.verification_token,
        enrollment_id: Number(data.enrollment_id),
        user_id: Number(data.user_id),
        course_id: Number(data.course_id),
        student_name_snapshot: data.student_name_snapshot,
        course_name_snapshot: data.course_name_snapshot,
        organization_snapshot: data.organization_snapshot || 'Vidyarthiwala',
        instructor_name_snapshot: data.instructor_name_snapshot || null,
        course_completed_at: data.course_completed_at,
        issued_at: data.issued_at,
        status: data.status || 'active',
        pdf_storage_path: data.pdf_storage_path || null,
        pdf_sha256: data.pdf_sha256 || null,
        template_id: data.template_id || null,
        template_version_id: data.template_version_id || null,
        render_snapshot_json: data.render_snapshot_json || null,
        issuance_mode: data.issuance_mode || 'auto',
        revoked_at: null,
        revoked_by: null,
        revocation_reason: null,
        metadata: data.metadata || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      mockCertificates.push(item);
      return item;
    },

    updateCertificateStatus: async (id, updateData) => {
      const cert = mockCertificates.find(c => c.id === Number(id));
      if (cert) {
        Object.assign(cert, updateData);
      }
      return cert || null;
    },

    findCertificates: async (filters = {}) => {
      let filtered = [...mockCertificates];
      if (filters.user_id) filtered = filtered.filter(c => c.user_id === Number(filters.user_id));
      if (filters.course_id) filtered = filtered.filter(c => c.course_id === Number(filters.course_id));
      if (Array.isArray(filters.instructor_course_ids)) {
        filtered = filtered.filter(c => filters.instructor_course_ids.includes(Number(c.course_id)));
      }
      if (filters.status) filtered = filtered.filter(c => c.status === filters.status);
      if (filters.search) {
        const s = filters.search.toLowerCase();
        filtered = filtered.filter(
          c =>
            c.certificate_number.toLowerCase().includes(s) ||
            c.student_name_snapshot.toLowerCase().includes(s) ||
            c.course_name_snapshot.toLowerCase().includes(s)
        );
      }
      return {
        items: filtered,
        total: filtered.length,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 20,
      };
    },

    findStudentCertificates: async (userId, filters = {}) => {
      let filtered = mockCertificates.filter(c => c.user_id === Number(userId));
      return {
        items: filtered,
        total: filtered.length,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 20,
      };
    },

    recordCertificateAudit: async (actorId, action, certificateId, details = {}, ipAddress = null, connection = null) => {
      if (mockTransactionShouldFailOnAudit && action === 'issued') {
        const err = new Error('Simulated audit log database write failure');
        if (connection) throw err;
        return false;
      }
      mockAuditLogs.push({
        actorId,
        action,
        certificateId,
        details,
        ipAddress,
        timestamp: new Date().toISOString(),
      });
      return true;
    },
  };

  let prevUploadDir;
  let tempUploadRoot;

  beforeEach(() => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-phase8-'));
    env.UPLOAD_DIR = tempUploadRoot;

    resetMockState();
    _setActiveRepo(mockRepo);
    _setTemplateResolver(async () => ({
      source: 'default_template',
      template_id: 1,
      template_version_id: 1,
      issuance_policy: 'auto',
      version: {
        id: 1,
        template_id: 1,
        version_number: 1,
        publication_status: 'published',
        layout_config_json: buildDefaultStarterLayout('landscape'),
      },
    }));
    _setNotificationEmitter(async () => []);
  });

  afterEach(() => {
    _resetRepo();
    _resetTemplateResolver();
    _resetNotificationEmitter();
    env.UPLOAD_DIR = prevUploadDir;
    if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 1. Zod Validation Schemas
  // -------------------------------------------------------------------------
  describe('1. Zod Validation Schemas (certificate.validation.js)', () => {

    it('1.1 certificateIdParamSchema, courseIdParamSchema & verifyIdentifierParamSchema validate correct inputs', () => {
      assert.equal(certificateIdParamSchema.parse({ certificateId: '42' }).certificateId, 42);
      assert.throws(() => certificateIdParamSchema.parse({ certificateId: '-1' }));
      assert.throws(() => certificateIdParamSchema.parse({ certificateId: 'abc' }));

      assert.equal(courseIdParamSchema.parse({ courseId: '5' }).courseId, 5);

      assert.equal(verifyIdentifierParamSchema.parse({ identifier: 'GDX-2026-ABCD' }).identifier, 'GDX-2026-ABCD');
      assert.throws(() => verifyIdentifierParamSchema.parse({ identifier: 'x' })); // min 3 chars
    });

    it('1.2 issueCertificateSchema: requires either enrollment_id or (user_id and course_id)', () => {
      assert.ok(issueCertificateSchema.parse({ enrollment_id: 101 }));
      assert.ok(issueCertificateSchema.parse({ user_id: 10, course_id: 1 }));

      assert.throws(() => {
        issueCertificateSchema.parse({});
      });
      assert.throws(() => {
        issueCertificateSchema.parse({ user_id: 10 }); // missing course_id
      });
    });

    it('1.3 revokeCertificateSchema: validates reason with minimum 3 characters', () => {
      const valid = revokeCertificateSchema.parse({ reason: 'Academic integrity breach during final exam' });
      assert.equal(valid.reason, 'Academic integrity breach during final exam');

      assert.throws(() => revokeCertificateSchema.parse({ reason: 'no' }));
      assert.throws(() => revokeCertificateSchema.parse({}));
    });

    it('1.4 certificateAdminQuerySchema: provides sensible defaults and validates filters', () => {
      const parsed = certificateAdminQuerySchema.parse({ status: 'active', page: '2', limit: '15' });
      assert.equal(parsed.status, 'active');
      assert.equal(parsed.page, 2);
      assert.equal(parsed.limit, 15);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Course Completion & Certificate Eligibility Engine
  // -------------------------------------------------------------------------
  describe('2. Course Completion & Certificate Eligibility Engine', () => {

    it('2.1 fully completed course (100% lessons + passed required assessments) is eligible', async () => {
      // User 10 in Course 1: 3/3 lessons done, final exam passed
      const eligibility = await evaluateCourseCompletionEligibility(10, 1);

      assert.equal(eligibility.enrollment_valid, true);
      assert.equal(eligibility.lessons_completed, true);
      assert.equal(eligibility.lesson_completion_percentage, 100);
      assert.equal(eligibility.assessments_passed, true);
      assert.equal(eligibility.is_course_completed, true);
      assert.equal(eligibility.is_certificate_eligible, true);
      assert.equal(eligibility.certificate_issued, false);
    });

    it('2.2 course with incomplete lessons is NOT eligible for completion', async () => {
      // User 10 in Course 2: only 1/4 lessons completed
      const eligibility = await evaluateCourseCompletionEligibility(10, 2);

      assert.equal(eligibility.enrollment_valid, true);
      assert.equal(eligibility.lessons_completed, false);
      assert.equal(eligibility.lesson_completion_percentage, 25);
      assert.equal(eligibility.is_course_completed, false);
      assert.equal(eligibility.is_certificate_eligible, false);
    });

    it('2.3 course with failed required assessment is NOT eligible for completion', async () => {
      // Complete all lessons in Course 2 for User 10
      mockLessonProgress['10:2'] = new Set([4, 5, 6, 7]); // 4/4 lessons
      // But final assessment is failed (mockAttempts['10:3'] = false)

      const eligibility = await evaluateCourseCompletionEligibility(10, 2);
      assert.equal(eligibility.lessons_completed, true);
      assert.equal(eligibility.assessments_passed, false);
      assert.equal(eligibility.is_course_completed, false);
      assert.equal(eligibility.is_certificate_eligible, false);
    });

    it('2.4 assessments-only course (0 lessons) is eligible when required assessment is passed', async () => {
      // Course 3 has 0 lessons, and User 10 passed Assessment 4
      const eligibility = await evaluateCourseCompletionEligibility(10, 3);

      assert.equal(eligibility.total_lessons, 0);
      assert.equal(eligibility.lessons_completed, true);
      assert.equal(eligibility.assessments_passed, true);
      assert.equal(eligibility.is_course_completed, true);
      assert.equal(eligibility.is_certificate_eligible, true);
    });

    it('2.5 course with certificate_enabled = false is course-completed but NOT certificate-eligible', async () => {
      // Course 4: 2/2 lessons completed, but certificate_enabled = false
      const eligibility = await evaluateCourseCompletionEligibility(10, 4);

      assert.equal(eligibility.lessons_completed, true);
      assert.equal(eligibility.is_course_completed, true);
      assert.equal(eligibility.certificate_enabled, false);
      assert.equal(eligibility.is_certificate_eligible, false);
    });

    it('2.6 non-enrolled or cancelled enrollment is rejected as invalid', async () => {
      // Course 5 enrollment is cancelled
      const cancelled = await evaluateCourseCompletionEligibility(10, 5);
      assert.equal(cancelled.enrollment_valid, false);
      assert.equal(cancelled.is_certificate_eligible, false);

      // Non-existent enrollment
      const missing = await evaluateCourseCompletionEligibility(10, 999);
      assert.equal(missing.enrollment_valid, false);
      assert.equal(missing.is_certificate_eligible, false);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Course Completion Lifecycle & Finalization
  // -------------------------------------------------------------------------
  describe('3. Course Completion Lifecycle & Idempotency', () => {

    it('3.1 finalizeCourseCompletion marks enrollment completed and auto-issues certificate', async () => {
      const result = await finalizeCourseCompletion(10, 1, '127.0.0.1');

      assert.equal(result.completion.is_course_completed, true);
      assert.ok(result.certificate);
      assert.equal(result.certificate.status, 'active');
      assert.match(result.certificate.certificate_number, /^VW-/);

      // Verify enrollment updated
      const enrollment = mockEnrollments['10:1'];
      assert.equal(enrollment.enrollment_status, 'completed');
      assert.ok(enrollment.completed_at);

      // Verify audit log
      assert.ok(mockAuditLogs.some(l => l.action === 'completion_finalized'));
      assert.ok(mockAuditLogs.some(l => l.action === 'issued'));
    });

    it('3.2 finalizeCourseCompletion is idempotent: repeated requests return same certificate', async () => {
      const first = await finalizeCourseCompletion(10, 1);
      const second = await finalizeCourseCompletion(10, 1);

      assert.equal(first.certificate.id, second.certificate.id);
      assert.equal(first.certificate.certificate_number, second.certificate.certificate_number);
      assert.equal(mockCertificates.length, 1, 'Must not duplicate certificate records');
    });

    it('3.3 rejects finalization when course requirements are incomplete with 400 Bad Request', async () => {
      await assert.rejects(
        async () => {
          await finalizeCourseCompletion(10, 2); // Incomplete lessons & failed exam
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /completion requirements not satisfied/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 4. Certificate Number & Token Cryptography
  // -------------------------------------------------------------------------
  describe('4. Certificate Number & Verification Token Generation', () => {

    it('4.1 generates unique unguessable certificate numbers formatted VW-YYYY-XXXX-XXXX-XX (configurable prefix)', async () => {
      const num1 = await generateUniqueCertificateNumber(1);
      const num2 = await generateUniqueCertificateNumber(1);

      const year = new Date().getFullYear();
      assert.match(num1, new RegExp(`^VW-${year}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{2}$`));
      assert.notEqual(num1, num2);
      assert.ok(!num1.startsWith('GDX-'));
    });

    it('4.2 generates 48-character cryptographic verification tokens', () => {
      const token1 = generateVerificationToken();
      const token2 = generateVerificationToken();

      assert.equal(token1.length, 48);
      assert.equal(token2.length, 48);
      assert.notEqual(token1, token2);
    });

    it('4.3 snapshot preservation: certificate stores immutable student and course names', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      assert.equal(cert.student_name_snapshot, 'Kapil Chilhate');
      assert.equal(cert.course_name_snapshot, 'Full Stack Web Development');
      assert.equal(cert.organization_snapshot, 'Vidyarthiwala');

      // Mutate current enrollment / user profile in database
      mockEnrollments['10:1'].user_name = 'Changed Later';
      mockEnrollments['10:1'].course_name = 'Renamed Course';

      // Certificate snapshot remains pristine
      const retrieved = await mockRepo.findCertificateById(cert.id);
      assert.equal(retrieved.student_name_snapshot, 'Kapil Chilhate');
      assert.equal(retrieved.course_name_snapshot, 'Full Stack Web Development');
    });
  });

  // -------------------------------------------------------------------------
  // 5. Public Certificate Verification (Privacy & Security)
  // -------------------------------------------------------------------------
  describe('5. Public Certificate Verification System & Privacy Guarantees', () => {

    it('5.1 verifies valid active certificate by certificate number without exposing sensitive student data', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const verified = await verifyCertificate(cert.certificate_number);
      assert.equal(verified.is_valid, true);
      assert.equal(verified.status, 'active');
      assert.equal(verified.certificate_number, cert.certificate_number);
      assert.equal(verified.student_name, 'Kapil Chilhate');
      assert.equal(verified.course_name, 'Full Stack Web Development');
      assert.equal(verified.organization, 'Vidyarthiwala');

      // PRIVACY AUDIT: Ensure sensitive fields are NEVER leaked
      assert.equal(verified.student_email, undefined);
      assert.equal(verified.user_id, undefined);
      assert.equal(verified.enrollment_id, undefined);
      assert.equal(verified.password, undefined);
      assert.equal(verified.score, undefined);
    });

    it('5.2 verifies valid active certificate by verification token', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const verified = await verifyCertificate(cert.verification_token);
      assert.equal(verified.is_valid, true);
      assert.equal(verified.status, 'active');
      assert.equal(verified.certificate_number, cert.certificate_number);
    });

    it('5.3 verifies revoked certificate: returns is_valid = false with status revoked without exposing internal revocation reason publicly', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      await revokeCertificate(cert.id, 'Plagiarism verified by academic committee', 99);

      const verified = await verifyCertificate(cert.certificate_number);
      assert.equal(verified.is_valid, false);
      assert.equal(verified.status, 'revoked');
      assert.equal(verified.revocation_reason, undefined);
      assert.ok(verified.revoked_at);
    });

    it('5.4 handles non-existent or invalid certificate lookup gracefully', async () => {
      const notFound = await verifyCertificate('GDX-INVALID-NUMBER');
      assert.equal(notFound.is_valid, false);
      assert.equal(notFound.status, 'not_found');
    });
  });

  // -------------------------------------------------------------------------
  // 6. Student Certificate APIs & Access Control
  // -------------------------------------------------------------------------
  describe('6. Student Certificate APIs & User Isolation', () => {

    it('6.1 student can view their own issued certificates and details', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const studentCerts = await getStudentCertificates(10);
      assert.equal(studentCerts.total, 1);
      assert.equal(studentCerts.items[0].id, cert.id);

      const details = await getStudentCertificateById(cert.id, 10);
      assert.equal(details.id, cert.id);
      assert.ok(details.verification_url);
    });

    it('6.2 user isolation: Student 20 CANNOT view Student 10 certificate (403 Forbidden)', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      await assert.rejects(
        async () => {
          await getStudentCertificateById(cert.id, 20); // User 20 accessing User 10's certificate
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /do not own this certificate/);
          return true;
        }
      );
    });

    it('6.3 student can claim certificate for eligible completed course', async () => {
      const claimed = await claimStudentCertificate(10, 1);
      assert.ok(claimed.id);
      assert.equal(claimed.user_id, 10);
      assert.equal(claimed.course_id, 1);
    });

    it('6.4 ineligible student cannot claim certificate', async () => {
      await assert.rejects(
        async () => {
          await claimStudentCertificate(10, 2); // Incomplete course
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /criteria must be satisfied/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 7. Admin Certificate Management & Revocation
  // -------------------------------------------------------------------------
  describe('7. Admin Certificate Management & Revocation', () => {

    it('7.1 admin can list and filter certificates with search query', async () => {
      await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const list = await getAdminCertificates({ search: 'Kapil' });
      assert.equal(list.total, 1);
      assert.equal(list.items[0].student_name_snapshot, 'Kapil Chilhate');
    });

    it('7.2 admin can manually issue certificate for an eligible enrollment', async () => {
      const cert = await issueCertificateForEnrollment({
        enrollmentId: 101,
        issuedBy: 99, // Admin ID
      });
      assert.ok(cert.id);
      assert.equal(cert.metadata.issued_by_admin, 99);
    });

    it('7.3 admin can revoke certificate with reason, updating status immediately', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const revoked = await revokeCertificate(cert.id, 'Fraudulent completion claim', 99);
      assert.equal(revoked.status, 'revoked');
      assert.equal(revoked.revoked_by, 99);
      assert.equal(revoked.revocation_reason, 'Fraudulent completion claim');
    });

    it('7.4 rejects revoking an already revoked certificate', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      await revokeCertificate(cert.id, 'First revocation', 99);

      await assert.rejects(
        async () => {
          await revokeCertificate(cert.id, 'Second revocation', 99);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /already revoked/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 8. Zero-Dependency PDF Certificate Generation
  // -------------------------------------------------------------------------
  describe('8. Zero-Dependency PDF Certificate Generation', () => {

    it('8.1 generates valid PDF 1.4 binary buffer with standard header and trailer', () => {
      const dummyCert = {
        certificate_number: 'GDX-2026-TEST-CERT',
        student_name_snapshot: 'Jane Doe',
        course_name_snapshot: 'Cloud Architecture Mastery',
        organization_snapshot: 'Vidyarthiwala',
        instructor_name_snapshot: 'Dr. Jane Smith',
        course_completed_at: '2026-11-20T00:00:00Z',
        issued_at: '2026-11-21T00:00:00Z',
      };

      const pdfBuffer = generateCertificatePdf(dummyCert);
      assert.ok(Buffer.isBuffer(pdfBuffer));
      assert.ok(pdfBuffer.length > 500);

      const pdfHeader = pdfBuffer.slice(0, 8).toString('latin1');
      assert.match(pdfHeader, /^%PDF-1\.4/);

      const pdfString = pdfBuffer.toString('latin1');
      assert.ok(pdfString.includes('CERTIFICATE OF COMPLETION'));
      assert.ok(pdfString.includes('Jane Doe'));
      assert.ok(pdfString.includes('Cloud Architecture Mastery'));
      assert.ok(pdfString.includes('GDX-2026-TEST-CERT'));
      assert.ok(pdfString.includes('%%EOF'));
    });

    it('8.2 downloadCertificatePdf: student downloads own certificate PDF', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const download = await downloadCertificatePdf(cert.id, 10, 'student');
      assert.equal(download.contentType, 'application/pdf');
      assert.equal(download.filename, `certificate-${cert.certificate_number}.pdf`);
      assert.ok(Buffer.isBuffer(download.buffer));
    });

    it('8.3 downloadCertificatePdf: blocks downloading revoked certificate', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      await revokeCertificate(cert.id, 'Revoked for testing', 99);

      await assert.rejects(
        async () => {
          await downloadCertificatePdf(cert.id, 10, 'student');
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Cannot download a revoked certificate/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 9. Controller Handlers & Error Handling Integration
  // -------------------------------------------------------------------------
  describe('9. Controller Handlers & Error Handling Integration', () => {

    function createMockRes() {
      const res = {};
      res.statusCode = 200;
      res.jsonData = null;
      res.headers = {};
      res.sentBuffer = null;
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (data) => {
        res.jsonData = data;
        return res;
      };
      res.setHeader = (name, val) => {
        res.headers[name] = val;
      };
      res.send = (data) => {
        res.sentBuffer = data;
        return res;
      };
      return res;
    }

    it('9.1 verifyCertificate controller: returns 200 for valid certificate', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      const req = {
        params: { identifier: cert.certificate_number },
      };
      const res = createMockRes();

      await controller.verifyCertificate(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.success, true);
      assert.equal(res.jsonData.data.is_valid, true);
    });

    it('9.2 verifyCertificate controller: returns 404 for unknown certificate', async () => {
      const req = {
        params: { identifier: 'NON-EXISTENT' },
      };
      const res = createMockRes();

      await controller.verifyCertificate(req, res, () => {});
      assert.equal(res.statusCode, 404);
      assert.equal(res.jsonData.success, false);
    });

    it('9.3 getMyCertificates controller: returns 200 with paginated list', async () => {
      await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      const req = {
        user: { id: 10, role: 'student' },
        query: { page: '1', limit: '10' },
      };
      const res = createMockRes();

      await controller.getMyCertificates(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.ok(Array.isArray(res.jsonData.data));
    });

    it('9.4 claimCertificate controller: returns 201 on successful claim', async () => {
      const req = {
        user: { id: 10, role: 'student' },
        params: { courseId: '1' },
      };
      const res = createMockRes();

      await controller.claimCertificate(req, res, () => {});
      assert.equal(res.statusCode, 201);
      assert.equal(res.jsonData.success, true);
      assert.ok(res.jsonData.data.certificate_number);
    });

    it('9.5 downloadCertificatePdf controller: sends binary PDF with proper headers', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      const req = {
        user: { id: 10, role: 'student' },
        params: { certificateId: String(cert.id) },
      };
      const res = createMockRes();

      await controller.downloadCertificatePdf(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['Content-Type'], 'application/pdf');
      assert.ok(res.headers['Content-Disposition'].includes(`certificate-${cert.certificate_number}.pdf`));
      assert.ok(Buffer.isBuffer(res.sentBuffer));
    });

    it('9.6 revokeCertificateAdmin controller: revokes certificate and returns 200', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      const req = {
        user: { id: 99, role: 'admin' },
        params: { certificateId: String(cert.id) },
        body: { reason: 'Controller admin revocation test' },
      };
      const res = createMockRes();

      await controller.revokeCertificateAdmin(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.data.status, 'revoked');
    });

    it('9.7 getCourseEligibilityAdmin controller: returns 200 with course eligibility report', async () => {
      const req = {
        user: { id: 99, role: 'admin' },
        query: { user_id: '10', course_id: '1' },
      };
      const res = createMockRes();

      await controller.getCourseEligibilityAdmin(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.data.is_certificate_eligible, true);
    });
  });

  // -------------------------------------------------------------------------
  // 10. Phase A Prerequisite Hardening & Security Controls
  // -------------------------------------------------------------------------
  describe('10. Phase A Prerequisite Hardening & Security Controls', () => {

    it('10.1 Instructor cross-course access denied (403) while assigned course instructor allowed', async () => {
      // Complete Course 2 for User 10 and issue via admin
      mockLessonProgress['10:2'] = new Set([4, 5, 6, 7]);
      mockAttempts['10:3'] = true;

      const certCourse1 = await issueCertificateForEnrollment({ enrollmentId: 101, issuedBy: 99 });
      const certCourse2 = await issueCertificateForEnrollment({ enrollmentId: 102, issuedBy: 99 });

      const instructor50 = { id: 50, role: 'instructor' };

      // Read-only allowed for assigned Course 1
      const c1Details = await getAdminCertificateById(certCourse1.id, instructor50);
      assert.equal(c1Details.id, certCourse1.id);
      const c1Download = await downloadCertificatePdf(certCourse1.id, 50, 'instructor');
      assert.ok(Buffer.isBuffer(c1Download.buffer));
      const scopedList = await getAdminCertificates({}, instructor50);
      assert.equal(scopedList.items.length, 1);
      assert.equal(scopedList.items[0].course_id, 1);

      // Section 10: Instructors are strictly read-only — cannot issue or revoke even on assigned Course 1
      await assert.rejects(
        () => issueCertificateForEnrollment({ enrollmentId: 101, issuedBy: 50, actor: instructor50 }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => revokeCertificate(certCourse1.id, 'Instructor revoke attempt on assigned course', 50, null, instructor50),
        (err) => err.statusCode === 403
      );

      // Denied (403) for unassigned Course 2 across view, download, list filter, eligibility, issue, and revoke
      await assert.rejects(
        () => getAdminCertificateById(certCourse2.id, instructor50),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => downloadCertificatePdf(certCourse2.id, 50, 'instructor'),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => getAdminCertificates({ course_id: 2 }, instructor50),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => checkUserCourseEligibility(10, 2, instructor50),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => issueCertificateForEnrollment({ enrollmentId: 103, issuedBy: 50, actor: instructor50 }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => revokeCertificate(certCourse2.id, 'Cross-course attempt', 50, null, instructor50),
        (err) => err.statusCode === 403
      );
    });

    it('10.2 Student access to another student certificate download is denied (403)', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      await assert.rejects(
        () => downloadCertificatePdf(cert.id, 20, 'user'),
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /permission/i);
          return true;
        }
      );
    });

    it('10.3 Admin permission enforcement: respects certificates module key & super_admin bypass', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      const scopedAdminNoCert = { id: 88, role: 'admin', permissions: ['dashboard', 'courses'] };
      const scopedAdminWithCert = { id: 89, role: 'admin', permissions: ['dashboard', 'certificates'] };
      const legacyAdmin = { id: 90, role: 'admin', permissions: null };
      const superAdmin = { id: 99, role: 'super_admin', permissions: null };

      await assert.rejects(
        () => getAdminCertificates({}, scopedAdminNoCert),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => downloadCertificatePdf(cert.id, 88, 'admin', { permissions: scopedAdminNoCert.permissions }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => revokeCertificate(cert.id, 'Unauthorized scoped admin', 88, null, scopedAdminNoCert),
        (err) => err.statusCode === 403
      );

      assert.equal((await getAdminCertificates({}, scopedAdminWithCert)).total, 1);
      assert.equal((await getAdminCertificateById(cert.id, legacyAdmin)).id, cert.id);
      assert.equal((await getAdminCertificateById(cert.id, superAdmin)).id, cert.id);
    });

    it('10.4 Public verification input validation & dedicated rate limiter (429)', async () => {
      assert.throws(() => verifyIdentifierParamSchema.parse({ identifier: '<script>alert(1)</script>' }));
      assert.throws(() => verifyIdentifierParamSchema.parse({ identifier: 'GDX 2026 BAD' }));
      assert.equal(
        verifyIdentifierParamSchema.parse({ identifier: 'a'.repeat(48) }).identifier,
        'a'.repeat(48)
      );

      const limiter = createVerifyCertificateRateLimiter({ windowMs: 60000, max: 2 });
      const invokeLimiter = () =>
        new Promise((resolve) => {
          const res = {
            statusCode: 200,
            headers: {},
            body: null,
            setHeader(k, v) { this.headers[k] = v; },
            getHeader(k) { return this.headers[k]; },
            status(code) { this.statusCode = code; return this; },
            json(payload) { this.body = payload; resolve({ limited: true, statusCode: this.statusCode, body: payload }); return this; },
          };
          limiter({ ip: '203.0.113.10', method: 'GET', path: '/verify/test', headers: {}, app: { get: () => false } }, res, () => {
            resolve({ limited: false });
          });
        });

      assert.equal((await invokeLimiter()).limited, false);
      assert.equal((await invokeLimiter()).limited, false);
      const third = await invokeLimiter();
      assert.equal(third.limited, true);
      assert.equal(third.statusCode, 429);
      assert.equal(third.body.success, false);
    });

    it('10.5 Admin sees revocation reason while public verification stays sanitized', async () => {
      const cert = await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });
      await revokeCertificate(cert.id, 'Confidential internal audit finding', 99);

      const adminView = await getAdminCertificateById(cert.id, { id: 99, role: 'super_admin' });
      assert.equal(adminView.revocation_reason, 'Confidential internal audit finding');

      const publicView = await verifyCertificate(cert.verification_token);
      assert.equal(publicView.is_valid, false);
      assert.equal(publicView.status, 'revoked');
      assert.equal(publicView.revocation_reason, undefined);
      assert.equal('revocation_reason' in publicView, false);
    });

    it('10.6 getStudentEligibleCourses filters accurately, ignores completed status alone, and runs single query', async () => {
      // Mark Course 2 enrollment_status='completed' artificially even though lessons/assessment are incomplete!
      mockEnrollments['10:2'].enrollment_status = 'completed';
      // Issue certificate for Course 1 already so only Course 3 (assessment-only passed & cert enabled) remains claimable; Course 4 has certificate_enabled=false
      await issueCertificateForEnrollment({ enrollmentId: 101, userId: 10, courseId: 1 });

      const result = await getStudentEligibleCourses(10);
      assert.equal(mockEligibleQueryCalls, 1, 'Must execute exactly one repository query');
      assert.equal(result.eligible_count, 1);
      assert.equal(result.eligible_courses[0].course_id, 3);
      assert.equal(result.eligible_courses.some((c) => c.course_id === 1), false);
      assert.equal(result.eligible_courses.some((c) => c.course_id === 2), false);
      assert.equal(result.eligible_courses.some((c) => c.course_id === 4), false);

      // Revoked certificates also stay excluded from claimable eligibility
      await revokeCertificate(mockCertificates[0].id, 'Revoked cert test', 99);
      const afterRevoke = await getStudentEligibleCourses(10);
      assert.equal(afterRevoke.eligible_courses.some((c) => c.course_id === 1), false);
    });

    it('10.7 Assessment-based completion sync + automatic vs manual issuance policies', async () => {
      // Course 2 initially incomplete (1/4 lessons, exam failed)
      const incompleteSync = await syncCourseCompletionOnActivity({ userId: 10, courseId: 2 });
      assert.equal(incompleteSync.is_course_completed, false);
      assert.equal(mockEnrollments['10:2'].enrollment_status, 'active');
      assert.equal(mockCertificates.length, 0);

      // Complete all lessons in Course 2, exam STILL failed -> must NOT complete enrollment!
      mockLessonProgress['10:2'] = new Set([4, 5, 6, 7]);
      const lessonsOnlySync = await syncCourseCompletionOnActivity({ userId: 10, courseId: 2 });
      assert.equal(lessonsOnlySync.is_course_completed, false);
      assert.equal(mockEnrollments['10:2'].enrollment_status, 'active');
      assert.equal(mockCertificates.length, 0);

      // Pass required final assessment with MANUAL issuance policy -> completes enrollment without auto-issuing
      mockAttempts['10:3'] = true;
      const manualSync = await syncCourseCompletionOnActivity({
        userId: 10,
        courseId: 2,
        issuancePolicy: 'manual',
      });
      assert.equal(manualSync.is_course_completed, true);
      assert.equal(manualSync.issuance_policy, 'manual');
      assert.equal(manualSync.certificate, null);
      assert.equal(mockEnrollments['10:2'].enrollment_status, 'completed');
      assert.equal(mockCertificates.length, 0);

      // Calling with AUTO policy issues once cleanly
      const autoSync = await syncCourseCompletionOnActivity({
        userId: 10,
        courseId: 2,
        issuancePolicy: 'auto',
      });
      assert.equal(autoSync.is_course_completed, true);
      assert.ok(autoSync.certificate);
      assert.equal(mockCertificates.length, 1);

      // Resolve policy helper checks
      assert.equal(resolveCertificateIssuancePolicy({ certificate_issuance_policy: 'manual' }), 'manual');
      assert.equal(resolveCertificateIssuancePolicy({}, 'manual'), 'manual');
      assert.equal(resolveCertificateIssuancePolicy({}), 'auto');
    });

    it('10.8 Transaction rollback prevents partial enrollment completion or certificate creation on failure', async () => {
      mockTransactionShouldFailOnAudit = true;

      await assert.rejects(
        () => finalizeCourseCompletion(10, 1, '127.0.0.1'),
        (err) => {
          assert.match(err.message, /Simulated audit log database write failure/);
          return true;
        }
      );

      // Verify full rollback of both certificate insert AND enrollment completion update
      assert.equal(mockCertificates.length, 0);
      assert.equal(mockEnrollments['10:1'].enrollment_status, 'active');
      assert.equal(mockEnrollments['10:1'].completed_at, null);
    });

    it('10.9 Legacy GDX-* certificate lookup compatibility & token-based verification_url', async () => {
      mockCertificates.push({
        id: 500,
        certificate_number: 'GDX-2025-1111-2222-33',
        verification_token: 'legacytoken0123456789abcdef0123456789abcdef01234',
        enrollment_id: 999,
        user_id: 10,
        course_id: 1,
        student_name_snapshot: 'Legacy Graduate',
        course_name_snapshot: 'Legacy Bootcamp',
        organization_snapshot: 'Vidyarthiwala',
        instructor_name_snapshot: 'Founder Mentor',
        course_completed_at: '2025-05-01T00:00:00Z',
        issued_at: '2025-05-01T00:00:00Z',
        status: 'active',
        revoked_at: null,
        revoked_by: null,
        revocation_reason: null,
        course_slug: 'legacy-bootcamp',
      });

      const byLegacyNum = await verifyCertificate('GDX-2025-1111-2222-33');
      assert.equal(byLegacyNum.is_valid, true);
      assert.equal(byLegacyNum.certificate_number, 'GDX-2025-1111-2222-33');

      const byLegacyToken = await verifyCertificate('legacytoken0123456789abcdef0123456789abcdef01234');
      assert.equal(byLegacyToken.is_valid, true);

      const details = await getStudentCertificateById(500, 10);
      assert.equal(
        details.verification_url,
        `${getVerificationBaseUrl()}/legacytoken0123456789abcdef0123456789abcdef01234`
      );
      assert.equal(
        buildCertificateVerificationUrl({ certificate_number: 'VW-2026-1', verification_token: 'tok99' }),
        `${getVerificationBaseUrl()}/tok99`
      );

      // Configurable prefix check
      const originalPrefix = BRAND_CONFIG.certificatePrefix;
      try {
        BRAND_CONFIG.certificatePrefix = 'VWA';
        const customNum = await generateUniqueCertificateNumber(1);
        assert.match(customNum, /^VWA-\d{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{2}$/);
      } finally {
        BRAND_CONFIG.certificatePrefix = originalPrefix;
      }
    });

    it('10.10 PDF architecture preparation: page spec, normalized payload, and pluggable renderer registry', async () => {
      assert.equal(CERTIFICATE_PAGE_SPEC.A4_LANDSCAPE.widthPt, 842);
      assert.equal(CERTIFICATE_PAGE_SPEC.A4_LANDSCAPE.heightPt, 595);
      assert.ok(getRegisteredPdfRenderers().includes('legacy-static-v1'));

      const payload = buildCertificateRenderPayload({
        certificate_number: 'VW-2026-ABCD-1234-EF',
        verification_token: 'abcdef0123456789abcdef0123456789abcdef0123456789',
        student_name_snapshot: 'Ananya Sharma',
        course_name_snapshot: 'Full Stack Engineering',
      });
      assert.ok(payload.verification_url.endsWith('/abcdef0123456789abcdef0123456789abcdef0123456789'));
      assert.equal(payload.qr_payload, payload.verification_url);

      // Verify pluggable custom renderer hook (future PDFKit + QRCode adapter contract)
      registerCertificatePdfRenderer('mock-pdfkit-qr-test', (renderPayload) =>
        Buffer.from(`%PDF-1.7\n%MOCK-QR:${renderPayload.qr_payload}\n%%EOF`, 'utf8')
      );
      const rendered = await renderCertificatePdf(
        {
          certificate_number: 'VW-2026-ABCD-1234-EF',
          verification_token: 'abcdef0123456789abcdef0123456789abcdef0123456789',
        },
        { engine: 'mock-pdfkit-qr-test' }
      );
      assert.ok(Buffer.isBuffer(rendered));
      assert.match(rendered.toString('utf8'), /MOCK-QR:.*abcdef0123456789/);
    });

    it('10.11 Cross-module completion hooks: learning, content-delivery, and assessment evaluation trigger authoritative completion & prevent false completion', async () => {
      // Scenario: Student completes all lessons via learning/content-delivery while Final Assessment is still unpassed,
      // then passes Final Assessment via assessmentService -> triggers authoritative completion & certificate issuance.
      learningService._setActiveRepo({
        getStudentEnrollment: async () => ({
          id: 102,
          user_id: 10,
          course_id: 2,
          enrollment_status: 'active',
        }),
        getLessonWithCourseInfo: async () => ({
          lesson_id: 7,
          lesson_title: 'Lesson 7',
          duration_seconds: 120,
          lesson_is_published: 1,
          module_is_published: 1,
          course_id: 2,
          course_name: 'Advanced Python Architectures',
        }),
        getLessonProgress: async () => null,
        upsertLessonProgress: async () => {
          mockLessonProgress['10:2'] = new Set([4, 5, 6, 7]);
          return { completed: 1, last_position_seconds: 120, updated_at: new Date().toISOString() };
        },
        checkAndUpdateCourseCompletion: async () => ({
          is_completed: false,
          total_lessons: 4,
          completed_lessons: 4,
        }),
        recordLearningActivity: async () => true,
      });

      contentDeliveryService._setActiveRepo({
        getLessonWithCourseInfo: async () => ({
          lesson_id: 7,
          lesson_title: 'Lesson 7',
          duration_seconds: 120,
          is_published: 1,
          module_is_published: 1,
          course_id: 2,
          course_name: 'Advanced Python Architectures',
          course_status: 'published',
        }),
        getStudentEnrollment: async () => ({
          id: 102,
          enrollment_status: 'active',
        }),
        isStudentEnrolledInCourse: async () => ({
          enrolled: true,
          enrollment_status: 'active',
        }),
        markLessonProgressCompleted: async () => true,
        checkAndUpdateCourseCompletion: async () => ({
          is_completed: false,
          total_lessons: 4,
          completed_lessons: 4,
        }),
        recordLearningActivity: async () => true,
      });

      let mockAttemptState = {
        id: 901,
        assessment_id: 3,
        user_id: 10,
        status: 'in_progress',
        total_marks: 100,
        is_passed: false,
      };

      assessmentService._setActiveRepo({
        findAttemptById: async () => ({ ...mockAttemptState }),
        findAssessmentById: async () => ({
          id: 3,
          course_id: 2,
          title: 'Python Capstone Exam',
          assessment_type: 'final_assessment',
          passing_percentage: 70,
          show_results_immediately: true,
          show_correct_answers: false,
          show_explanations: false,
        }),
        getAssessmentQuestions: async () => [
          {
            question_id: 1,
            question_type: 'single_choice',
            correct_answer: 'opt_a',
            marks: 100,
          },
        ],
        getAttemptAnswers: async () => [
          { question_id: 1, student_answer: 'opt_a', is_evaluated: true, marks_awarded: 100 },
        ],
        recordAnswerEvaluation: async () => true,
        updateAttemptStatus: async (_id, updates) => {
          Object.assign(mockAttemptState, updates);
          if (updates.status === 'evaluated' && updates.is_passed) {
            mockAttempts['10:3'] = true;
          }
          return true;
        },
        getAttemptDetails: async () => null,
      });

      try {
        // 1. Completing final lesson via learningService does NOT complete enrollment because assessment 3 isn't passed yet
        const learnRes = await learningService.completeLesson(10, 2, 7, {}, '127.0.0.1');
        assert.equal(learnRes.course_completed, false);
        assert.equal(mockEnrollments['10:2'].enrollment_status, 'active');
        assert.equal(mockCertificates.length, 0);

        // 2. Completing lesson via contentDeliveryService also respects required assessment gate
        const contentRes = await contentDeliveryService.completeLesson(10, 'user', 7, '127.0.0.1');
        assert.equal(contentRes.course_completion.is_completed, false);
        assert.equal(mockEnrollments['10:2'].enrollment_status, 'active');
        assert.equal(mockCertificates.length, 0);

        // 3. Evaluating final assessment as passed automatically completes enrollment & issues certificate cleanly!
        await assessmentService.autoEvaluateAndCloseAttempt(901, 'submitted');
        assert.equal(mockEnrollments['10:2'].enrollment_status, 'completed');
        assert.equal(mockCertificates.length, 1);
        assert.equal(mockCertificates[0].course_id, 2);
        assert.match(mockCertificates[0].certificate_number, /^VW-/);
      } finally {
        learningService._resetRepo();
        contentDeliveryService._resetRepo();
        assessmentService._resetRepo();
      }
    });
  });

});
