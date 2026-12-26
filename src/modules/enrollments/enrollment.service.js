import { getPool } from '../../config/db.js';
import { recordAuditLog } from '../../utils/auditLogger.js';
import { emitNotificationEvent } from '../notifications/notification.events.js';
import { getLatestCounsellorForStudentCourse } from '../notifications/notification.repository.js';
import { syncCourseCompletionOnActivity } from '../certificates/certificate.service.js';
import {
  findCourseForEnrollment,
  findBatchForEnrollment,
  findExistingEnrollment,
  findLatestEligibilityCheck,
  executeEnrollmentTransaction,
  findStudentEnrollments,
  findEnrolledCurriculum,
  findLessonAndCourse,
  saveLessonProgress,
  findAdminEnrollments,
  findEnrollmentById,
  updateAdminEnrollment as repoUpdateAdminEnrollment,
} from './enrollment.repository.js';

export class EnrollmentServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'EnrollmentServiceError';
    this.statusCode = statusCode;
  }
}

/**
 * Service: Self-enroll student into a free course (Section 15.1, Section 18.5)
 */
export async function selfEnrollStudent(courseId, { batch_id = null } = {}, user, ip) {
  // 1. Verify course existence and status
  const course = await findCourseForEnrollment(courseId);
  if (!course || course.status !== 'published') {
    throw new EnrollmentServiceError('Course not found or is not published', 400);
  }

  // 2. Enforce course must be free for self-enrollment (Section 15.1: "Sirf free course par self enroll")
  if (!course.is_free && Number(course.price) > 0) {
    throw new EnrollmentServiceError('Self-enrollment is only permitted for free courses', 400);
  }

  // 3. Enforce enrollment date window
  const now = new Date();
  if (course.enrollment_start_at && now < new Date(course.enrollment_start_at)) {
    throw new EnrollmentServiceError('Course enrollment has not opened yet', 400);
  }
  if (course.enrollment_end_at && now > new Date(course.enrollment_end_at)) {
    throw new EnrollmentServiceError('Course enrollment window has closed', 400);
  }

  // 4. Enforce overall course enrollment limit
  if (course.enrollment_limit && Number(course.enrollment_count) >= Number(course.enrollment_limit)) {
    throw new EnrollmentServiceError('Course enrollment limit has been reached', 400);
  }

  // 5. If batch selected, validate batch eligibility and seats
  let selectedBatch = null;
  if (batch_id) {
    selectedBatch = await findBatchForEnrollment(batch_id, courseId);
    if (!selectedBatch) {
      throw new EnrollmentServiceError('Selected batch does not belong to this course', 400);
    }
    if (selectedBatch.status !== 'open') {
      throw new EnrollmentServiceError(`Cannot enroll into ${selectedBatch.status} batch`, 400);
    }
    if (selectedBatch.enrollment_deadline && now > new Date(selectedBatch.enrollment_deadline)) {
      throw new EnrollmentServiceError('Batch enrollment deadline has passed', 400);
    }
    if (Number(selectedBatch.seats_available) <= 0) {
      throw new EnrollmentServiceError('Selected batch is fully booked (0 seats available)', 409);
    }
  }

  // 6. Enforce server-side eligibility evaluation (Section 15.1: "eligibility pass (agar enabled)")
  if (course.eligibility_enabled) {
    const latestCheck = await findLatestEligibilityCheck(user.id, courseId);
    if (!latestCheck) {
      throw new EnrollmentServiceError(
        'You must complete the course eligibility assessment before enrolling',
        400
      );
    }
    if (latestCheck.result !== 'eligible') {
      throw new EnrollmentServiceError(
        'You are not eligible to enroll in this course based on your eligibility assessment',
        400
      );
    }
  }

  // 7. Duplicate enrollment check
  const existing = await findExistingEnrollment(user.id, courseId);
  if (existing) {
    throw new EnrollmentServiceError('You are already enrolled in this course', 409);
  }

  // 8. Compute access expiration from course_benefits
  let accessExpiresAt = null;
  if (!course.lifetime_access && course.access_duration_days && Number(course.access_duration_days) > 0) {
    accessExpiresAt = new Date(Date.now() + Number(course.access_duration_days) * 86400000);
  }

  // 9. Execute transaction with row locks
  const enrollmentId = await executeEnrollmentTransaction({
    userId: user.id,
    courseId: course.id,
    batchId: batch_id || null,
    enrolledBy: user.id,
    source: 'free',
    status: 'active',
    accessExpiresAt,
  });

  // 10. Audit log for self-enrollment
  await recordAuditLog({
    actor_id: user.id,
    action: 'enrollment.self_enroll',
    entity_type: 'course_enrollment',
    entity_id: enrollmentId,
    old_value: null,
    new_value: {
      user_id: user.id,
      course_id: course.id,
      batch_id: batch_id || null,
      enrollment_source: 'free',
    },
    ip_address: ip,
  });

  const assignedCounsellorId = await getLatestCounsellorForStudentCourse(user.id, course.id).catch(() => null);

  emitNotificationEvent('course_booking_created', {
    booking_id: enrollmentId,
    course_id: course.id,
    user_id: user.id,
    student_name: user.name,
    email: user.email,
    phone: user.phone,
    course_name: course.course_name,
    batch_name: selectedBatch?.batch_name || (batch_id ? `Batch #${batch_id}` : null),
    assigned_to: assignedCounsellorId,
  }).catch(err => console.error('[Notification Event Error] course_booking_created:', err.message));

  return {
    enrollment_id: enrollmentId,
    course_id: course.id,
    batch_id: batch_id || null,
    enrollment_status: 'active',
    enrolled_at: new Date().toISOString(),
    access_expires_at: accessExpiresAt ? accessExpiresAt.toISOString() : null,
  };
}

/**
 * Service: Get authenticated student's enrolled courses (Section 15.1: GET /api/me/enrollments)
 */
export async function getStudentEnrollments(user, query) {
  return findStudentEnrollments(user.id, query);
}

/**
 * Service: Get enrolled course curriculum with personal progress (Section 15.1: GET /api/me/courses/:id/curriculum)
 */
export async function getStudentCurriculum(courseId, user) {
  const result = await findEnrolledCurriculum(user.id, courseId);
  if (!result.enrolled) {
    if (result.reason === 'NOT_ENROLLED') {
      throw new EnrollmentServiceError('You are not enrolled in this course', 403);
    }
    if (result.reason === 'CANCELLED') {
      throw new EnrollmentServiceError('Your enrollment in this course has been cancelled', 403);
    }
    if (result.reason === 'EXPIRED') {
      throw new EnrollmentServiceError('Your access to this course has expired', 403);
    }
  }

  return {
    course_id: Number(courseId),
    enrollment: {
      id: Number(result.enrollment.id),
      status: result.enrollment.enrollment_status,
      access_expires_at: result.enrollment.access_expires_at,
    },
    modules: result.modules,
  };
}

/**
 * Service: Save lesson progress and auto-complete course if all lessons done (Section 15.1)
 */
export async function recordStudentProgress(lessonId, body, user) {
  const lessonInfo = await findLessonAndCourse(lessonId);
  if (!lessonInfo || !lessonInfo.is_published) {
    throw new EnrollmentServiceError('Lesson not found', 404);
  }

  const progressResult = await saveLessonProgress(user.id, lessonId, lessonInfo.course_id, body);
  if (progressResult.completed && progressResult.course_completed) {
    const syncResult = await syncCourseCompletionOnActivity({
      userId: user.id,
      courseId: lessonInfo.course_id,
    });
    if (syncResult) {
      progressResult.course_completed = Boolean(syncResult.is_course_completed);
      progressResult.certificate_issued = Boolean(syncResult.certificate);
    }
  }
  return progressResult;
}

/**
 * Service: Admin listing of enrollments (Section 15.1: GET /api/admin/enrollments)
 */
export async function getAdminEnrollments(filters, pagination) {
  return findAdminEnrollments(filters, pagination);
}

/**
 * Service: Admin manual enrollment (Section 15.1: POST /api/admin/enrollments)
 */
export async function createAdminEnrollment(data, user, ip) {
  const pool = getPool();

  // 1. Verify target user exists, is active, and is not deleted
  const [userRows] = await pool.query(
    'SELECT id, name, email, phone, role, status FROM users WHERE id = ? AND deleted_at IS NULL',
    [data.user_id]
  );
  if (userRows.length === 0) {
    throw new EnrollmentServiceError('User not found', 404);
  }
  const studentUser = userRows[0];
  if (studentUser.status !== 'active') {
    throw new EnrollmentServiceError('Cannot enroll an inactive or blocked student account', 400);
  }

  // 2. Verify course exists and not deleted
  const course = await findCourseForEnrollment(data.course_id);
  if (!course) {
    throw new EnrollmentServiceError('Course not found', 404);
  }

  // 3. Duplicate check
  const existing = await findExistingEnrollment(data.user_id, data.course_id);
  if (existing) {
    throw new EnrollmentServiceError('User is already enrolled in this course', 409);
  }

  // 4. Batch verification if provided
  let selectedBatch = null;
  if (data.batch_id) {
    selectedBatch = await findBatchForEnrollment(data.batch_id, data.course_id);
    if (!selectedBatch) {
      throw new EnrollmentServiceError('Selected batch does not belong to this course', 400);
    }
    if (selectedBatch.status !== 'open') {
      throw new EnrollmentServiceError(`Cannot enroll into ${selectedBatch.status} batch`, 400);
    }
    if (Number(selectedBatch.seats_available) <= 0) {
      throw new EnrollmentServiceError('Selected batch is fully booked (0 seats available)', 409);
    }
  }

  // 5. Compute default access expiration if not manually provided
  let accessExpiresAt = data.access_expires_at ? new Date(data.access_expires_at) : null;
  if (!data.access_expires_at && !course.lifetime_access && course.access_duration_days) {
    accessExpiresAt = new Date(Date.now() + Number(course.access_duration_days) * 86400000);
  }

  // 6. Execute enrollment transaction
  const enrollmentId = await executeEnrollmentTransaction({
    userId: data.user_id,
    courseId: data.course_id,
    batchId: data.batch_id || null,
    enrolledBy: user.id,
    source: 'admin_manual',
    status: 'active',
    accessExpiresAt,
    notes: data.notes || null,
  });

  // 7. Audit log for administrative creation
  await recordAuditLog({
    actor_id: user.id,
    action: 'enrollment.admin_create',
    entity_type: 'course_enrollment',
    entity_id: enrollmentId,
    old_value: null,
    new_value: {
      user_id: data.user_id,
      course_id: data.course_id,
      batch_id: data.batch_id || null,
      source: 'admin_manual',
      notes: data.notes || null,
    },
    ip_address: ip,
  });

  // Emit notification using authoritative student details and optional counsellor routing
  const assignedCounsellorId = await getLatestCounsellorForStudentCourse(data.user_id, data.course_id).catch(() => null);

  await emitNotificationEvent('course_booking_created', {
    booking_id: enrollmentId,
    course_id: data.course_id,
    user_id: data.user_id,
    student_name: studentUser.name || `Student #${data.user_id}`,
    email: studentUser.email || null,
    phone: studentUser.phone || null,
    course_name: course.course_name,
    batch_name: selectedBatch?.batch_name || (data.batch_id ? `Batch #${data.batch_id}` : null),
    assigned_to: assignedCounsellorId,
  }).catch(err => console.error('[Notification Event Error] course_booking_created (admin):', err.message));

  return findEnrollmentById(enrollmentId);
}

/**
 * Service: Admin update enrollment status, batch, or access (Section 15.1: PATCH /api/admin/enrollments/:id)
 */
export async function updateAdminEnrollment(id, updates, user, ip) {
  const current = await findEnrollmentById(id);
  if (!current) {
    throw new EnrollmentServiceError('Enrollment not found', 404);
  }

  let updated;
  try {
    updated = await repoUpdateAdminEnrollment(id, updates);
  } catch (err) {
    if (err.statusCode) {
      throw new EnrollmentServiceError(err.message, err.statusCode);
    }
    throw err;
  }

  await recordAuditLog({
    actor_id: user.id,
    action: 'enrollment.admin_update',
    entity_type: 'course_enrollment',
    entity_id: id,
    old_value: current,
    new_value: updates,
    ip_address: ip,
  });

  const nextStatus = updated?.enrollment_status || updates.enrollment_status || updates.status;
  const statusChanged = Boolean(nextStatus && nextStatus !== current.enrollment_status);
  const isCancelled = nextStatus === 'cancelled' && current.enrollment_status !== 'cancelled';

  if (statusChanged) {
    const pool = getPool();
    const [userRows] = await pool.query('SELECT id, name, email, phone FROM users WHERE id = ?', [current.user_id]);
    const studentUser = userRows[0] || {};
    const assignedCounsellorId = await getLatestCounsellorForStudentCourse(current.user_id, current.course_id).catch(() => null);

    const commonPayload = {
      booking_id: id,
      course_id: current.course_id,
      user_id: current.user_id,
      student_name: studentUser.name || current.user_name || 'Learner',
      email: studentUser.email || current.user_email || null,
      phone: studentUser.phone || current.user_phone || null,
      course_name: current.course_name,
      batch_name: updated?.batch_name || current.batch_name || null,
      assigned_to: assignedCounsellorId,
      old_status: current.enrollment_status,
      new_status: nextStatus,
      reason: updates.notes || null,
    };

    if (isCancelled) {
      await emitNotificationEvent('course_booking_cancelled', {
        ...commonPayload,
        reason: updates.notes || 'Cancelled by administrator',
      }).catch(err => console.error('[Notification Event Error] course_booking_cancelled:', err.message));
    } else {
      await emitNotificationEvent('enrollment_status_changed', commonPayload)
        .catch(err => console.error('[Notification Event Error] enrollment_status_changed:', err.message));
    }
  }

  return updated;
}
