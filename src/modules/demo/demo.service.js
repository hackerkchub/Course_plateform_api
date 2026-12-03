import { recordAuditLog } from '../../utils/auditLogger.js';
import { emitNotificationEvent } from '../notifications/notification.events.js';
import {
  getDbConnection,
  findCourseById,
  findDemoSettingsByCourseId,
  upsertDemoSettings,
  countDemoRequestsByIpInPastHour,
  countSlotBookings,
  findExistingActiveDemoRequest,
  createDemoRequest,
  createDemoRequestTransaction,
  findDemoRequestById,
  findDemoRequestsByUserId,
  updateDemoRequest,
  softDeleteDemoRequest,
  createActivityLog,
  getActivityLogsByRequestId,
  findFilteredDemoRequests,
  createEnrollmentFromDemo,
  findEnrollmentByUserAndCourse,
  queueNotification,
} from './demo.repository.js';

class DemoServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'DemoServiceError';
    this.statusCode = statusCode;
  }
}

const STATUS_RANK = {
  pending: 1,
  contacted: 2,
  scheduled: 3,
  completed: 4,
  cancelled: 99,
};

/**
 * Normalizes timestamps across MySQL strings, ISO strings, Date objects, and epoch numbers.
 * Returns normalized epoch milliseconds (number) or null if invalid / empty / null.
 */
export function normalizeTimestamp(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;

    // Check direct parse
    let parsed = new Date(trimmed);
    let t = parsed.getTime();
    if (Number.isFinite(t)) {
      return t;
    }

    // If string is MySQL datetime "YYYY-MM-DD HH:mm:ss", replace space with "T"
    const withT = trimmed.replace(' ', 'T');
    parsed = new Date(withT);
    t = parsed.getTime();
    if (Number.isFinite(t)) {
      return t;
    }
  }
  return null;
}

/**
 * Service: Fetch current course demo settings
 */
export async function getDemoSettings(courseId) {
  const course = await findCourseById(courseId);
  if (!course) {
    throw new DemoServiceError('Course not found', 404);
  }

  const settings = await findDemoSettingsByCourseId(courseId);
  return settings || {
    course_id: Number(courseId),
    demo_enabled: false,
    demo_request_enabled: false,
    demo_type: null,
    demo_duration_minutes: 45,
    demo_schedule: null,
    time_slots: [],
    accepting_requests: true,
    request_start_at: null,
    request_end_at: null,
    max_requests_per_slot: 10,
    allowed_demo_types: ['live', 'recorded'],
    meeting_platform: null,
    requires_approval: false,
    form_title: null,
    submit_button_text: null,
    success_message: null,
    form_fields: [],
    custom_questions: [],
    honeypot_enabled: true,
    rate_limit_per_hour: 5,
  };
}

/**
 * Service: Admin upsert course demo settings
 */
export async function saveDemoSettings(courseId, data, user, ip) {
  const course = await findCourseById(courseId);
  if (!course) {
    throw new DemoServiceError('Course not found', 404);
  }

  const oldSettings = await findDemoSettingsByCourseId(courseId);
  const updated = await upsertDemoSettings(courseId, data);

  if (user) {
    await recordAuditLog({
      actor_id: user.id,
      action: 'demo_settings.update',
      entity_type: 'course_demo_settings',
      entity_id: updated.id || Number(courseId),
      old_value: oldSettings,
      new_value: updated,
      ip_address: ip,
    });
  }

  return updated;
}

/**
 * Service: Submit a demo request as student
 * Follows exact backend checks sequence mandated by Section 13.2
 */
export async function submitDemoRequest(courseId, data, user, ip) {
  // 1. Course exists and is published
  const course = await findCourseById(courseId);
  if (!course || course.status !== 'published' || course.deleted_at) {
    throw new DemoServiceError('Course not found or is not currently published', 400);
  }

  // 2. Demo settings check (demo_enabled & demo_request_enabled)
  const settings = await findDemoSettingsByCourseId(courseId);
  if (!settings || !settings.demo_enabled || !settings.demo_request_enabled) {
    throw new DemoServiceError('Demo requests are not currently enabled for this course', 400);
  }

  // 3. Accepting requests flag check
  if (!settings.accepting_requests) {
    throw new DemoServiceError('We are not currently accepting demo requests for this course', 400);
  }

  // 3b. Allowed demo types check
  if (settings.allowed_demo_types && Array.isArray(settings.allowed_demo_types) && settings.allowed_demo_types.length > 0) {
    if (!settings.allowed_demo_types.includes(data.preferred_demo_type)) {
      throw new DemoServiceError(`The demo type '${data.preferred_demo_type}' is not supported for this course`, 400);
    }
  }

  // 4. Request date range check
  const now = new Date();
  if (settings.request_start_at && now < new Date(settings.request_start_at)) {
    throw new DemoServiceError('Demo requests have not opened yet for this course', 400);
  }
  if (settings.request_end_at && now > new Date(settings.request_end_at)) {
    throw new DemoServiceError('Demo requests are closed for this course', 400);
  }

  // 5. Slot capacity check
  if (data.preferred_date && data.preferred_time) {
    const bookedCount = await countSlotBookings(courseId, data.preferred_date, data.preferred_time);
    if (bookedCount >= settings.max_requests_per_slot) {
      throw new DemoServiceError('Selected time slot is fully booked. Please choose another date or time', 400);
    }
  }

  // 6. Honeypot bot submission prevention
  if (settings.honeypot_enabled && data.honeypot) {
    throw new DemoServiceError('Bot submission detected', 400);
  }

  // 7. IP rate limiting (default 5 requests per hour)
  const ipCount = await countDemoRequestsByIpInPastHour(ip);
  if (ipCount >= settings.rate_limit_per_hour) {
    throw new DemoServiceError('Rate limit exceeded: Too many demo requests submitted from this IP. Please try again later', 429);
  }

  // 8. Consent verification
  if (data.consent !== true) {
    throw new DemoServiceError('Consent is required to submit a demo request', 400);
  }

  // 9. Duplicate check (same user or phone for same course in pending/contacted/scheduled)
  const activeDuplicate = await findExistingActiveDemoRequest(courseId, user.id, data.phone);
  if (activeDuplicate) {
    throw new DemoServiceError('You already have an active demo request for this course', 409);
  }

  // Generate reference number: DEMO-YYYY-XXXX (with 4-6 digits to ensure uniqueness)
  const year = new Date().getFullYear();
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  const referenceNo = `DEMO-${year}-${randomPart}`;

  // Execute atomic transactional save (request + activity log + counter increment)
  try {
    const result = await createDemoRequestTransaction({
      requestData: {
        ...data,
        reference_no: referenceNo,
        course_id: Number(courseId),
        user_id: user.id,
        ip_address: ip,
      },
      activityLogData: {
        action: 'submitted',
        old_status: null,
        new_status: 'pending',
        note: 'Demo request submitted by student',
        performed_by: user.id,
      },
    });

    const isLiveBooking = data.preferred_demo_type === 'live' && Boolean(data.preferred_date);
    const resolvedUserId = user?.email ? (user.email === data.email ? user.id : null) : (user?.id || null);

    if (isLiveBooking) {
      await emitNotificationEvent('demo_booking_created', {
        demo_id: result.id,
        reference_no: referenceNo,
        course_id: Number(courseId),
        user_id: resolvedUserId,
        student_name: data.student_name,
        student_email: data.email,
        student_phone: data.phone,
        demo_date: data.preferred_date || data.demo_date,
        demo_time: data.preferred_time || data.demo_time || 'TBD',
        course_name: course.course_name,
        assigned_to: result.assigned_to || null,
        submitted_at: new Date().toISOString(),
      }).catch(err => console.error('[Notification Event Error] demo_booking_created:', err.message));
    } else {
      await emitNotificationEvent('course_inquiry_received', {
        inquiry_id: result.id,
        event_id: result.id,
        demo_id: result.id,
        reference_no: referenceNo,
        course_id: Number(courseId),
        user_id: resolvedUserId,
        name: data.student_name,
        student_name: data.student_name,
        email: data.email,
        student_email: data.email,
        phone: data.phone,
        student_phone: data.phone,
        course_name: course.course_name,
        assigned_to: result.assigned_to || null,
        submitted_at: new Date().toISOString(),
        message: data.message || 'Course inquiry / recorded demo interest',
      }).catch(err => console.error('[Notification Event Error] course_inquiry_received:', err.message));
    }

    return result;
  } catch (err) {
    if (err.statusCode) {
      throw new DemoServiceError(err.message, err.statusCode);
    }
    throw err;
  }
}

/**
 * Service: Get demo requests for authenticated student
 */
export async function getStudentDemoRequests(userId) {
  return findDemoRequestsByUserId(userId);
}

/**
 * Service: Student cancel their own demo request
 */
export async function cancelStudentDemoRequest(userId, requestId) {
  const request = await findDemoRequestById(requestId);
  if (!request || request.user_id !== userId) {
    throw new DemoServiceError('Demo request not found', 404);
  }

  if (request.status !== 'pending' && request.status !== 'contacted') {
    throw new DemoServiceError('Only pending or contacted demo requests can be cancelled', 400);
  }

  await updateDemoRequest(requestId, { status: 'cancelled' });

  await createActivityLog({
    demoRequestId: requestId,
    action: 'cancelled_by_student',
    oldStatus: request.status,
    newStatus: 'cancelled',
    note: 'Cancelled by student',
    performedBy: userId,
  });

  emitNotificationEvent('demo_booking_cancelled', {
    demo_id: requestId,
    course_id: request.course_id,
    user_id: userId,
    student_name: request.student_name,
    student_email: request.student_email || request.email,
    student_phone: request.student_phone || request.phone,
    course_name: request.course_name,
    reason: 'Cancelled by student',
  }).catch(err => console.error('[Notification Event Error] demo_booking_cancelled:', err.message));

  return true;
}

/**
 * Service: Admin / Counsellor filtered leads list
 */
export async function getAdminDemoRequests(filters = {}) {
  return findFilteredDemoRequests(filters);
}

/**
 * Service: Admin / Counsellor single lead detail with activity history
 */
export async function getAdminDemoRequestDetails(requestId) {
  const request = await findDemoRequestById(requestId);
  if (!request) {
    throw new DemoServiceError('Demo request not found', 404);
  }

  const activityLogs = await getActivityLogsByRequestId(requestId);
  return {
    ...request,
    activity_history: activityLogs,
  };
}

/**
 * Service: Admin / Counsellor update demo request (Transactional)
 */
export async function updateAdminDemoRequest(requestId, data, user, ip, options = {}) {
  const getConn = options.getConnection || getDbConnection;
  const connection = options.connection || await getConn();
  const shouldManageConnection = !options.connection;
  let inTransaction = false;

  try {
    if (shouldManageConnection) {
      await connection.beginTransaction();
      inTransaction = true;
    }

    const fetchLead = options.findDemoRequestById || findDemoRequestById;
    const current = await fetchLead(requestId, connection);
    if (!current) {
      throw new DemoServiceError('Demo request not found', 404);
    }

    // Check role authorization on assignment
    if (data.assigned_to !== undefined && data.assigned_to !== current.assigned_to) {
      if (user.role === 'counsellor') {
        // Counsellor can only accept an unassigned lead for themselves
        if (data.assigned_to !== user.id) {
          throw new DemoServiceError('Counsellors cannot assign leads to other users', 403);
        }
        if (current.assigned_to && current.assigned_to !== user.id) {
          throw new DemoServiceError('Only administrators can reassign leads assigned to other counsellors', 403);
        }
      } else if (user.role !== 'admin' && user.role !== 'super_admin') {
        throw new DemoServiceError('Unauthorized to assign leads', 403);
      }
    }

    // Shared-Pool Ownership Policy:
    // 1. Counsellors may manage unassigned leads (collaborative shared pool).
    // 2. Counsellors may manage leads assigned to themselves.
    // 3. Counsellors may NOT manage leads assigned to another counsellor (IDOR protection).
    if (user.role === 'counsellor') {
      if (current.assigned_to && current.assigned_to !== user.id) {
        throw new DemoServiceError('You cannot manage a lead assigned to another counsellor', 403);
      }
    }

    // Status transition validation
    if (data.status && data.status !== current.status) {
      const oldRank = STATUS_RANK[current.status] || 0;
      const newRank = STATUS_RANK[data.status] || 0;

      // Rule: Reverting status backward is restricted to admin/super_admin
      const isRevert = newRank < oldRank && data.status !== 'cancelled';
      if (isRevert && user.role !== 'admin' && user.role !== 'super_admin') {
        throw new DemoServiceError('Only administrators can revert demo request status', 403);
      }

      // Rule: scheduled status requires scheduled_at
      if (data.status === 'scheduled' && !data.scheduled_at && !current.scheduled_at) {
        throw new DemoServiceError('scheduled_at is required when status is scheduled', 400);
      }
    }

    const doUpdate = options.updateDemoRequest || updateDemoRequest;
    const updated = await doUpdate(requestId, data, connection);

    // Activity log entries: separate distinct events for assignment and status
    const assignmentChanged = data.assigned_to !== undefined && data.assigned_to !== current.assigned_to;
    const statusChanged = data.status && data.status !== current.status;
    const doCreateActivityLog = options.createActivityLog || createActivityLog;

    // 1. Record distinct assignment / reassignment / unassignment activity
    if (assignmentChanged) {
      const isUnassign = data.assigned_to === null;
      const action = isUnassign ? 'lead_unassigned' : 'lead_assigned';
      let note;
      if (isUnassign) {
        note = current.assigned_to
          ? `Lead unassigned from user #${current.assigned_to} by ${user.role}`
          : `Lead unassigned by ${user.role}`;
      } else {
        note = current.assigned_to
          ? `Lead reassigned from user #${current.assigned_to} to user #${data.assigned_to} by ${user.role}`
          : `Lead assigned to user #${data.assigned_to} by ${user.role}`;
      }

      await doCreateActivityLog({
        demoRequestId: requestId,
        action,
        oldStatus: current.status,
        newStatus: current.status,
        note,
        performedBy: user.id,
        connection,
      });
    }

    // 2. Record distinct status transition activity
    if (statusChanged) {
      const note = data.admin_notes || `Status updated from ${current.status} to ${updated.status} by ${user.role}`;
      await doCreateActivityLog({
        demoRequestId: requestId,
        action: 'status_updated',
        oldStatus: current.status,
        newStatus: updated.status,
        note,
        performedBy: user.id,
        connection,
      });
    }

    // 3. Record general update activity when neither assignment nor status changed
    if (!assignmentChanged && !statusChanged) {
      const otherFields = ['scheduled_at', 'meeting_link', 'follow_up_at', 'admin_notes', 'attended'];
      const hasOtherChanges = otherFields.some((key) => {
        if (data[key] === undefined) return false;
        if (key === 'scheduled_at' || key === 'follow_up_at') {
          return normalizeTimestamp(data[key]) !== normalizeTimestamp(current[key]);
        }
        return data[key] !== current[key];
      });

      if (hasOtherChanges) {
        await doCreateActivityLog({
          demoRequestId: requestId,
          action: 'updated',
          oldStatus: current.status,
          newStatus: updated.status,
          note: data.admin_notes || `Demo request updated by ${user.role}`,
          performedBy: user.id,
          connection,
        });
      }
    }

    // 4. Record staff audit snapshot in audit_logs on same transaction connection
    const doRecordAuditLog = options.recordAuditLog || recordAuditLog;
    await doRecordAuditLog({
      actor_id: user.id,
      action: 'demo_request.update',
      entity_type: 'demo_request',
      entity_id: requestId,
      old_value: current,
      new_value: updated,
      ip_address: ip,
      connection,
    });

    // 5. Commit transaction atomically
    if (shouldManageConnection && inTransaction) {
      await connection.commit();
      inTransaction = false;
    }

    // 6. Post-commit notifications (executed outside transaction)
    const isCancelled = updated.status === 'cancelled' && current.status !== 'cancelled';
    const isCompleted = updated.status === 'completed' && current.status !== 'completed';
    const prevScheduleTime = normalizeTimestamp(current.scheduled_at);
    const newScheduleTime = normalizeTimestamp(data.scheduled_at);
    const hadPreviousSchedule = prevScheduleTime !== null;
    const hasNewSchedule = newScheduleTime !== null;
    const scheduleChanged = hasNewSchedule && (!hadPreviousSchedule || newScheduleTime !== prevScheduleTime);

    if (assignmentChanged && updated.assigned_to) {
      await emitNotificationEvent('demo_request_assigned', {
        demo_id: requestId,
        reference_no: current.reference_no,
        course_id: current.course_id,
        user_id: current.user_id,
        student_name: current.student_name,
        student_email: current.student_email || current.email,
        student_phone: current.student_phone || current.phone,
        course_name: current.course_name,
        assigned_to: updated.assigned_to,
      }).catch(err => console.error('[Notification Event Error] demo_request_assigned:', err.message));
    }

    if (isCancelled) {
      await emitNotificationEvent('demo_booking_cancelled', {
        demo_id: requestId,
        reference_no: current.reference_no,
        course_id: current.course_id,
        user_id: current.user_id,
        student_name: current.student_name,
        student_email: current.student_email || current.email,
        student_phone: current.student_phone || current.phone,
        course_name: current.course_name,
        assigned_to: updated.assigned_to,
        reason: data.admin_notes || 'Cancelled by administrator',
      }).catch(err => console.error('[Notification Event Error] demo_booking_cancelled:', err.message));
    } else if (isCompleted) {
      await emitNotificationEvent('demo_completed', {
        demo_id: requestId,
        reference_no: current.reference_no,
        course_id: current.course_id,
        user_id: current.user_id,
        student_name: current.student_name,
        student_email: current.student_email || current.email,
        student_phone: current.student_phone || current.phone,
        course_name: current.course_name,
        assigned_to: updated.assigned_to,
      }).catch(err => console.error('[Notification Event Error] demo_completed:', err.message));
    } else if (scheduleChanged) {
      if (!hadPreviousSchedule) {
        // Initial scheduling: scheduled_at was previously null and is now assigned
        await emitNotificationEvent('demo_scheduled', {
          demo_id: requestId,
          reference_no: current.reference_no,
          course_id: current.course_id,
          user_id: current.user_id,
          student_name: current.student_name,
          student_email: current.student_email || current.email,
          student_phone: current.student_phone || current.phone,
          course_name: current.course_name,
          demo_date: data.scheduled_at,
          demo_time: data.scheduled_at,
          meeting_link: updated.meeting_link || data.meeting_link || null,
          assigned_to: updated.assigned_to,
        }).catch(err => console.error('[Notification Event Error] demo_scheduled:', err.message));
      } else {
        // Rescheduling: scheduled_at already existed and has changed to a new slot
        await emitNotificationEvent('demo_booking_rescheduled', {
          demo_id: requestId,
          reference_no: current.reference_no,
          course_id: current.course_id,
          user_id: current.user_id,
          student_name: current.student_name,
          student_email: current.student_email || current.email,
          student_phone: current.student_phone || current.phone,
          course_name: current.course_name,
          demo_date: data.scheduled_at,
          demo_time: data.scheduled_at,
          meeting_link: updated.meeting_link || data.meeting_link || null,
          assigned_to: updated.assigned_to,
        }).catch(err => console.error('[Notification Event Error] demo_booking_rescheduled:', err.message));
      }
    } else if (statusChanged) {
      await emitNotificationEvent('demo_status_changed', {
        demo_id: requestId,
        reference_no: current.reference_no,
        course_id: current.course_id,
        user_id: current.user_id,
        student_name: current.student_name,
        student_email: current.student_email || current.email,
        student_phone: current.student_phone || current.phone,
        course_name: current.course_name,
        old_status: current.status,
        new_status: updated.status,
        assigned_to: updated.assigned_to,
      }).catch(err => console.error('[Notification Event Error] demo_status_changed:', err.message));
    }

    return updated;
  } catch (error) {
    if (shouldManageConnection && inTransaction) {
      try {
        await connection.rollback();
      } catch (rbError) {
        console.error('[Transaction Rollback Error]:', rbError.message);
      }
    }
    throw error;
  } finally {
    if (shouldManageConnection) {
      try {
        connection.release();
      } catch (relError) {
        console.error('[Connection Release Error]:', relError.message);
      }
    }
  }
}

/**
 * Service: Admin / Counsellor bulk update demo requests
 */
export async function bulkUpdateAdminDemoRequests({ ids, status, assigned_to, admin_notes }, user, ip) {
  let updatedCount = 0;

  for (const id of ids) {
    const current = await findDemoRequestById(id);
    if (!current) continue;

    // Role-based restrictions for bulk updates
    if (user.role === 'counsellor') {
      if (current.assigned_to && current.assigned_to !== user.id) {
        continue; // Cannot bulk-update another counsellor's leads
      }
      if (assigned_to !== undefined && assigned_to !== user.id) {
        continue; // Counsellors cannot assign leads to others
      }
    }

    if (status && status !== current.status) {
      const oldRank = STATUS_RANK[current.status] || 0;
      const newRank = STATUS_RANK[status] || 0;
      if (newRank < oldRank && status !== 'cancelled' && user.role !== 'admin' && user.role !== 'super_admin') {
        continue;
      }
    }

    const payload = {};
    if (status) payload.status = status;
    if (assigned_to !== undefined) payload.assigned_to = assigned_to;
    if (admin_notes) payload.admin_notes = admin_notes;

    await updateDemoRequest(id, payload);

    await createActivityLog({
      demoRequestId: id,
      action: 'bulk_updated',
      oldStatus: current.status,
      newStatus: status || current.status,
      note: admin_notes || 'Bulk update by staff',
      performedBy: user.id,
    });

    updatedCount++;
  }

  await recordAuditLog({
    actor_id: user.id,
    action: 'demo_request.bulk_update',
    entity_type: 'demo_request',
    entity_id: 0,
    old_value: null,
    new_value: { ids, status, assigned_to, updatedCount },
    ip_address: ip,
  });

  return { updated_count: updatedCount };
}

/**
 * Service: Admin / Counsellor add follow-up note
 */
export async function addAdminDemoNote(requestId, noteText, user, ip) {
  const current = await findDemoRequestById(requestId);
  if (!current) {
    throw new DemoServiceError('Demo request not found', 404);
  }

  // Counsellors cannot add notes to leads assigned to another counsellor
  if (user.role === 'counsellor' && current.assigned_to && current.assigned_to !== user.id) {
    throw new DemoServiceError('You cannot add notes to a lead assigned to another counsellor', 403);
  }

  const timestampStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const appendedNotes = current.admin_notes
    ? `${current.admin_notes}\n[${timestampStr}] ${noteText}`
    : `[${timestampStr}] ${noteText}`;

  await updateDemoRequest(requestId, { admin_notes: appendedNotes });

  await createActivityLog({
    demoRequestId: requestId,
    action: 'note_added',
    oldStatus: current.status,
    newStatus: current.status,
    note: noteText,
    performedBy: user.id,
  });

  return findDemoRequestById(requestId);
}

/**
 * Service: Admin convert demo request to enrollment
 */
export async function convertAdminDemoRequest(requestId, { batch_id = null, access_expires_at = null }, user, ip) {
  const current = await findDemoRequestById(requestId);
  if (!current) {
    throw new DemoServiceError('Demo request not found', 404);
  }

  if (current.converted_to_enrollment) {
    throw new DemoServiceError('Demo request is already converted to an enrollment', 400);
  }

  const existingEnrollment = await findEnrollmentByUserAndCourse(current.user_id, current.course_id);
  if (existingEnrollment) {
    throw new DemoServiceError('Student is already enrolled in this course', 400);
  }

  let enrollmentId;
  try {
    enrollmentId = await createEnrollmentFromDemo(
      requestId,
      current.course_id,
      current.user_id,
      batch_id,
      access_expires_at
    );
  } catch (err) {
    if (err.statusCode) {
      throw new DemoServiceError(err.message, err.statusCode);
    }
    throw err;
  }

  await createActivityLog({
    demoRequestId: requestId,
    action: 'converted_to_enrollment',
    oldStatus: current.status,
    newStatus: 'completed',
    note: `Converted to enrollment ID ${enrollmentId}`,
    performedBy: user.id,
  });

  await recordAuditLog({
    actor_id: user.id,
    action: 'demo_request.convert',
    entity_type: 'demo_request',
    entity_id: requestId,
    old_value: { converted_to_enrollment: false },
    new_value: { converted_to_enrollment: true, enrollment_id: enrollmentId },
    ip_address: ip,
  });

  emitNotificationEvent('course_booking_created', {
    booking_id: enrollmentId,
    course_id: current.course_id,
    user_id: current.user_id,
    student_name: current.student_name,
    email: current.student_email || current.email || null,
    phone: current.student_phone || current.phone || null,
    course_name: current.course_name,
    batch_name: batch_id ? `Batch #${batch_id}` : null,
    assigned_to: current.assigned_to || null,
  }).catch(err => console.error('[Notification Event Error] course_booking_created (demo_convert):', err.message));

  return { enrollment_id: enrollmentId };
}

/**
 * Neutralizes dangerous characters at the start of a CSV cell to prevent CSV formula injection (CWE-1236)
 */
function escapeCsvValue(val) {
  if (val === null || val === undefined) return '""';
  let str = String(val);
  // Neutralize CSV formula injection characters: =, +, -, @, tab, CR
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Service: Admin export demo requests to CSV
 */
export async function exportAdminDemoRequestsToCsv(filters = {}) {
  const result = await findFilteredDemoRequests({ ...filters, limit: 10000 });
  const rows = result.requests;

  const headers = [
    'ID', 'Reference No', 'Course ID', 'Course Name', 'Student Name',
    'Email', 'Phone', 'City', 'Qualification', 'Experience',
    'Demo Type', 'Preferred Date', 'Preferred Time', 'Status',
    'Assigned To', 'Scheduled At', 'Meeting Link', 'Attended', 'Converted', 'Created At'
  ];

  const csvRows = [headers.join(',')];

  for (const r of rows) {
    const values = [
      escapeCsvValue(r.id),
      escapeCsvValue(r.reference_no),
      escapeCsvValue(r.course_id),
      escapeCsvValue(r.course_name),
      escapeCsvValue(r.student_name),
      escapeCsvValue(r.email),
      escapeCsvValue(r.phone),
      escapeCsvValue(r.city),
      escapeCsvValue(r.current_qualification),
      escapeCsvValue(r.experience_level),
      escapeCsvValue(r.preferred_demo_type),
      escapeCsvValue(r.preferred_date),
      escapeCsvValue(r.preferred_time),
      escapeCsvValue(r.status),
      escapeCsvValue(r.assigned_to),
      escapeCsvValue(r.scheduled_at),
      escapeCsvValue(r.meeting_link),
      escapeCsvValue(r.attended !== null ? (r.attended ? 'Yes' : 'No') : ''),
      escapeCsvValue(r.converted_to_enrollment ? 'Yes' : 'No'),
      escapeCsvValue(r.created_at),
    ];
    csvRows.push(values.join(','));
  }

  const filename = `demo_requests_export_${Date.now()}.csv`;
  return {
    csv: csvRows.join('\n'),
    filename,
  };
}

/**
 * Service: Admin soft delete demo request
 */
export async function deleteAdminDemoRequest(requestId, user, ip) {
  const current = await findDemoRequestById(requestId);
  if (!current) {
    throw new DemoServiceError('Demo request not found', 404);
  }

  await softDeleteDemoRequest(requestId);

  await createActivityLog({
    demoRequestId: requestId,
    action: 'soft_deleted',
    oldStatus: current.status,
    newStatus: null,
    note: 'Demo request soft deleted by administrator',
    performedBy: user.id,
  });

  await recordAuditLog({
    actor_id: user.id,
    action: 'demo_request.delete',
    entity_type: 'demo_request',
    entity_id: requestId,
    old_value: current,
    new_value: null,
    ip_address: ip,
  });

  return true;
}

export default {
  getDemoSettings,
  saveDemoSettings,
  submitDemoRequest,
  getStudentDemoRequests,
  cancelStudentDemoRequest,
  getAdminDemoRequests,
  getAdminDemoRequestDetails,
  updateAdminDemoRequest,
  bulkUpdateAdminDemoRequests,
  addAdminDemoNote,
  convertAdminDemoRequest,
  exportAdminDemoRequestsToCsv,
  deleteAdminDemoRequest,
};
