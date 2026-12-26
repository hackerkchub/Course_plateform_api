import crypto from 'node:crypto';
import * as defaultRepo from './certificate.repository.js';
import {
  generateCertificatePdf,
  renderCertificatePdf,
  buildCertificateRenderPayload,
} from './certificate-pdf.service.js';
import { PDFKIT_QR_ENGINE } from './certificate-pdfkit.renderer.js';
import {
  storePrivateCertificatePdf,
  readPrivateCertificatePdf,
  removeUncommittedPrivatePdf,
} from './certificate-storage.service.js';
import {
  resolveEffectiveTemplateForCourse as defaultResolveEffectiveTemplateForCourse,
  resolveExplicitPublishedTemplateVersion as defaultResolveExplicitPublishedTemplateVersion,
} from './certificate-template.service.js';
import { emitNotificationEvent as defaultEmitNotificationEvent } from '../notifications/notification.events.js';
import {
  BRAND_CONFIG,
  getCertificatePrefix,
  getCertificateVerificationUrl,
} from '../../config/brand.js';

let repo = defaultRepo;
let resolveEffectiveTemplateFn = defaultResolveEffectiveTemplateForCourse;
let resolveExplicitTemplateVersionFn = defaultResolveExplicitPublishedTemplateVersion;
let emitNotificationEventFn = defaultEmitNotificationEvent;

/**
 * Injection hooks for unit and mock integration testing.
 */
export function _setActiveRepo(customRepo) {
  repo = customRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

export function _isUsingCustomRepo() {
  return repo !== defaultRepo;
}

export function _setTemplateResolver(customResolver, customExplicitResolver = null) {
  resolveEffectiveTemplateFn = customResolver || defaultResolveEffectiveTemplateForCourse;
  resolveExplicitTemplateVersionFn =
    customExplicitResolver || defaultResolveExplicitPublishedTemplateVersion;
}

export function _resetTemplateResolver() {
  resolveEffectiveTemplateFn = defaultResolveEffectiveTemplateForCourse;
  resolveExplicitTemplateVersionFn = defaultResolveExplicitPublishedTemplateVersion;
}

export function _setNotificationEmitter(customEmitter) {
  emitNotificationEventFn = customEmitter || defaultEmitNotificationEvent;
}

export function _resetNotificationEmitter() {
  emitNotificationEventFn = defaultEmitNotificationEvent;
}

const VALID_ISSUANCE_POLICIES = new Set(['auto', 'manual']);

/**
 * Formats optional course duration / assessment score metric into a clean display value
 * or returns null when neither metric is available.
 */
export function formatDurationOrGrade({ durationHours = null, scorePercentage = null, explicitValue = null } = {}) {
  if (explicitValue && String(explicitValue).trim()) {
    return String(explicitValue).trim();
  }
  const parts = [];
  const hours = Number(durationHours);
  if (Number.isFinite(hours) && hours > 0) {
    const cleanHours = Number.isInteger(hours) ? String(hours) : String(Number(hours.toFixed(1)));
    parts.push(`${cleanHours} ${hours === 1 ? 'Hour' : 'Hours'}`);
  }
  const pct = Number(scorePercentage);
  if (Number.isFinite(pct) && pct > 0) {
    parts.push(`Grade: ${Math.round(pct)}%`);
  }
  return parts.length > 0 ? parts.join(' | ') : null;
}

/**
 * Strips internal storage paths (and optionally internal admin fields for student views)
 * from certificate records before returning via API/service.
 * @param {object|null} cert
 * @param {object} [options]
 * @returns {object|null}
 */
export function sanitizeCertificateRecord(cert, options = {}) {
  if (!cert || typeof cert !== 'object') return cert;
  const { includeAdminFields = true } = options;
  const { pdf_storage_path: storagePath, ...rest } = cert;

  if (!includeAdminFields) {
    const {
      manual_reason: _manualReason,
      issued_by: _issuedBy,
      issued_by_name: _issuedByName,
      issued_by_email: _issuedByEmail,
      metadata: rawMetadata,
      ...studentSafeRest
    } = rest;

    let sanitizedMetadata = rawMetadata;
    if (rawMetadata) {
      try {
        const parsedMeta = typeof rawMetadata === 'string' ? JSON.parse(rawMetadata) : { ...rawMetadata };
        if (parsedMeta && typeof parsedMeta === 'object') {
          delete parsedMeta.manual_reason;
          delete parsedMeta.issued_by_admin;
          sanitizedMetadata = parsedMeta;
        }
      } catch {
        sanitizedMetadata = null;
      }
    }

    return {
      ...studentSafeRest,
      ...(sanitizedMetadata !== undefined ? { metadata: sanitizedMetadata } : {}),
      has_pdf: Boolean(storagePath || cert.has_pdf),
    };
  }

  return {
    ...rest,
    has_pdf: Boolean(storagePath || cert.has_pdf),
  };
}

/**
 * Strips internal previous_pdf_storage_path from reissue history records.
 * @param {object|null} entry
 * @returns {object|null}
 */
export function sanitizeReissueHistoryRecord(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const { previous_pdf_storage_path: prevStoragePath, ...rest } = entry;
  return {
    ...rest,
    had_previous_pdf: Boolean(prevStoragePath || entry.previous_pdf_sha256),
  };
}

async function dispatchCertificateNotificationSafely(eventType, eventData) {
  try {
    await emitNotificationEventFn(eventType, eventData);
  } catch (err) {
    // Post-commit notification failures must never roll back committed certificates.
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[Certificate Notification Warning] ${eventType}:`, err?.message || err);
    }
  }
}

/**
 * Resolves the certificate issuance policy for an enrollment/course.
 * Supports explicit override -> course setting -> environment configuration -> 'auto'.
 * @param {object|null} enrollment
 * @param {string|null} overridePolicy
 * @returns {'auto'|'manual'}
 */
export function resolveCertificateIssuancePolicy(enrollment = null, overridePolicy = null) {
  const candidates = [
    overridePolicy,
    enrollment?.certificate_issuance_policy,
    process.env.CERTIFICATE_ISSUANCE_POLICY,
    'auto',
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const normalized = candidate.trim().toLowerCase();
      if (VALID_ISSUANCE_POLICIES.has(normalized)) {
        return normalized;
      }
    }
  }

  return 'auto';
}

/**
 * Executes a callback inside a repository transaction when supported.
 * @param {(connection: object|null) => Promise<T>} callback
 * @returns {Promise<T>}
 * @template T
 */
async function runInTransaction(callback) {
  if (typeof repo.withTransaction === 'function') {
    return repo.withTransaction(callback);
  }
  return callback(null);
}

/**
 * Builds public verification URL using opaque verification token when present.
 * Falls back to certificate_number only if token is absent.
 * @param {object} cert
 * @returns {string}
 */
export function buildCertificateVerificationUrl(cert = {}) {
  return getCertificateVerificationUrl(cert.verification_token || cert.certificate_number);
}

/**
 * Enforces role, module permission ('certificates'), and instructor course-assignment ownership.
 * @param {object|null} actor - { id, role, permissions }
 * @param {number|null} courseId
 */
export async function assertActorCanAccessCourseCertificates(actor, courseId = null) {
  if (!actor || !actor.role) {
    const err = new Error('Authentication required');
    err.statusCode = 401;
    throw err;
  }

  if (actor.role === 'super_admin') {
    return true;
  }

  if (actor.role === 'admin') {
    if (Array.isArray(actor.permissions) && !actor.permissions.includes('certificates')) {
      const err = new Error('Forbidden: You do not have permission to access certificates');
      err.statusCode = 403;
      throw err;
    }
    return true;
  }

  if (actor.role === 'instructor') {
    if (!courseId) {
      return true;
    }
    const isAssigned =
      typeof repo.isInstructorAssignedToCourse === 'function'
        ? await repo.isInstructorAssignedToCourse(actor.id, courseId)
        : false;
    if (!isAssigned) {
      const err = new Error('Forbidden: Instructors can only access certificates for assigned courses');
      err.statusCode = 403;
      throw err;
    }
    return true;
  }

  const err = new Error('Forbidden: Insufficient permissions to access certificate resources');
  err.statusCode = 403;
  throw err;
}

/**
 * Strictly permits Super Admin or Admins with 'certificates' permission for
 * state-changing actions (manual issue, reissue, revoke, template/mapping writes).
 * Instructors remain strictly read-only.
 */
export function assertAdminOnlyCertificateAction(actor) {
  if (!actor || !actor.role) {
    const err = new Error('Authentication required');
    err.statusCode = 401;
    throw err;
  }

  if (actor.role === 'super_admin') {
    return true;
  }

  if (actor.role === 'instructor') {
    const err = new Error(
      'Forbidden: Instructors have read-only access and cannot issue, reissue, revoke, or modify certificates'
    );
    err.statusCode = 403;
    throw err;
  }

  if (actor.role === 'admin') {
    if (Array.isArray(actor.permissions) && !actor.permissions.includes('certificates')) {
      const err = new Error('Forbidden: You do not have permission to manage certificates');
      err.statusCode = 403;
      throw err;
    }
    return true;
  }

  const err = new Error('Forbidden: Insufficient permissions for administrative certificate actions');
  err.statusCode = 403;
  throw err;
}

// ---------------------------------------------------------------------------
// Cryptographic Certificate Number & Token Generation
// ---------------------------------------------------------------------------

export async function generateUniqueCertificateNumber(
  courseId = 1,
  prefix = getCertificatePrefix()
) {
  const safePrefix =
    String(prefix || getCertificatePrefix())
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8) || 'VW';
  const year = new Date().getFullYear();

  for (let attempt = 0; attempt < 5; attempt++) {
    const randomHex = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 chars
    const candidate = `${safePrefix}-${year}-${randomHex.slice(0, 4)}-${randomHex.slice(4, 8)}-${randomHex.slice(8)}`;
    const existing = await repo.findCertificateByIdentifier(candidate);
    if (!existing) {
      return candidate;
    }
  }
  const fallbackHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${safePrefix}-${year}-${Date.now().toString(36).toUpperCase()}-${fallbackHex}`;
}

export function generateVerificationToken() {
  return crypto.randomBytes(24).toString('hex');
}

// ---------------------------------------------------------------------------
// Course Completion & Certificate Eligibility Engine
// ---------------------------------------------------------------------------

export async function evaluateCourseCompletionEligibility(userId, courseId, connection = null) {
  // 1. Fetch enrollment
  const enrollment = await repo.getEnrollmentByUserAndCourse(userId, courseId, connection);
  if (!enrollment) {
    return {
      enrollment_valid: false,
      is_course_completed: false,
      is_certificate_eligible: false,
      reason: 'No enrollment found for this student and course',
    };
  }

  if (!['active', 'completed'].includes(enrollment.enrollment_status)) {
    return {
      enrollment_valid: false,
      enrollment_id: enrollment.enrollment_id,
      enrollment_status: enrollment.enrollment_status,
      is_course_completed: false,
      is_certificate_eligible: false,
      reason: `Enrollment is ${enrollment.enrollment_status}; only active or completed enrollments are eligible`,
    };
  }

  // Active enrollments that expired before course completion are ineligible,
  // while already-completed enrollments retain eligibility even after access_expires_at.
  if (enrollment.enrollment_status === 'active' && enrollment.access_expires_at) {
    const expiresAt = new Date(enrollment.access_expires_at);
    if (!Number.isNaN(expiresAt.getTime()) && Date.now() > expiresAt.getTime()) {
      return {
        enrollment_valid: false,
        enrollment_id: enrollment.enrollment_id,
        enrollment_status: enrollment.enrollment_status,
        access_expires_at: enrollment.access_expires_at,
        is_course_completed: false,
        is_certificate_eligible: false,
        reason: 'Enrollment access expired before course completion',
      };
    }
  }

  // 2. Count lessons progress
  const { totalLessons, completedLessons } = await repo.countCourseLessonsAndProgress(
    userId,
    courseId,
    connection
  );
  const lessonCompletionPercentage =
    totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 100;
  const lessonsCompleted = totalLessons === 0 || completedLessons >= totalLessons;

  // 3. Evaluate assessments progress
  const assessments = await repo.getCourseAssessmentsAndResults(userId, courseId, connection);
  const requiredAssessments = assessments.filter((a) => {
    if (a.assessment_type === 'final_assessment' || a.assessment_type === 'module_test') return true;
    if (totalLessons === 0) return true; // Assessments-only course
    return false;
  });

  const requiredCount = requiredAssessments.length;
  const passedCount = requiredAssessments.filter((a) => a.has_passed).length;
  const assessmentsPassed = requiredCount === 0 || passedCount >= requiredCount;

  // Prevent empty/unconfigured courses (0 lessons and 0 assessments) from auto-completing
  const hasCompletableContent = totalLessons > 0 || requiredCount > 0;

  // 4. Overall completion (never relies on enrollment_status alone)
  const isCourseCompleted = hasCompletableContent && lessonsCompleted && assessmentsPassed;

  // 5. Certificate eligibility (strictly checks course_benefits.certificate_enabled across boolean & 0/1 TINYINT)
  const certificateEnabled =
    enrollment.certificate_enabled === true || Number(enrollment.certificate_enabled) === 1;
  const isCertificateEligible = isCourseCompleted && certificateEnabled;

  // 6. Check existing certificate
  const existingCert = await repo.findCertificateByEnrollment(enrollment.enrollment_id, connection);

  return {
    enrollment_valid: true,
    enrollment_id: enrollment.enrollment_id,
    user_id: Number(userId),
    course_id: Number(courseId),
    course_name: enrollment.course_name,
    course_slug: enrollment.course_slug,
    instructor_name: enrollment.instructor_name,
    enrollment_status: enrollment.enrollment_status,
    completed_at: enrollment.completed_at,
    total_lessons: totalLessons,
    completed_lessons: completedLessons,
    lesson_completion_percentage: lessonCompletionPercentage,
    lessons_completed: lessonsCompleted,
    total_assessments: assessments.length,
    required_assessments_count: requiredCount,
    passed_assessments_count: passedCount,
    assessments_passed: assessmentsPassed,
    is_course_completed: isCourseCompleted,
    certificate_enabled: certificateEnabled,
    is_certificate_eligible: isCertificateEligible,
    certificate_issued: Boolean(existingCert),
    certificate_id: existingCert ? existingCert.id : null,
    certificate_number: existingCert ? existingCert.certificate_number : null,
    certificate_status: existingCert ? existingCert.status : null,
  };
}

// ---------------------------------------------------------------------------
// Internal Transactional Certificate Creation Helper
// ---------------------------------------------------------------------------

async function createCertificateRecordWithinTx({
  enrollment,
  eligibility,
  issuedBy = null,
  issuanceMode = null,
  templateId = null,
  templateVersionId = null,
  resolvedTemplate: preResolvedTemplate = null,
  ipAddress = null,
  txConn = null,
  fontDir = null,
}) {
  const completedAt = enrollment.completed_at ? new Date(enrollment.completed_at) : new Date();
  if (enrollment.enrollment_status === 'active') {
    await repo.markEnrollmentCompleted(enrollment.enrollment_id, completedAt, txConn);
  }

  let resolvedTemplate = preResolvedTemplate;
  if (!resolvedTemplate) {
    if (templateId || templateVersionId) {
      resolvedTemplate = await resolveExplicitTemplateVersionFn(
        templateId,
        templateVersionId,
        txConn
      );
    } else {
      resolvedTemplate = await resolveEffectiveTemplateFn(enrollment.course_id, txConn);
    }
  }

  if (!resolvedTemplate || !resolvedTemplate.version || !resolvedTemplate.version.layout_config_json) {
    const err = new Error(
      'Cannot issue certificate: No active published certificate template is configured for this course'
    );
    err.statusCode = 400;
    throw err;
  }

  const effectiveIssuanceMode = issuanceMode || (issuedBy ? 'admin' : 'auto');
  const certificateNumber = await generateUniqueCertificateNumber(enrollment.course_id);
  const verificationToken = generateVerificationToken();
  const issuedAt = new Date();

  const durationOrGrade = formatDurationOrGrade({
    durationHours: enrollment.duration_hours,
    scorePercentage: enrollment.best_assessment_percentage,
  });

  const certificateDraft = {
    certificate_number: certificateNumber,
    verification_token: verificationToken,
    enrollment_id: enrollment.enrollment_id,
    user_id: enrollment.user_id,
    course_id: enrollment.course_id,
    student_name_snapshot: enrollment.user_name || 'Student',
    course_name_snapshot: enrollment.course_name || 'Course',
    certificate_type: enrollment.certificate_type || 'Certificate of Completion',
    organization_snapshot: BRAND_CONFIG.organizationSnapshot,
    instructor_name_snapshot: enrollment.instructor_name || 'Academic Dean',
    duration_or_grade: durationOrGrade,
    course_completed_at: completedAt,
    issued_at: issuedAt,
    status: 'active',
    template_id: Number(resolvedTemplate.template_id),
    template_version_id: Number(resolvedTemplate.template_version_id),
    issuance_mode: effectiveIssuanceMode,
  };

  const verificationUrl = buildCertificateVerificationUrl(certificateDraft);
  const renderOptions = {
    engine: PDFKIT_QR_ENGINE,
    designJson: resolvedTemplate.version.layout_config_json,
    templateVersion: resolvedTemplate.version,
    ...(fontDir ? { fontDir } : {}),
  };

  const renderPayload = buildCertificateRenderPayload(
    { ...certificateDraft, verification_url: verificationUrl },
    renderOptions
  );
  const pdfBuffer = await renderCertificatePdf(
    { ...certificateDraft, verification_url: verificationUrl },
    renderOptions
  );
  const stored = await storePrivateCertificatePdf({
    pdfBuffer,
    certificateNumber,
  });

  try {
    const certificate = await repo.createCertificate(
      {
        ...certificateDraft,
        pdf_storage_path: stored.storagePath,
        pdf_sha256: stored.sha256,
        render_snapshot_json: renderPayload,
        metadata: {
          issued_by_admin: issuedBy ? Number(issuedBy) : null,
          auto_issued: !issuedBy,
          template_id: Number(resolvedTemplate.template_id),
          template_version_id: Number(resolvedTemplate.template_version_id),
          template_source: resolvedTemplate.source || 'default_template',
          total_lessons: eligibility.total_lessons,
          passed_assessments: eligibility.passed_assessments_count,
        },
      },
      txConn
    );

    await repo.recordCertificateAudit(
      issuedBy || enrollment.user_id,
      'issued',
      certificate.id,
      {
        certificate_number: certificate.certificate_number,
        user_id: enrollment.user_id,
        course_id: enrollment.course_id,
        template_id: Number(resolvedTemplate.template_id),
        template_version_id: Number(resolvedTemplate.template_version_id),
        issuance_mode: effectiveIssuanceMode,
        pdf_sha256: stored.sha256,
      },
      ipAddress,
      txConn
    );

    return certificate;
  } catch (err) {
    await removeUncommittedPrivatePdf(stored.storagePath);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Course Completion Lifecycle Finalization & Unified Activity Sync
// ---------------------------------------------------------------------------

export async function finalizeCourseCompletion(
  userId,
  courseId,
  ipAddress = null,
  options = {}
) {
  const eligibility = await evaluateCourseCompletionEligibility(userId, courseId);
  if (!eligibility.enrollment_valid) {
    const err = new Error(eligibility.reason || 'Enrollment is invalid');
    err.statusCode = 403;
    throw err;
  }

  if (!eligibility.is_course_completed) {
    const issues = [];
    if (!eligibility.lessons_completed) {
      issues.push(`Lessons incomplete (${eligibility.completed_lessons}/${eligibility.total_lessons})`);
    }
    if (!eligibility.assessments_passed) {
      issues.push(
        `Required assessments not passed (${eligibility.passed_assessments_count}/${eligibility.required_assessments_count})`
      );
    }
    if (eligibility.total_lessons === 0 && eligibility.required_assessments_count === 0) {
      issues.push('No published lessons or assessments configured for completion');
    }
    const err = new Error(`Course completion requirements not satisfied: ${issues.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  let newlyIssuedContext = null;

  const txResult = await runInTransaction(async (txConn) => {
    const enrollment = await repo.getEnrollmentByUserAndCourse(userId, courseId, txConn, {
      forUpdate: true,
    });
    if (!enrollment) {
      const err = new Error('Enrollment not found');
      err.statusCode = 404;
      throw err;
    }

    const txEligibility = await evaluateCourseCompletionEligibility(userId, courseId, txConn);
    if (!txEligibility.is_course_completed) {
      const err = new Error('Course completion requirements not satisfied');
      err.statusCode = 400;
      throw err;
    }

    const completedAt = txEligibility.completed_at ? new Date(txEligibility.completed_at) : new Date();

    if (txEligibility.enrollment_status === 'active') {
      await repo.markEnrollmentCompleted(txEligibility.enrollment_id, completedAt, txConn);
      txEligibility.enrollment_status = 'completed';
      txEligibility.completed_at = completedAt.toISOString();
    }

    await repo.recordCertificateAudit(
      userId,
      'completion_finalized',
      txEligibility.enrollment_id,
      {
        course_id: courseId,
        total_lessons: txEligibility.total_lessons,
        passed_assessments: txEligibility.passed_assessments_count,
      },
      ipAddress,
      txConn
    );

    let resolvedTemplate = null;
    let policy = resolveCertificateIssuancePolicy(enrollment, options.issuancePolicy || null);
    let certificate = null;

    if (txEligibility.is_certificate_eligible) {
      const existingCert = await repo.findCertificateByEnrollment(
        txEligibility.enrollment_id,
        txConn,
        { forUpdate: true }
      );
      if (existingCert) {
        certificate = existingCert;
      } else {
        if (!options.issuancePolicy && !enrollment.certificate_issuance_policy) {
          resolvedTemplate = await resolveEffectiveTemplateFn(courseId, txConn);
          policy = resolveCertificateIssuancePolicy(
            {
              ...enrollment,
              certificate_issuance_policy: resolvedTemplate?.issuance_policy,
            },
            null
          );
        }

        if (policy === 'auto') {
          try {
            certificate = await createCertificateRecordWithinTx({
              enrollment,
              eligibility: txEligibility,
              issuedBy: null,
              issuanceMode: 'auto',
              resolvedTemplate,
              ipAddress,
              txConn,
              fontDir: options.fontDir || null,
            });
            newlyIssuedContext = {
              certificate,
              user_email: enrollment.user_email || null,
            };
          } catch (err) {
            if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
              certificate = await repo.findCertificateByEnrollment(txEligibility.enrollment_id, txConn);
            } else {
              throw err;
            }
          }

          if (certificate) {
            txEligibility.certificate_issued = true;
            txEligibility.certificate_id = certificate.id;
            txEligibility.certificate_number = certificate.certificate_number;
            txEligibility.certificate_status = certificate.status;
          }
        }
      }
    }

    return {
      completion: txEligibility,
      issuance_policy: policy,
      certificate: sanitizeCertificateRecord(certificate),
    };
  });

  if (newlyIssuedContext?.certificate) {
    const cert = newlyIssuedContext.certificate;
    await dispatchCertificateNotificationSafely('certificate_issued', {
      event_id: cert.id,
      certificate_id: cert.id,
      user_id: cert.user_id,
      course_id: cert.course_id,
      email: newlyIssuedContext.user_email,
      student_name: cert.student_name_snapshot,
      course_name: cert.course_name_snapshot,
      certificate_number: cert.certificate_number,
      verification_url: buildCertificateVerificationUrl(cert),
      issued_at: cert.issued_at,
    });
  }

  return txResult;
}

/**
 * Authoritative non-throwing course completion synchronizer invoked from learning,
 * content-delivery, enrollments, and assessment evaluation flows.
 * Evaluates lessons + assessments + certificate_enabled and triggers transactional
 * enrollment completion / automatic certificate issuance when satisfied.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function syncCourseCompletionOnActivity({
  userId,
  courseId,
  ipAddress = null,
  issuancePolicy = null,
}) {
  const eligibility = await evaluateCourseCompletionEligibility(userId, courseId);
  if (!eligibility.enrollment_valid || !eligibility.is_course_completed) {
    return {
      synchronized: true,
      is_course_completed: false,
      is_certificate_eligible: Boolean(eligibility.is_certificate_eligible),
      certificate: null,
      eligibility,
    };
  }

  const finalized = await finalizeCourseCompletion(userId, courseId, ipAddress, {
    issuancePolicy,
  });

  return {
    synchronized: true,
    is_course_completed: true,
    is_certificate_eligible: Boolean(finalized.completion?.is_certificate_eligible),
    issuance_policy: finalized.issuance_policy,
    certificate: finalized.certificate,
    completion: finalized.completion,
  };
}

// ---------------------------------------------------------------------------
// Certificate Issuance Engine (Transactional & Idempotent)
// ---------------------------------------------------------------------------

export async function issueCertificateForEnrollment({
  enrollmentId = null,
  userId = null,
  courseId = null,
  issuedBy = null,
  templateId = null,
  templateVersionId = null,
  issuanceMode = null,
  ipAddress = null,
  actor = null,
  fontDir = null,
}) {
  if (actor) {
    assertAdminOnlyCertificateAction(actor);
  }

  let newlyIssuedContext = null;

  const certificate = await runInTransaction(async (txConn) => {
    let enrollment = null;
    if (enrollmentId) {
      enrollment = await repo.getEnrollmentWithCourseAndUser(enrollmentId, txConn, {
        forUpdate: true,
      });
    } else if (userId && courseId) {
      enrollment = await repo.getEnrollmentByUserAndCourse(userId, courseId, txConn, {
        forUpdate: true,
      });
    }

    if (!enrollment) {
      const err = new Error('Enrollment not found');
      err.statusCode = 404;
      throw err;
    }

    if (actor) {
      assertAdminOnlyCertificateAction(actor);
    }

    // Idempotency: Return existing certificate if already issued for this enrollment
    const existingCert = await repo.findCertificateByEnrollment(enrollment.enrollment_id, txConn, {
      forUpdate: true,
    });
    if (existingCert) {
      return existingCert;
    }

    // Verify completion and eligibility inside transaction
    const eligibility = await evaluateCourseCompletionEligibility(
      enrollment.user_id,
      enrollment.course_id,
      txConn
    );
    if (!eligibility.enrollment_valid) {
      const err = new Error(eligibility.reason || 'Enrollment is not eligible for certificate issuance');
      err.statusCode = 403;
      throw err;
    }
    if (!eligibility.is_course_completed) {
      const err = new Error(
        'Cannot issue certificate: Course completion requirements have not been met'
      );
      err.statusCode = 400;
      throw err;
    }

    if (!eligibility.certificate_enabled && !issuedBy) {
      const err = new Error('Certificates are not enabled for this course');
      err.statusCode = 400;
      throw err;
    }

    try {
      const created = await createCertificateRecordWithinTx({
        enrollment,
        eligibility,
        issuedBy,
        issuanceMode: issuanceMode || (issuedBy ? 'admin' : 'auto'),
        templateId,
        templateVersionId,
        ipAddress,
        txConn,
        fontDir,
      });
      newlyIssuedContext = {
        certificate: created,
        user_email: enrollment.user_email || null,
      };
      return created;
    } catch (err) {
      // Concurrent race fallback on UNIQUE constraint if another transaction committed first
      if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
        const concurrentCert = await repo.findCertificateByEnrollment(enrollment.enrollment_id);
        if (concurrentCert) {
          return concurrentCert;
        }
      }
      throw err;
    }
  });

  if (newlyIssuedContext?.certificate) {
    const cert = newlyIssuedContext.certificate;
    await dispatchCertificateNotificationSafely('certificate_issued', {
      event_id: cert.id,
      certificate_id: cert.id,
      user_id: cert.user_id,
      course_id: cert.course_id,
      email: newlyIssuedContext.user_email,
      student_name: cert.student_name_snapshot,
      course_name: cert.course_name_snapshot,
      certificate_number: cert.certificate_number,
      verification_url: buildCertificateVerificationUrl(cert),
      issued_at: cert.issued_at,
    });
  }

  return sanitizeCertificateRecord(certificate);
}

function parseCertificateDateInput(rawValue, fallbackDate = null, fieldLabel = 'Date') {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return fallbackDate || new Date();
  }
  const trimmed = String(rawValue).trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00.000Z` : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    const err = new Error(`${fieldLabel} must be a valid date`);
    err.statusCode = 400;
    throw err;
  }
  return parsed;
}

async function resolveManualCertificateContext({ payload, record, connection = null }) {
  if (!record) {
    const err = new Error('Selected student or course was not found');
    err.statusCode = 404;
    throw err;
  }

  if (record.user_role && record.user_role !== 'user') {
    const err = new Error('Manual certificates can only be issued to registered student accounts');
    err.statusCode = 400;
    throw err;
  }

  if (record.user_status && record.user_status !== 'active') {
    const err = new Error('Cannot issue certificate to an inactive or blocked student account');
    err.statusCode = 400;
    throw err;
  }

  let resolvedTemplate = null;
  if (payload.template_id || payload.template_version_id) {
    resolvedTemplate = await resolveExplicitTemplateVersionFn(
      payload.template_id || null,
      payload.template_version_id || null,
      connection
    );
  } else {
    resolvedTemplate = await resolveEffectiveTemplateFn(record.course_id, connection);
  }

  if (!resolvedTemplate || !resolvedTemplate.version || !resolvedTemplate.version.layout_config_json) {
    const err = new Error(
      'Cannot render manual certificate: No active published certificate template is available'
    );
    err.statusCode = 400;
    throw err;
  }

  const defaultCompletedAt = record.completed_at ? new Date(record.completed_at) : new Date();
  const completedAt = parseCertificateDateInput(
    payload.completion_date,
    defaultCompletedAt,
    'Completion date'
  );
  const issuedAt = parseCertificateDateInput(payload.issue_date, new Date(), 'Issue date');

  const studentNameSnapshot =
    (typeof payload.student_name === 'string' && payload.student_name.trim()) ||
    record.user_name ||
    'Student';
  const courseNameSnapshot =
    (typeof payload.course_name === 'string' && payload.course_name.trim()) ||
    record.course_name ||
    'Course';
  const organizationSnapshot =
    (typeof payload.organization_name === 'string' && payload.organization_name.trim()) ||
    BRAND_CONFIG.organizationSnapshot;
  const instructorNameSnapshot =
    payload.instructor_name !== undefined
      ? (payload.instructor_name && String(payload.instructor_name).trim()) || null
      : record.instructor_name || 'Academic Dean';
  const certificateType =
    (typeof payload.certificate_type === 'string' && payload.certificate_type.trim()) ||
    record.certificate_type ||
    'Certificate of Completion';

  const durationOrGrade =
    payload.duration_or_grade !== undefined
      ? formatDurationOrGrade({ explicitValue: payload.duration_or_grade })
      : formatDurationOrGrade({
          durationHours: record.duration_hours,
          scorePercentage: record.best_assessment_percentage,
        });

  return {
    resolvedTemplate,
    completedAt,
    issuedAt,
    draftFields: {
      enrollment_id: record.enrollment_id ? Number(record.enrollment_id) : null,
      user_id: Number(record.user_id),
      course_id: Number(record.course_id),
      student_name_snapshot: studentNameSnapshot,
      course_name_snapshot: courseNameSnapshot,
      organization_snapshot: organizationSnapshot,
      instructor_name_snapshot: instructorNameSnapshot,
      certificate_type: certificateType,
      duration_or_grade: durationOrGrade,
      course_completed_at: completedAt,
      issued_at: issuedAt,
      status: 'active',
      template_id: Number(resolvedTemplate.template_id),
      template_version_id: Number(resolvedTemplate.template_version_id),
      issuance_mode: 'manual',
    },
  };
}

/**
 * Generates an in-memory PDF preview for Admin Manual Certificate Creation
 * using the live PDFKit renderer and selected/default published template,
 * without creating database records or writing files to disk.
 */
export async function previewManualCertificatePdf(payload = {}, actor = null) {
  assertAdminOnlyCertificateAction(actor);

  const userId = Number(payload?.user_id);
  const courseId = Number(payload?.course_id);
  if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(courseId) || courseId <= 0) {
    const err = new Error('Both user_id and course_id are required to preview a manual certificate');
    err.statusCode = 400;
    throw err;
  }

  if (typeof repo.getStudentAndCourseForManualIssuance !== 'function') {
    const err = new Error('Manual certificate lookup repository is unavailable');
    err.statusCode = 500;
    throw err;
  }

  const record = await repo.getStudentAndCourseForManualIssuance(userId, courseId);
  const { resolvedTemplate, draftFields } = await resolveManualCertificateContext({
    payload,
    record,
    connection: null,
  });

  const prefix = getCertificatePrefix();
  const year = new Date().getFullYear();
  const previewNumber = `${prefix}-${year}-PREVIEW`;
  const verificationUrl = getCertificateVerificationUrl(previewNumber);

  const renderOptions = {
    engine: PDFKIT_QR_ENGINE,
    designJson: resolvedTemplate.version.layout_config_json,
    templateVersion: resolvedTemplate.version,
    ...(payload.fontDir ? { fontDir: payload.fontDir } : {}),
  };

  const buffer = await renderCertificatePdf(
    {
      ...draftFields,
      certificate_number: previewNumber,
      verification_token: 'PREVIEW',
      verification_url: verificationUrl,
    },
    renderOptions
  );

  return {
    buffer,
    filename: `preview-certificate-${prefix.toLowerCase()}.pdf`,
    contentType: 'application/pdf',
  };
}

/**
 * Manually creates and issues an authentic certificate on behalf of an authorized Admin / Super Admin.
 * Supports both enrolled students (with optional incomplete progress) and non-enrolled students
 * (`enrollment_id = NULL`), enforces duplicate protection, persists immutable private PDF + SHA-256,
 * writes immutable audit log provenance, and emits post-commit notification.
 */
export async function manualIssueCertificate(
  payload = {},
  adminId,
  ipAddress = null,
  actor = null
) {
  const effectiveActor = actor || { id: adminId, role: adminId ? 'admin' : null };
  assertAdminOnlyCertificateAction(effectiveActor);

  const reason = typeof payload?.reason === 'string' ? payload.reason.trim() : '';
  if (reason.length < 5) {
    const err = new Error('Manual issuance reason must be at least 5 characters');
    err.statusCode = 400;
    throw err;
  }

  const userId = Number(payload?.user_id);
  const courseId = Number(payload?.course_id);
  if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(courseId) || courseId <= 0) {
    const err = new Error('Both user_id and course_id are required for manual certificate issuance');
    err.statusCode = 400;
    throw err;
  }

  let newlyIssuedContext = null;

  const createdCertificate = await runInTransaction(async (txConn) => {
    assertAdminOnlyCertificateAction(effectiveActor);

    if (typeof repo.getStudentAndCourseForManualIssuance !== 'function') {
      const err = new Error('Manual certificate lookup repository is unavailable');
      err.statusCode = 500;
      throw err;
    }

    const record = await repo.getStudentAndCourseForManualIssuance(userId, courseId, txConn, {
      forUpdate: true,
    });

    const { resolvedTemplate, draftFields } = await resolveManualCertificateContext({
      payload,
      record,
      connection: txConn,
    });

    // Strict Duplicate Protection:
    // 1. Refuse silently creating a second active certificate for (user_id, course_id).
    if (typeof repo.findCertificateByUserAndCourse === 'function') {
      const existingActive = await repo.findCertificateByUserAndCourse(userId, courseId, txConn, {
        forUpdate: true,
        activeOnly: true,
      });
      if (existingActive) {
        const err = new Error(
          `An active certificate (${existingActive.certificate_number}) already exists for this student and course. Use Reissue instead of manual creation.`
        );
        err.statusCode = 409;
        throw err;
      }
    }

    // 2. Respect UNIQUE(enrollment_id): never overwrite or violate existing enrollment certificate rows.
    if (record.enrollment_id) {
      const existingByEnrollment = await repo.findCertificateByEnrollment(
        record.enrollment_id,
        txConn,
        { forUpdate: true }
      );
      if (existingByEnrollment) {
        const err = new Error(
          `A certificate (${existingByEnrollment.certificate_number}, status: ${existingByEnrollment.status}) already exists for this student enrollment and cannot be overwritten.`
        );
        err.statusCode = 409;
        throw err;
      }
    }

    const certificateNumber = await generateUniqueCertificateNumber(courseId);
    const verificationToken = generateVerificationToken();
    const certificateDraft = {
      ...draftFields,
      certificate_number: certificateNumber,
      verification_token: verificationToken,
    };

    const verificationUrl = buildCertificateVerificationUrl(certificateDraft);
    const renderOptions = {
      engine: PDFKIT_QR_ENGINE,
      designJson: resolvedTemplate.version.layout_config_json,
      templateVersion: resolvedTemplate.version,
      ...(payload.fontDir ? { fontDir: payload.fontDir } : {}),
    };

    const renderPayload = buildCertificateRenderPayload(
      { ...certificateDraft, verification_url: verificationUrl },
      renderOptions
    );
    const pdfBuffer = await renderCertificatePdf(
      { ...certificateDraft, verification_url: verificationUrl },
      renderOptions
    );
    const stored = await storePrivateCertificatePdf({
      pdfBuffer,
      certificateNumber,
    });

    try {
      const certificate = await repo.createCertificate(
        {
          ...certificateDraft,
          issued_by: adminId ? Number(adminId) : null,
          manual_reason: reason,
          pdf_storage_path: stored.storagePath,
          pdf_sha256: stored.sha256,
          render_snapshot_json: renderPayload,
          metadata: {
            manual_issuance: true,
            issued_by_admin: adminId ? Number(adminId) : null,
            manual_reason: reason,
            had_enrollment: Boolean(record.enrollment_id),
            template_id: Number(resolvedTemplate.template_id),
            template_version_id: Number(resolvedTemplate.template_version_id),
            template_source: resolvedTemplate.source || 'default_template',
          },
        },
        txConn
      );

      await repo.recordCertificateAudit(
        adminId || effectiveActor.id,
        'manual_issued',
        certificate.id,
        {
          certificate_number: certificate.certificate_number,
          user_id: userId,
          course_id: courseId,
          enrollment_id: record.enrollment_id ? Number(record.enrollment_id) : null,
          template_id: Number(resolvedTemplate.template_id),
          template_version_id: Number(resolvedTemplate.template_version_id),
          issuance_mode: 'manual',
          reason,
          pdf_sha256: stored.sha256,
        },
        ipAddress,
        txConn
      );

      newlyIssuedContext = {
        certificate,
        user_email: record.user_email || null,
      };
      return certificate;
    } catch (err) {
      await removeUncommittedPrivatePdf(stored.storagePath);
      if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
        const conflictErr = new Error(
          'A conflicting certificate record already exists for this student or enrollment.'
        );
        conflictErr.statusCode = 409;
        throw conflictErr;
      }
      throw err;
    }
  });

  if (newlyIssuedContext?.certificate) {
    const cert = newlyIssuedContext.certificate;
    await dispatchCertificateNotificationSafely('certificate_issued', {
      event_id: cert.id,
      certificate_id: cert.id,
      user_id: cert.user_id,
      course_id: cert.course_id,
      email: newlyIssuedContext.user_email,
      student_name: cert.student_name_snapshot,
      course_name: cert.course_name_snapshot,
      certificate_number: cert.certificate_number,
      verification_url: buildCertificateVerificationUrl(cert),
      issued_at: cert.issued_at,
      is_manual: true,
    });
  }

  return {
    ...sanitizeCertificateRecord(createdCertificate, { includeAdminFields: true }),
    verification_url: buildCertificateVerificationUrl(createdCertificate),
  };
}

// ---------------------------------------------------------------------------
// Public Certificate Verification (Zero Sensitive Data & No Internal Reasons)
// ---------------------------------------------------------------------------

export async function verifyCertificate(identifier, ipAddress = null) {
  if (!identifier || typeof identifier !== 'string') {
    return {
      is_valid: false,
      status: 'not_found',
      message: 'Invalid certificate identifier provided',
    };
  }

  const trimmed = identifier.trim();
  const cert = await repo.findCertificateByIdentifier(trimmed);
  if (!cert) {
    const superseded =
      typeof repo.findReissueHistoryByPreviousToken === 'function'
        ? await repo.findReissueHistoryByPreviousToken(trimmed)
        : null;

    if (superseded) {
      await repo.recordCertificateAudit(
        null,
        'public_verified_superseded',
        superseded.certificate_id,
        { identifier: trimmed },
        ipAddress
      );
      return {
        is_valid: false,
        status: 'superseded',
        certificate_number: superseded.current_certificate_number,
        course_name: superseded.course_name_snapshot,
        superseded_at: superseded.created_at,
        message:
          'This verification token has been superseded by a reissued certificate. Please verify using the latest certificate.',
      };
    }

    return {
      is_valid: false,
      status: 'not_found',
      message: 'Certificate not found. The certificate number or verification token is invalid.',
    };
  }

  if (cert.status === 'revoked') {
    await repo.recordCertificateAudit(null, 'public_verified_revoked', cert.id, { identifier: trimmed }, ipAddress);
    return {
      is_valid: false,
      status: 'revoked',
      certificate_number: cert.certificate_number,
      student_name: cert.student_name_snapshot,
      course_name: cert.course_name_snapshot,
      revoked_at: cert.revoked_at,
      message: 'This certificate has been revoked and is no longer valid.',
    };
  }

  await repo.recordCertificateAudit(null, 'public_verified_active', cert.id, { identifier: trimmed }, ipAddress);

  return {
    is_valid: true,
    status: 'active',
    certificate_number: cert.certificate_number,
    student_name: cert.student_name_snapshot,
    course_name: cert.course_name_snapshot,
    course_slug: cert.course_slug,
    completion_date: cert.course_completed_at,
    issue_date: cert.issued_at,
    organization: cert.organization_snapshot,
    instructor_name: cert.instructor_name_snapshot,
    message: 'Certificate is authentic and in active standing.',
  };
}

// ---------------------------------------------------------------------------
// Student Certificate Operations
// ---------------------------------------------------------------------------

export async function getStudentCertificates(userId, filters = {}) {
  const result = await repo.findStudentCertificates(userId, filters);
  const items = Array.isArray(result.items)
    ? result.items.map((cert) => ({
        ...sanitizeCertificateRecord(cert, { includeAdminFields: false }),
        verification_url: buildCertificateVerificationUrl(cert),
      }))
    : [];
  return {
    ...result,
    items,
  };
}

export async function getStudentCertificateById(certificateId, userId) {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  if (Number(cert.user_id) !== Number(userId)) {
    const err = new Error('Forbidden: You do not own this certificate');
    err.statusCode = 403;
    throw err;
  }

  return {
    ...sanitizeCertificateRecord(cert, { includeAdminFields: false }),
    verification_url: buildCertificateVerificationUrl(cert),
  };
}

export async function getStudentEligibleCourses(userId) {
  if (typeof repo.findStudentEligibleCoursesData !== 'function') {
    return {
      eligible_count: 0,
      eligible_courses: [],
    };
  }

  const rows = await repo.findStudentEligibleCoursesData(userId);
  const eligibleCourses = [];

  for (const row of rows) {
    // Never mark eligible if an active or revoked certificate already exists
    if (row.existing_certificate_id || row.existing_certificate_status) {
      continue;
    }

    const certificateEnabled =
      row.certificate_enabled === true || Number(row.certificate_enabled) === 1;
    if (!certificateEnabled) {
      continue;
    }

    const totalLessons = Number(row.total_lessons || 0);
    const completedLessons = Number(row.completed_lessons || 0);
    const lessonsCompleted = totalLessons === 0 || completedLessons >= totalLessons;

    const requiredCount =
      totalLessons === 0
        ? Number(row.total_published_assessments_count || 0)
        : Number(row.required_typed_assessments_count || 0);
    const passedCount =
      totalLessons === 0
        ? Number(row.passed_published_assessments_count || 0)
        : Number(row.passed_typed_assessments_count || 0);
    const assessmentsPassed = requiredCount === 0 || passedCount >= requiredCount;

    const hasCompletableContent = totalLessons > 0 || requiredCount > 0;

    if (!hasCompletableContent || !lessonsCompleted || !assessmentsPassed) {
      continue;
    }

    eligibleCourses.push({
      enrollment_id: Number(row.enrollment_id),
      course_id: Number(row.course_id),
      course_name: row.course_name,
      course_slug: row.course_slug,
      certificate_enabled: true,
      certificate_type: row.certificate_type || 'Certificate of Completion',
      instructor_name: row.instructor_name || null,
      enrollment_status: row.enrollment_status,
      completed_at: row.completed_at,
      total_lessons: totalLessons,
      completed_lessons: completedLessons,
      required_assessments_count: requiredCount,
      passed_assessments_count: passedCount,
      is_course_completed: true,
      is_certificate_eligible: true,
    });
  }

  return {
    eligible_count: eligibleCourses.length,
    eligible_courses: eligibleCourses,
  };
}

export async function claimStudentCertificate(userId, courseId, ipAddress = null) {
  const eligibility = await evaluateCourseCompletionEligibility(userId, courseId);
  if (!eligibility.enrollment_valid) {
    const err = new Error(eligibility.reason || 'Enrollment is invalid');
    err.statusCode = 403;
    throw err;
  }

  if (!eligibility.is_certificate_eligible) {
    const err = new Error('Course completion and assessment criteria must be satisfied before claiming certificate');
    err.statusCode = 400;
    throw err;
  }

  return issueCertificateForEnrollment({
    enrollmentId: eligibility.enrollment_id,
    userId,
    courseId,
    ipAddress,
  });
}

/**
 * Renders a certificate using the requested engine (default 'pdfkit-qr-v1'), computes its
 * SHA-256 digest, and persists it atomically under private certificate storage.
 * Refuses to overwrite an already-persisted issued PDF.
 * @param {object} params
 * @returns {Promise<{ buffer: Buffer, storagePath: string, sha256: string, sizeBytes: number, engine: string, renderPayload: object }>}
 */
export async function renderAndPersistCertificatePdf({
  certificate,
  designJson = null,
  templateVersion = null,
  engine = PDFKIT_QR_ENGINE,
  fontDir = null,
  orientation = null,
}) {
  if (!certificate || !certificate.certificate_number) {
    const err = new Error('Valid certificate record is required for PDF persistence');
    err.statusCode = 400;
    throw err;
  }

  const enrichedCert = {
    ...certificate,
    verification_url: buildCertificateVerificationUrl(certificate),
  };

  const renderOptions = {
    engine,
    designJson,
    templateVersion,
    ...(fontDir ? { fontDir } : {}),
    ...(orientation ? { orientation } : {}),
  };

  const renderPayload = buildCertificateRenderPayload(enrichedCert, renderOptions);
  const pdfBuffer = await renderCertificatePdf(enrichedCert, renderOptions);
  const stored = await storePrivateCertificatePdf({
    pdfBuffer,
    certificateNumber: enrichedCert.certificate_number,
    existingStoragePath: enrichedCert.pdf_storage_path || null,
  });

  if (typeof repo.updateCertificatePdfArtifact === 'function' && certificate.id && !certificate.pdf_storage_path) {
    await repo.updateCertificatePdfArtifact(certificate.id, {
      pdf_storage_path: stored.storagePath,
      pdf_sha256: stored.sha256,
    });
  }

  return {
    buffer: pdfBuffer,
    storagePath: stored.storagePath,
    sha256: stored.sha256,
    sizeBytes: stored.sizeBytes,
    engine,
    renderPayload,
  };
}

export async function downloadCertificatePdf(
  certificateId,
  userId,
  userRole = 'student',
  options = {}
) {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  const isOwner = Number(cert.user_id) === Number(userId);
  if (!isOwner) {
    await assertActorCanAccessCourseCertificates(
      {
        id: userId,
        role: userRole,
        permissions: options.permissions,
      },
      cert.course_id
    );
  }

  if (cert.status === 'revoked') {
    const err = new Error('Cannot download a revoked certificate');
    err.statusCode = 400;
    throw err;
  }

  const safeCertNum = String(cert.certificate_number || 'cert').replace(/[^A-Za-z0-9_-]/g, '_');
  const safeFilename = `certificate-${safeCertNum}.pdf`;

  // Prefer immutable persisted private PDF when stored
  if (cert.pdf_storage_path) {
    const storedPdf = await readPrivateCertificatePdf(cert.pdf_storage_path, cert.pdf_sha256 || null);
    return {
      buffer: storedPdf.buffer,
      filename: safeFilename,
      contentType: 'application/pdf',
      sha256: storedPdf.sha256,
    };
  }

  const enrichedCert = {
    ...cert,
    verification_url: buildCertificateVerificationUrl(cert),
  };

  let pdfBuffer;
  if (options.engine === PDFKIT_QR_ENGINE || options.designJson) {
    pdfBuffer = await renderCertificatePdf(enrichedCert, {
      engine: options.engine || PDFKIT_QR_ENGINE,
      designJson: options.designJson,
      fontDir: options.fontDir,
      orientation: options.orientation,
    });
  } else {
    pdfBuffer = generateCertificatePdf(enrichedCert);
  }

  return {
    buffer: pdfBuffer,
    filename: safeFilename,
    contentType: 'application/pdf',
  };
}

// ---------------------------------------------------------------------------
// Admin & Instructor Scoped Certificate Management & Revocation
// ---------------------------------------------------------------------------

export async function getAdminCertificates(filters = {}, actor = null) {
  const scopedFilters = { ...filters };

  if (actor) {
    await assertActorCanAccessCourseCertificates(
      actor,
      scopedFilters.course_id ? Number(scopedFilters.course_id) : null
    );

    if (actor.role === 'instructor' && !scopedFilters.course_id) {
      const assignedIds =
        typeof repo.getInstructorAssignedCourseIds === 'function'
          ? await repo.getInstructorAssignedCourseIds(actor.id)
          : [];
      scopedFilters.instructor_course_ids = assignedIds;
    }
  }

  const result = await repo.findCertificates(scopedFilters);
  return {
    ...result,
    items: Array.isArray(result.items)
      ? result.items.map((cert) => sanitizeCertificateRecord(cert))
      : [],
  };
}

export async function getAdminCertificateById(certificateId, actor = null) {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  if (actor) {
    await assertActorCanAccessCourseCertificates(actor, cert.course_id);
  }

  return {
    ...sanitizeCertificateRecord(cert),
    verification_url: buildCertificateVerificationUrl(cert),
  };
}

/**
 * Controlled admin certificate reissue (Section 8):
 * - Preserves certificate_number and enrollment_id
 * - Rotates verification_token (superseding previous QR/link)
 * - Stores newly rendered PDF at a fresh UUID path (preserving old PDF)
 * - Appends immutable record to certificate_reissue_history
 */
export async function reissueCertificate(
  certificateId,
  payload = {},
  adminId,
  ipAddress = null,
  actor = null
) {
  assertAdminOnlyCertificateAction(actor || { id: adminId, role: adminId ? 'admin' : null });

  const reason = typeof payload?.reason === 'string' ? payload.reason.trim() : '';
  if (reason.length < 5) {
    const err = new Error('Reissue reason must be at least 5 characters');
    err.statusCode = 400;
    throw err;
  }

  let reissueNotificationPayload = null;

  const updated = await runInTransaction(async (txConn) => {
    const cert = await repo.findCertificateById(certificateId, txConn, { forUpdate: true });
    if (!cert) {
      const err = new Error('Certificate not found');
      err.statusCode = 404;
      throw err;
    }

    if (cert.status === 'revoked') {
      const err = new Error('Cannot reissue a revoked certificate');
      err.statusCode = 400;
      throw err;
    }

    let resolvedTarget = null;
    if (payload.template_id || payload.template_version_id) {
      resolvedTarget = await resolveExplicitTemplateVersionFn(
        payload.template_id || null,
        payload.template_version_id || null,
        txConn
      );
    } else {
      resolvedTarget = await resolveEffectiveTemplateFn(cert.course_id, txConn);
    }

    if (!resolvedTarget || !resolvedTarget.version || !resolvedTarget.version.layout_config_json) {
      const err = new Error('No published template version is available for certificate reissue');
      err.statusCode = 400;
      throw err;
    }

    let refreshedSnapshots = {};
    if (payload.refresh_snapshots) {
      const enrollment =
        cert.enrollment_id && typeof repo.getEnrollmentWithCourseAndUser === 'function'
          ? await repo.getEnrollmentWithCourseAndUser(cert.enrollment_id, txConn)
          : null;
      refreshedSnapshots = {
        student_name_snapshot:
          enrollment?.user_name || cert.current_student_name || cert.student_name_snapshot,
        course_name_snapshot:
          enrollment?.course_name || cert.current_course_name || cert.course_name_snapshot,
        instructor_name_snapshot:
          enrollment?.instructor_name || cert.instructor_name_snapshot || 'Academic Dean',
        organization_snapshot: BRAND_CONFIG.organizationSnapshot,
        duration_or_grade: formatDurationOrGrade({
          durationHours: enrollment?.duration_hours ?? cert.duration_hours,
          scorePercentage:
            enrollment?.best_assessment_percentage ?? cert.best_assessment_percentage,
        }),
      };
    } else if (cert.render_snapshot_json?.duration_or_grade) {
      refreshedSnapshots = {
        duration_or_grade: cert.render_snapshot_json.duration_or_grade,
      };
    }

    const newVerificationToken = generateVerificationToken();
    const reissueTimestamp = new Date();
    const nextReissueCount = Number(cert.reissue_count || 0) + 1;

    const candidateRecord = {
      ...cert,
      ...refreshedSnapshots,
      verification_token: newVerificationToken,
      template_id: Number(resolvedTarget.template_id),
      template_version_id: Number(resolvedTarget.template_version_id),
      issued_at: cert.issued_at || reissueTimestamp,
    };

    const newVerificationUrl = buildCertificateVerificationUrl(candidateRecord);
    const renderOptions = {
      engine: PDFKIT_QR_ENGINE,
      designJson: resolvedTarget.version.layout_config_json,
      templateVersion: resolvedTarget.version,
      ...(payload.fontDir ? { fontDir: payload.fontDir } : {}),
    };

    const newRenderPayload = buildCertificateRenderPayload(
      { ...candidateRecord, verification_url: newVerificationUrl },
      renderOptions
    );
    const pdfBuffer = await renderCertificatePdf(
      { ...candidateRecord, verification_url: newVerificationUrl },
      renderOptions
    );
    // Explicitly omit existingStoragePath so old PDF remains intact for historical audit/rollback
    const storedNew = await storePrivateCertificatePdf({
      pdfBuffer,
      certificateNumber: cert.certificate_number,
      existingStoragePath: null,
    });

    try {
      await repo.createReissueHistory(
        {
          certificate_id: cert.id,
          previous_certificate_number: cert.certificate_number,
          previous_verification_token: cert.verification_token,
          previous_template_version_id: cert.template_version_id || null,
          new_template_version_id: Number(resolvedTarget.template_version_id),
          previous_pdf_storage_path: cert.pdf_storage_path || null,
          previous_pdf_sha256: cert.pdf_sha256 || null,
          previous_snapshot_json: cert.render_snapshot_json || null,
          reissue_reason: reason,
          reissued_by: adminId,
        },
        txConn
      );

      const reissuedCert = await repo.updateCertificateForReissue(
        cert.id,
        {
          verification_token: newVerificationToken,
          template_id: Number(resolvedTarget.template_id),
          template_version_id: Number(resolvedTarget.template_version_id),
          pdf_storage_path: storedNew.storagePath,
          pdf_sha256: storedNew.sha256,
          render_snapshot_json: newRenderPayload,
          reissue_count: nextReissueCount,
          last_reissued_at: reissueTimestamp,
          last_reissued_by: adminId,
          ...refreshedSnapshots,
        },
        txConn
      );

      await repo.recordCertificateAudit(
        adminId,
        'reissued',
        cert.id,
        {
          certificate_number: cert.certificate_number,
          reissue_count: nextReissueCount,
          previous_template_version_id: cert.template_version_id || null,
          new_template_version_id: Number(resolvedTarget.template_version_id),
          previous_pdf_sha256: cert.pdf_sha256 || null,
          new_pdf_sha256: storedNew.sha256,
          reason,
        },
        ipAddress,
        txConn
      );

      reissueNotificationPayload = {
        event_id: `${cert.id}_reissue_${nextReissueCount}`,
        certificate_id: cert.id,
        user_id: cert.user_id,
        course_id: cert.course_id,
        email: cert.student_email || null,
        student_name: reissuedCert.student_name_snapshot,
        course_name: reissuedCert.course_name_snapshot,
        certificate_number: reissuedCert.certificate_number,
        verification_url: newVerificationUrl,
        is_reissue: true,
      };

      return {
        ...sanitizeCertificateRecord(reissuedCert),
        verification_url: newVerificationUrl,
      };
    } catch (err) {
      await removeUncommittedPrivatePdf(storedNew.storagePath);
      throw err;
    }
  });

  if (reissueNotificationPayload) {
    await dispatchCertificateNotificationSafely('certificate_issued', reissueNotificationPayload);
  }

  return updated;
}

export async function getCertificateReissueHistory(certificateId, actor = null) {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  if (actor) {
    await assertActorCanAccessCourseCertificates(actor, cert.course_id);
  }

  const rows =
    typeof repo.findReissueHistoryByCertificateId === 'function'
      ? await repo.findReissueHistoryByCertificateId(certificateId)
      : [];
  return rows.map((entry) => sanitizeReissueHistoryRecord(entry));
}

export async function getCertificateAuditHistory(certificateId, query = {}, actor = null) {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  if (actor) {
    await assertActorCanAccessCourseCertificates(actor, cert.course_id);
  }

  if (typeof repo.findCertificateAuditLogs !== 'function') {
    return { items: [], total: 0, page: 1, limit: 25 };
  }

  return repo.findCertificateAuditLogs(certificateId, query);
}

export async function revokeCertificate(
  certificateId,
  reason,
  adminId,
  ipAddress = null,
  actor = null
) {
  if (actor) {
    assertAdminOnlyCertificateAction(actor);
  }

  let revokeNotifPayload = null;

  const revokedResult = await runInTransaction(async (txConn) => {
    const cert = await repo.findCertificateById(certificateId, txConn, { forUpdate: true });
    if (!cert) {
      const err = new Error('Certificate not found');
      err.statusCode = 404;
      throw err;
    }

    if (cert.status === 'revoked') {
      const err = new Error('Certificate is already revoked');
      err.statusCode = 400;
      throw err;
    }

    const revoked = await repo.updateCertificateStatus(
      certificateId,
      {
        status: 'revoked',
        revoked_at: new Date(),
        revoked_by: adminId,
        revocation_reason: reason,
      },
      txConn
    );

    await repo.recordCertificateAudit(
      adminId,
      'revoked',
      certificateId,
      {
        reason,
        certificate_number: cert.certificate_number,
      },
      ipAddress,
      txConn
    );

    revokeNotifPayload = {
      event_id: `${revoked.id}_revoked`,
      certificate_id: revoked.id,
      user_id: revoked.user_id,
      course_id: revoked.course_id,
      email: cert.student_email || null,
      student_name: revoked.student_name_snapshot,
      course_name: revoked.course_name_snapshot,
      certificate_number: revoked.certificate_number,
      revoked_at: revoked.revoked_at,
    };

    return sanitizeCertificateRecord(revoked);
  });

  if (revokeNotifPayload) {
    await dispatchCertificateNotificationSafely('certificate_revoked', revokeNotifPayload);
  }

  return revokedResult;
}

export async function checkUserCourseEligibility(userId, courseId, actor = null) {
  if (actor) {
    await assertActorCanAccessCourseCertificates(actor, courseId);
  }
  return evaluateCourseCompletionEligibility(userId, courseId);
}
