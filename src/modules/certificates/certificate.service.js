import crypto from 'node:crypto';
import * as defaultRepo from './certificate.repository.js';
import { generateCertificatePdf } from './certificate-pdf.service.js';
import { BRAND_CONFIG, getVerificationBaseUrl } from '../../config/brand.js';

let repo = defaultRepo;

/**
 * Injection hooks for unit and mock integration testing.
 */
export function _setActiveRepo(customRepo) {
  repo = customRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

// ---------------------------------------------------------------------------
// Cryptographic Certificate Number & Token Generation
// ---------------------------------------------------------------------------

export async function generateUniqueCertificateNumber(courseId = 1) {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 5; attempt++) {
    const randomHex = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 chars
    const candidate = `GDX-${year}-${randomHex.slice(0, 4)}-${randomHex.slice(4, 8)}-${randomHex.slice(8)}`;
    const existing = await repo.findCertificateByIdentifier(candidate);
    if (!existing) {
      return candidate;
    }
  }
  // Fallback with timestamp to guarantee uniqueness
  const fallbackHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `GDX-${year}-${Date.now().toString(36).toUpperCase()}-${fallbackHex}`;
}

export function generateVerificationToken() {
  return crypto.randomBytes(24).toString('hex');
}

// ---------------------------------------------------------------------------
// Course Completion & Certificate Eligibility Engine
// ---------------------------------------------------------------------------

export async function evaluateCourseCompletionEligibility(userId, courseId) {
  // 1. Fetch enrollment
  const enrollment = await repo.getEnrollmentByUserAndCourse(userId, courseId);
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

  // 2. Count lessons progress
  const { totalLessons, completedLessons } = await repo.countCourseLessonsAndProgress(userId, courseId);
  const lessonCompletionPercentage = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 100;
  const lessonsCompleted = totalLessons === 0 || completedLessons >= totalLessons;

  // 3. Evaluate assessments progress
  const assessments = await repo.getCourseAssessmentsAndResults(userId, courseId);
  // Required assessments: final assessments and module tests (or all published assessments if course has 0 lessons)
  const requiredAssessments = assessments.filter(a => {
    if (a.assessment_type === 'final_assessment' || a.assessment_type === 'module_test') return true;
    if (totalLessons === 0) return true; // Assessments-only course
    return false;
  });

  const requiredCount = requiredAssessments.length;
  const passedCount = requiredAssessments.filter(a => a.has_passed).length;
  const assessmentsPassed = requiredCount === 0 || passedCount >= requiredCount;

  // 4. Overall completion
  const isCourseCompleted = lessonsCompleted && assessmentsPassed;

  // 5. Certificate eligibility
  const certificateEnabled = enrollment.certificate_enabled !== false;
  const isCertificateEligible = isCourseCompleted && certificateEnabled;

  // 6. Check existing certificate
  const existingCert = await repo.findCertificateByEnrollment(enrollment.enrollment_id);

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
// Course Completion Lifecycle Finalization
// ---------------------------------------------------------------------------

export async function finalizeCourseCompletion(userId, courseId, ipAddress = null) {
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
      issues.push(`Required assessments not passed (${eligibility.passed_assessments_count}/${eligibility.required_assessments_count})`);
    }
    const err = new Error(`Course completion requirements not satisfied: ${issues.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const completedAt = eligibility.completed_at ? new Date(eligibility.completed_at) : new Date();

  // Mark enrollment as completed if still active
  if (eligibility.enrollment_status === 'active') {
    await repo.markEnrollmentCompleted(eligibility.enrollment_id, completedAt);
    eligibility.enrollment_status = 'completed';
    eligibility.completed_at = completedAt.toISOString();
  }

  await repo.recordCertificateAudit(
    userId,
    'completion_finalized',
    eligibility.enrollment_id,
    {
      course_id: courseId,
      total_lessons: eligibility.total_lessons,
      passed_assessments: eligibility.passed_assessments_count,
    },
    ipAddress
  );

  // If eligible for certificate and not yet issued, issue certificate automatically
  let certificate = null;
  if (eligibility.is_certificate_eligible) {
    certificate = await issueCertificateForEnrollment({
      enrollmentId: eligibility.enrollment_id,
      userId,
      courseId,
      ipAddress,
    });
  }

  return {
    completion: eligibility,
    certificate,
  };
}

// ---------------------------------------------------------------------------
// Certificate Issuance Engine
// ---------------------------------------------------------------------------

export async function issueCertificateForEnrollment({
  enrollmentId = null,
  userId = null,
  courseId = null,
  issuedBy = null,
  ipAddress = null,
}) {
  let enrollment = null;
  if (enrollmentId) {
    enrollment = await repo.getEnrollmentWithCourseAndUser(enrollmentId);
  } else if (userId && courseId) {
    enrollment = await repo.getEnrollmentByUserAndCourse(userId, courseId);
  }

  if (!enrollment) {
    const err = new Error('Enrollment not found');
    err.statusCode = 404;
    throw err;
  }

  // Idempotency: Return existing certificate if already issued
  const existingCert = await repo.findCertificateByEnrollment(enrollment.enrollment_id);
  if (existingCert) {
    return existingCert;
  }

  // Verify completion and eligibility
  const eligibility = await evaluateCourseCompletionEligibility(enrollment.user_id, enrollment.course_id);
  if (!eligibility.is_course_completed) {
    const err = new Error('Cannot issue certificate: Course completion requirements have not been met');
    err.statusCode = 400;
    throw err;
  }

  if (!eligibility.certificate_enabled && !issuedBy) {
    const err = new Error('Certificates are not enabled for this course');
    err.statusCode = 400;
    throw err;
  }

  // Ensure enrollment is marked completed
  const completedAt = enrollment.completed_at ? new Date(enrollment.completed_at) : new Date();
  if (enrollment.enrollment_status === 'active') {
    await repo.markEnrollmentCompleted(enrollment.enrollment_id, completedAt);
  }

  const certificateNumber = await generateUniqueCertificateNumber(enrollment.course_id);
  const verificationToken = generateVerificationToken();
  const issuedAt = new Date();

  const certificate = await repo.createCertificate({
    certificate_number: certificateNumber,
    verification_token: verificationToken,
    enrollment_id: enrollment.enrollment_id,
    user_id: enrollment.user_id,
    course_id: enrollment.course_id,
    student_name_snapshot: enrollment.user_name || 'Student',
    course_name_snapshot: enrollment.course_name || 'Course',
    organization_snapshot: BRAND_CONFIG.organizationSnapshot,
    instructor_name_snapshot: enrollment.instructor_name || 'Academic Dean',
    course_completed_at: completedAt,
    issued_at: issuedAt,
    status: 'active',
    metadata: {
      issued_by_admin: issuedBy ? Number(issuedBy) : null,
      auto_issued: !issuedBy,
      total_lessons: eligibility.total_lessons,
      passed_assessments: eligibility.passed_assessments_count,
    },
  });

  await repo.recordCertificateAudit(
    issuedBy || enrollment.user_id,
    'issued',
    certificate.id,
    {
      certificate_number: certificate.certificate_number,
      user_id: enrollment.user_id,
      course_id: enrollment.course_id,
    },
    ipAddress
  );

  return certificate;
}

// ---------------------------------------------------------------------------
// Public Certificate Verification (Zero Sensitive Data Leakage)
// ---------------------------------------------------------------------------

export async function verifyCertificate(identifier, ipAddress = null) {
  if (!identifier || typeof identifier !== 'string') {
    return {
      is_valid: false,
      status: 'not_found',
      message: 'Invalid certificate identifier provided',
    };
  }

  const cert = await repo.findCertificateByIdentifier(identifier);
  if (!cert) {
    return {
      is_valid: false,
      status: 'not_found',
      message: 'Certificate not found. The certificate number or verification token is invalid.',
    };
  }

  if (cert.status === 'revoked') {
    await repo.recordCertificateAudit(null, 'public_verified_revoked', cert.id, { identifier }, ipAddress);
    return {
      is_valid: false,
      status: 'revoked',
      certificate_number: cert.certificate_number,
      student_name: cert.student_name_snapshot,
      course_name: cert.course_name_snapshot,
      revoked_at: cert.revoked_at,
      revocation_reason: cert.revocation_reason,
      message: 'This certificate has been revoked and is no longer valid.',
    };
  }

  await repo.recordCertificateAudit(null, 'public_verified_active', cert.id, { identifier }, ipAddress);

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
  return repo.findStudentCertificates(userId, filters);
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
    ...cert,
    verification_url: `${getVerificationBaseUrl()}/${cert.certificate_number}`,
  };
}

export async function getStudentEligibleCourses(userId) {
  // Find all active or completed enrollments for student
  const certificates = await repo.findStudentCertificates(userId, { limit: 100 });
  const issuedCourseIds = new Set(certificates.items.map(c => Number(c.course_id)));

  // Query enrollments from DB for user
  const dbEnrollments = await repo.findCertificates({ user_id: userId, limit: 100 });
  return {
    issued_count: certificates.total,
    certificates: certificates.items,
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

export async function downloadCertificatePdf(certificateId, userId, userRole = 'student') {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }

  const isAdmin = ['admin', 'super_admin', 'instructor'].includes(userRole);
  if (!isAdmin && Number(cert.user_id) !== Number(userId)) {
    const err = new Error('Forbidden: You do not have permission to download this certificate');
    err.statusCode = 403;
    throw err;
  }

  if (cert.status === 'revoked') {
    const err = new Error('Cannot download a revoked certificate');
    err.statusCode = 400;
    throw err;
  }

  const pdfBuffer = generateCertificatePdf(cert);
  const safeFilename = `certificate-${cert.certificate_number}.pdf`;

  return {
    buffer: pdfBuffer,
    filename: safeFilename,
    contentType: 'application/pdf',
  };
}

// ---------------------------------------------------------------------------
// Admin Certificate Management & Revocation
// ---------------------------------------------------------------------------

export async function getAdminCertificates(filters = {}) {
  return repo.findCertificates(filters);
}

export async function getAdminCertificateById(certificateId) {
  const cert = await repo.findCertificateById(certificateId);
  if (!cert) {
    const err = new Error('Certificate not found');
    err.statusCode = 404;
    throw err;
  }
  return cert;
}

export async function revokeCertificate(certificateId, reason, adminId, ipAddress = null) {
  const cert = await repo.findCertificateById(certificateId);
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

  const revoked = await repo.updateCertificateStatus(certificateId, {
    status: 'revoked',
    revoked_at: new Date(),
    revoked_by: adminId,
    revocation_reason: reason,
  });

  await repo.recordCertificateAudit(
    adminId,
    'revoked',
    certificateId,
    {
      reason,
      certificate_number: cert.certificate_number,
    },
    ipAddress
  );

  return revoked;
}

export async function checkUserCourseEligibility(userId, courseId) {
  return evaluateCourseCompletionEligibility(userId, courseId);
}
