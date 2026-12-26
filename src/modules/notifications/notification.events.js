import repo from './notification.repository.js';
import { env } from '../../config/env.js';
import { BRAND_CONFIG, getEmailLogoUrl } from '../../config/brand.js';
import { getCourseSiteUrl } from '../../utils/urlHelper.js';

const BRAND_NAME = BRAND_CONFIG.name;

function wrapBrandedEmailHtml(bodyHtml) {
  const logoUrl = escapeHtml(getEmailLogoUrl());
  const siteUrl = escapeHtml(getBaseSiteUrl());
  return `
    <div style="background-color:#f8fafc;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">
      <div style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <div style="height:5px;background:linear-gradient(90deg,#1B366D 0%,#F08020 100%);"></div>
        <div style="padding:18px 24px;border-bottom:1px solid #f1f5f9;background-color:#ffffff;">
          <a href="${siteUrl}" style="text-decoration:none;color:#1B366D;display:inline-block;">
            <img src="${logoUrl}" alt="${escapeHtml(BRAND_CONFIG.name)} — ${escapeHtml(BRAND_CONFIG.tagline)}" width="180" style="display:block;max-width:180px;height:auto;border:0;" />
          </a>
        </div>
        <div style="padding:24px;color:#1e293b;line-height:1.6;">
          ${bodyHtml}
        </div>
        <div style="padding:14px 24px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
          <strong>${escapeHtml(BRAND_CONFIG.name)}</strong> &bull; ${escapeHtml(BRAND_CONFIG.tagline)}
        </div>
      </div>
    </div>
  `.trim();
}

const DEFAULT_EVENT_SETTINGS = {
  student_registered: {
    event_type: 'student_registered',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 1,
    notify_instructor: 0,
    notify_student: 1,
  },
  contact_inquiry_assigned: {
    event_type: 'contact_inquiry_assigned',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 1,
    notify_instructor: 0,
    notify_student: 0,
  },
  contact_status_changed: {
    event_type: 'contact_status_changed',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 1,
    notify_instructor: 0,
    notify_student: 0,
  },
  demo_request_assigned: {
    event_type: 'demo_request_assigned',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 1,
    notify_instructor: 1,
    notify_student: 0,
  },
  demo_status_changed: {
    event_type: 'demo_status_changed',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 1,
    notify_instructor: 1,
    notify_student: 0,
  },
  enrollment_status_changed: {
    event_type: 'enrollment_status_changed',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 1,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 1,
    notify_instructor: 1,
    notify_student: 1,
  },
  admin_account_created: {
    event_type: 'admin_account_created',
    email_enabled: 0,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 0,
    notify_instructor: 0,
    notify_student: 0,
  },
  admin_invitation_sent: {
    event_type: 'admin_invitation_sent',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 0,
    notify_super_admin: 0,
    notify_counsellor: 0,
    notify_instructor: 0,
    notify_student: 0,
  },
  certificate_issued: {
    event_type: 'certificate_issued',
    email_enabled: 1,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 0,
    notify_counsellor: 0,
    notify_instructor: 0,
    notify_student: 1,
  },
  certificate_revoked: {
    event_type: 'certificate_revoked',
    email_enabled: 0,
    sms_enabled: 0,
    whatsapp_enabled: 0,
    inapp_enabled: 1,
    notify_super_admin: 1,
    notify_counsellor: 0,
    notify_instructor: 0,
    notify_student: 0,
  },
};

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getBaseSiteUrl() {
  return getCourseSiteUrl();
}

function buildAdminLink(relativePath) {
  const cleanPath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${getBaseSiteUrl()}${cleanPath}`;
}

function formatTimestamp(ts) {
  if (!ts) return new Date().toISOString();
  const d = new Date(ts);
  return isNaN(d.getTime()) ? String(ts) : d.toISOString();
}

/**
 * Resolve role-based notification settings row (with safe alias and default fallbacks).
 */
async function resolveEventSetting(eventType) {
  let setting = await repo.getSettingByEventType(eventType);
  if (setting) return setting;

  if (eventType === 'demo_scheduled' || eventType === 'demo_booking_scheduled' || eventType === 'demo_completed') {
    setting = await repo.getSettingByEventType('demo_booking_created');
    if (setting) return setting;
  }

  return DEFAULT_EVENT_SETTINGS[eventType] || null;
}

/**
 * Format rich HTML email, plain-text fallback, SMS message, and WhatsApp template metadata.
 */
function buildNotificationPayload(eventType, eventData = {}, recipientType = 'super_admin') {
  const brand = BRAND_NAME;
  const isStaffRecipient = recipientType !== 'student';
  let title = '';
  let subject = '';
  let html = '';
  let text = '';
  let smsText = '';
  let templateName = null;

  const submittedAt = formatTimestamp(eventData.submitted_at || eventData.created_at);

  switch (eventType) {
    case 'contact_query_received': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/contacts');
      title = `New Contact Inquiry: ${eventData.subject || 'General Inquiry'}`;
      subject = `[New Contact Query] ${eventData.subject || 'Inquiry'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #2563eb;">New Contact Inquiry Received</h2>
          <p><strong>Reference ID:</strong> #${escapeHtml(eventData.contact_id || 'N/A')}</p>
          <p><strong>Name:</strong> ${escapeHtml(eventData.name || 'N/A')}</p>
          <p><strong>Email:</strong> ${escapeHtml(eventData.email || 'N/A')}</p>
          <p><strong>Phone:</strong> ${escapeHtml(eventData.phone || 'N/A')}</p>
          ${eventData.course_name ? `<p><strong>Course:</strong> ${escapeHtml(eventData.course_name)}</p>` : ''}
          <p><strong>Subject:</strong> ${escapeHtml(eventData.subject || 'N/A')}</p>
          <p><strong>Submitted At:</strong> ${escapeHtml(submittedAt)}</p>
          <blockquote style="background: #f8fafc; padding: 12px; border-left: 4px solid #2563eb;">
            ${escapeHtml(eventData.message || '')}
          </blockquote>
          ${isStaffRecipient ? `<p><a href="${escapeHtml(adminUrl)}">Open Contact Inquiries Desk</a></p>` : ''}
          <p style="font-size: 12px; color: #64748b;">Sent via ${brand}</p>
        </div>
      `;
      text = `New Contact Inquiry (#${eventData.contact_id || 'N/A'}):\nName: ${eventData.name}\nEmail: ${eventData.email}\nPhone: ${eventData.phone || 'N/A'}\nSubject: ${eventData.subject}\nSubmitted: ${submittedAt}\n\nMessage:\n${eventData.message}${isStaffRecipient ? `\n\nAdmin Panel: ${adminUrl}` : ''}`;
      smsText = `New contact inquiry #${eventData.contact_id || ''} from ${eventData.name || 'Visitor'} (${eventData.phone || eventData.email || ''}): ${eventData.subject || 'Inquiry'}`.trim();
      templateName = 'contact_query_alert';
      break;
    }

    case 'contact_inquiry_assigned': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/contacts');
      title = `Contact Inquiry Assigned (#${eventData.contact_id || ''})`;
      subject = `[Contact Assigned] #${eventData.contact_id || ''} ${eventData.subject || 'Inquiry'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #0d9488;">Contact Inquiry Assigned</h2>
          <p><strong>Inquiry ID:</strong> #${escapeHtml(eventData.contact_id || 'N/A')}</p>
          <p><strong>Applicant:</strong> ${escapeHtml(eventData.name || 'N/A')} (${escapeHtml(eventData.email || 'N/A')}, ${escapeHtml(eventData.phone || 'N/A')})</p>
          <p><strong>Subject:</strong> ${escapeHtml(eventData.subject || 'N/A')}</p>
          <p><strong>Assigned To User ID:</strong> ${escapeHtml(eventData.assigned_to || 'Unassigned')}</p>
          <p><a href="${escapeHtml(adminUrl)}">Review in Contact Desk</a></p>
          <p style="font-size: 12px; color: #64748b;">Sent via ${brand}</p>
        </div>
      `;
      text = `Contact inquiry #${eventData.contact_id} (${eventData.subject}) has been assigned to counsellor user #${eventData.assigned_to}.\nApplicant: ${eventData.name} (${eventData.email} / ${eventData.phone || 'N/A'})\nAdmin: ${adminUrl}`;
      smsText = `Contact #${eventData.contact_id} assigned to you (${eventData.name || 'Visitor'} - ${eventData.phone || 'N/A'}).`;
      templateName = 'contact_query_alert';
      break;
    }

    case 'contact_status_changed': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/contacts');
      const newStatus = eventData.new_status || eventData.status || 'updated';
      title = `Contact Status Updated: ${newStatus}`;
      subject = `[Contact Status] #${eventData.contact_id || ''} is now ${newStatus}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #2563eb;">Contact Inquiry Status Updated</h2>
          <p><strong>Inquiry ID:</strong> #${escapeHtml(eventData.contact_id || 'N/A')}</p>
          <p><strong>Applicant:</strong> ${escapeHtml(eventData.name || 'N/A')} (${escapeHtml(eventData.email || 'N/A')})</p>
          <p><strong>Status Transition:</strong> ${escapeHtml(eventData.old_status || 'unknown')} &rarr; <strong>${escapeHtml(newStatus)}</strong></p>
          ${eventData.admin_notes ? `<p><strong>Notes:</strong> ${escapeHtml(eventData.admin_notes)}</p>` : ''}
          <p><a href="${escapeHtml(adminUrl)}">View Contact Inquiries</a></p>
        </div>
      `;
      text = `Contact inquiry #${eventData.contact_id} status changed from ${eventData.old_status || 'unknown'} to ${newStatus}.\nAdmin: ${adminUrl}`;
      smsText = `Contact #${eventData.contact_id} status updated to ${newStatus}.`;
      templateName = 'contact_query_alert';
      break;
    }

    case 'course_inquiry_received': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/leads');
      const applicantName = eventData.student_name || eventData.name || 'Student';
      const applicantEmail = eventData.student_email || eventData.email || 'N/A';
      const applicantPhone = eventData.student_phone || eventData.phone || 'N/A';
      title = `New Course Inquiry: ${eventData.course_name || 'Course'}`;
      subject = `[Course Inquiry] ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #2563eb;">New Course Inquiry Received</h2>
          <p><strong>Request ID:</strong> ${escapeHtml(eventData.reference_no || `#${eventData.demo_id || eventData.inquiry_id || 'N/A'}`)}</p>
          <p><strong>Student:</strong> ${escapeHtml(applicantName)}</p>
          <p><strong>Course:</strong> ${escapeHtml(eventData.course_name || 'N/A')}</p>
          <p><strong>Phone:</strong> ${escapeHtml(applicantPhone)}</p>
          <p><strong>Email:</strong> ${escapeHtml(applicantEmail)}</p>
          <p><strong>Submitted At:</strong> ${escapeHtml(submittedAt)}</p>
          ${eventData.message ? `<p><strong>Note:</strong> ${escapeHtml(eventData.message)}</p>` : ''}
          ${isStaffRecipient ? `<p><a href="${escapeHtml(adminUrl)}">Open Leads Console</a></p>` : ''}
          <p style="font-size: 12px; color: #64748b;">Sent via ${brand}</p>
        </div>
      `;
      text = `New Course Inquiry (${eventData.reference_no || eventData.inquiry_id || ''}):\nStudent: ${applicantName}\nCourse: ${eventData.course_name}\nPhone: ${applicantPhone}\nEmail: ${applicantEmail}\nSubmitted: ${submittedAt}${isStaffRecipient ? `\nAdmin: ${adminUrl}` : ''}`;
      smsText = `Course inquiry for ${eventData.course_name || 'Course'} from ${applicantName} (${applicantPhone}).`;
      templateName = 'course_inquiry_alert';
      break;
    }

    case 'student_registered': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/enrollments');
      const studentName = eventData.student_name || eventData.name || 'New Student';
      title = isStaffRecipient ? `New Student Registered: ${studentName}` : `Welcome to ${brand}`;
      subject = isStaffRecipient
        ? `[New Student Registration] ${studentName}`
        : `Welcome to ${brand}, ${studentName}!`;
      html = isStaffRecipient
        ? `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
            <h2 style="color: #0d9488;">New Student Account Registered</h2>
            <p><strong>User ID:</strong> ${escapeHtml(eventData.user_id || 'N/A')}</p>
            <p><strong>Name:</strong> ${escapeHtml(studentName)}</p>
            <p><strong>Email:</strong> ${escapeHtml(eventData.email || 'N/A')}</p>
            <p><strong>Phone:</strong> ${escapeHtml(eventData.phone || 'Not provided')}</p>
            <p><strong>Registered At:</strong> ${escapeHtml(submittedAt)}</p>
            <p><a href="${escapeHtml(adminUrl)}">View in Admin Panel</a></p>
          </div>
        `
        : `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
            <h2 style="color: #0d9488;">Welcome to ${brand}!</h2>
            <p>Hi ${escapeHtml(studentName)},</p>
            <p>Your student account (User ID: <strong>${escapeHtml(eventData.user_id || '')}</strong>) is active and ready for learning.</p>
            <p>Explore our catalog, book live demos, and manage your enrollments from your dashboard.</p>
            <p style="font-size: 12px; color: #64748b;">Best regards,<br>${brand} Team</p>
          </div>
        `;
      text = isStaffRecipient
        ? `New Student Registered:\nUser ID: ${eventData.user_id}\nName: ${studentName}\nEmail: ${eventData.email}\nRegistered: ${submittedAt}\nAdmin: ${adminUrl}`
        : `Welcome to ${brand}, ${studentName}! Your account (ID: ${eventData.user_id}) is ready.`;
      smsText = isStaffRecipient
        ? `New student registered: ${studentName} (ID #${eventData.user_id}, ${eventData.email || ''}).`
        : `Welcome to ${brand}, ${studentName}! Your account is active.`;
      templateName = 'student_welcome_notice';
      break;
    }

    case 'course_booking_created': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/enrollments');
      title = `New Enrollment: ${eventData.course_name || 'Course'}`;
      subject = `Enrollment Confirmed: ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #16a34a;">Enrollment Confirmed</h2>
          <p>Dear ${escapeHtml(eventData.student_name || 'Learner')},</p>
          <p>Enrollment ID <strong>#${escapeHtml(eventData.booking_id || 'N/A')}</strong> in <strong>${escapeHtml(eventData.course_name || 'Course')}</strong> has been confirmed.</p>
          ${eventData.batch_name ? `<p><strong>Batch:</strong> ${escapeHtml(eventData.batch_name)}</p>` : ''}
          ${eventData.email ? `<p><strong>Student Email:</strong> ${escapeHtml(eventData.email)}</p>` : ''}
          ${eventData.phone ? `<p><strong>Student Mobile:</strong> ${escapeHtml(eventData.phone)}</p>` : ''}
          ${isStaffRecipient ? `<p><a href="${escapeHtml(adminUrl)}">View Enrollments Ledger</a></p>` : '<p>You can now access your course curriculum and materials from your student dashboard.</p>'}
          <p style="font-size: 12px; color: #64748b;">Best regards,<br>${brand} Team</p>
        </div>
      `;
      text = `Enrollment Confirmed (#${eventData.booking_id || 'N/A'}):\nStudent: ${eventData.student_name || 'Learner'}\nCourse: ${eventData.course_name}\nBatch: ${eventData.batch_name || 'Direct / Self-Paced'}${isStaffRecipient ? `\nAdmin: ${adminUrl}` : ''}`;
      smsText = `Enrollment #${eventData.booking_id || ''} confirmed for ${eventData.student_name || 'Student'} in ${eventData.course_name || 'Course'}.`;
      templateName = 'course_enrollment_confirmation';
      break;
    }

    case 'course_booking_cancelled': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/enrollments');
      title = `Enrollment Cancelled: ${eventData.course_name || 'Course'}`;
      subject = `Enrollment Cancelled: ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #dc2626;">Enrollment Cancelled</h2>
          <p>Dear ${escapeHtml(eventData.student_name || 'Learner')},</p>
          <p>Enrollment ID <strong>#${escapeHtml(eventData.booking_id || 'N/A')}</strong> for <strong>${escapeHtml(eventData.course_name || 'Course')}</strong> has been cancelled.</p>
          ${eventData.reason ? `<p><strong>Reason:</strong> ${escapeHtml(eventData.reason)}</p>` : ''}
          ${isStaffRecipient ? `<p><a href="${escapeHtml(adminUrl)}">View Enrollments Ledger</a></p>` : '<p>If you have any questions, please contact our support team.</p>'}
          <p style="font-size: 12px; color: #64748b;">Best regards,<br>${brand} Team</p>
        </div>
      `;
      text = `Enrollment Cancelled for ${eventData.course_name}.\nReason: ${eventData.reason || 'Administrative update'}${isStaffRecipient ? `\nAdmin: ${adminUrl}` : ''}`;
      smsText = `Enrollment #${eventData.booking_id || ''} for ${eventData.course_name || 'Course'} has been cancelled.`;
      templateName = 'course_enrollment_cancellation';
      break;
    }

    case 'enrollment_status_changed': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/enrollments');
      const newStatus = eventData.new_status || eventData.enrollment_status || 'updated';
      title = `Enrollment Status Updated (${newStatus}): ${eventData.course_name || 'Course'}`;
      subject = `Enrollment Status Updated: ${eventData.course_name || 'Course'} (${newStatus})`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #2563eb;">Enrollment Status Updated</h2>
          <p>Dear ${escapeHtml(eventData.student_name || 'Learner')},</p>
          <p>Enrollment ID <strong>#${escapeHtml(eventData.booking_id || 'N/A')}</strong> for <strong>${escapeHtml(eventData.course_name || 'Course')}</strong> changed from <strong>${escapeHtml(eventData.old_status || 'previous')}</strong> to <strong>${escapeHtml(newStatus)}</strong>.</p>
          ${eventData.batch_name ? `<p><strong>Batch:</strong> ${escapeHtml(eventData.batch_name)}</p>` : ''}
          ${eventData.reason ? `<p><strong>Notes:</strong> ${escapeHtml(eventData.reason)}</p>` : ''}
          ${isStaffRecipient ? `<p><a href="${escapeHtml(adminUrl)}">View in Enrollments Ledger</a></p>` : ''}
          <p style="font-size: 12px; color: #64748b;">Sent via ${brand}</p>
        </div>
      `;
      text = `Enrollment #${eventData.booking_id} (${eventData.course_name}) status changed to ${newStatus}.${eventData.reason ? `\nNotes: ${eventData.reason}` : ''}${isStaffRecipient ? `\nAdmin: ${adminUrl}` : ''}`;
      smsText = `Enrollment #${eventData.booking_id || ''} (${eventData.course_name || 'Course'}) status updated to ${newStatus}.`;
      templateName = 'course_enrollment_confirmation';
      break;
    }

    case 'demo_booking_created':
    case 'demo_scheduled':
    case 'demo_booking_scheduled': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/leads');
      const isScheduledNotice = eventType === 'demo_scheduled' || eventType === 'demo_booking_scheduled';
      title = `Demo Request / Scheduled: ${eventData.course_name || 'Course'}`;
      subject = `Demo Class Scheduled: ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #2563eb;">${isScheduledNotice ? 'Demo Session Scheduled' : 'Demo Session Details'}</h2>
          <p><strong>Request ID:</strong> ${escapeHtml(eventData.reference_no || `#${eventData.demo_id || 'N/A'}`)}</p>
          <p><strong>Student:</strong> ${escapeHtml(eventData.student_name || 'Learner')}</p>
          <p><strong>Email:</strong> ${escapeHtml(eventData.student_email || eventData.email || 'N/A')}</p>
          <p><strong>Mobile:</strong> ${escapeHtml(eventData.student_phone || eventData.phone || 'N/A')}</p>
          <p><strong>Course:</strong> ${escapeHtml(eventData.course_name || 'Course')}</p>
          <p><strong>Preferred / Scheduled Date:</strong> ${escapeHtml(eventData.demo_date || 'Upcoming')}</p>
          <p><strong>Preferred / Scheduled Time:</strong> ${escapeHtml(eventData.demo_time || 'TBD')}</p>
          <p><strong>Timestamp:</strong> ${escapeHtml(submittedAt)}</p>
          ${eventData.meeting_link ? `<p><strong>Meeting Link:</strong> <a href="${escapeHtml(eventData.meeting_link)}" target="_blank">${escapeHtml(eventData.meeting_link)}</a></p>` : ''}
          ${isStaffRecipient ? `<p><a href="${escapeHtml(adminUrl)}">Manage Demo Request in Admin Panel</a></p>` : ''}
          <p style="font-size: 12px; color: #64748b;">We look forward to meeting you!<br>${brand} Team</p>
        </div>
      `;
      text = `Demo Class (${eventData.reference_no || `#${eventData.demo_id || ''}`}):\nStudent: ${eventData.student_name}\nEmail: ${eventData.student_email || eventData.email || 'N/A'}\nPhone: ${eventData.student_phone || eventData.phone || 'N/A'}\nCourse: ${eventData.course_name}\nDate: ${eventData.demo_date || 'Upcoming'}\nTime: ${eventData.demo_time || 'TBD'}\nTimestamp: ${submittedAt}${eventData.meeting_link ? `\nLink: ${eventData.meeting_link}` : ''}${isStaffRecipient ? `\nAdmin: ${adminUrl}` : ''}`;
      smsText = `Demo request ${eventData.reference_no || `#${eventData.demo_id || ''}`} for ${eventData.course_name || 'Course'} (${eventData.demo_date || 'Upcoming'} ${eventData.demo_time || 'TBD'}).`;
      templateName = 'demo_booking_confirmation';
      break;
    }

    case 'demo_request_assigned': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/leads');
      title = `Demo Request Assigned (#${eventData.demo_id || ''})`;
      subject = `[Demo Lead Assigned] ${eventData.course_name || 'Course'} - ${eventData.student_name || 'Student'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #0d9488;">Demo Request Assigned</h2>
          <p><strong>Request ID:</strong> ${escapeHtml(eventData.reference_no || `#${eventData.demo_id || 'N/A'}`)}</p>
          <p><strong>Student:</strong> ${escapeHtml(eventData.student_name || 'Learner')} (${escapeHtml(eventData.student_email || eventData.email || 'N/A')} • ${escapeHtml(eventData.student_phone || eventData.phone || 'N/A')})</p>
          <p><strong>Course:</strong> ${escapeHtml(eventData.course_name || 'Course')}</p>
          <p><strong>Assigned Counsellor ID:</strong> ${escapeHtml(eventData.assigned_to || 'Unassigned')}</p>
          <p><a href="${escapeHtml(adminUrl)}">View Lead in Admin Panel</a></p>
        </div>
      `;
      text = `Demo request #${eventData.demo_id} for ${eventData.course_name} has been assigned to counsellor #${eventData.assigned_to}.\nStudent: ${eventData.student_name} (${eventData.student_phone || 'N/A'})\nAdmin: ${adminUrl}`;
      smsText = `Demo lead #${eventData.demo_id} (${eventData.course_name || 'Course'}) assigned to you for ${eventData.student_name || 'Student'}.`;
      templateName = 'demo_booking_confirmation';
      break;
    }

    case 'demo_status_changed': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/leads');
      const newStatus = eventData.new_status || eventData.status || 'updated';
      title = `Demo Lead Status Updated: ${newStatus}`;
      subject = `[Demo Status] #${eventData.demo_id || ''} is now ${newStatus}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #2563eb;">Demo Lead Status Updated</h2>
          <p><strong>Request ID:</strong> ${escapeHtml(eventData.reference_no || `#${eventData.demo_id || 'N/A'}`)}</p>
          <p><strong>Student:</strong> ${escapeHtml(eventData.student_name || 'Learner')}</p>
          <p><strong>Course:</strong> ${escapeHtml(eventData.course_name || 'Course')}</p>
          <p><strong>Status Transition:</strong> ${escapeHtml(eventData.old_status || 'previous')} &rarr; <strong>${escapeHtml(newStatus)}</strong></p>
          <p><a href="${escapeHtml(adminUrl)}">Open Leads Console</a></p>
        </div>
      `;
      text = `Demo lead #${eventData.demo_id} status changed to ${newStatus}.\nAdmin: ${adminUrl}`;
      smsText = `Demo lead #${eventData.demo_id} status updated to ${newStatus}.`;
      templateName = 'demo_booking_confirmation';
      break;
    }

    case 'demo_completed': {
      title = `Demo Completed: ${eventData.course_name || 'Course'}`;
      subject = `Demo Class Completed: ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #16a34a;">Demo Session Completed</h2>
          <p>Dear ${escapeHtml(eventData.student_name || 'Learner')},</p>
          <p>Thank you for attending the demo class for <strong>${escapeHtml(eventData.course_name || 'Course')}</strong>.</p>
          <p>We hope you had a great learning experience. You can now proceed to enroll in the full course or contact your counsellor with any questions.</p>
          <p style="font-size: 12px; color: #64748b;">Best regards,<br>${brand} Team</p>
        </div>
      `;
      text = `Demo Class Completed for ${eventData.course_name}.\nThank you for attending! Contact admissions for enrollment details.`;
      smsText = `Thank you for attending the ${eventData.course_name || 'Course'} demo! Reach out to enroll.`;
      templateName = 'demo_completion_notice';
      break;
    }

    case 'demo_booking_rescheduled': {
      title = `Demo Rescheduled: ${eventData.course_name || 'Course'}`;
      subject = `Demo Class Rescheduled: ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #f59e0b;">Demo Session Rescheduled</h2>
          <p>Dear ${escapeHtml(eventData.student_name || 'Learner')},</p>
          <p>Your demo class for <strong>${escapeHtml(eventData.course_name || 'Course')}</strong> has been rescheduled.</p>
          <p><strong>New Date:</strong> ${escapeHtml(eventData.demo_date || 'Upcoming')}</p>
          <p><strong>New Time:</strong> ${escapeHtml(eventData.demo_time || 'TBD')}</p>
          <p style="font-size: 12px; color: #64748b;">Thank you,<br>${brand} Team</p>
        </div>
      `;
      text = `Demo Class Rescheduled:\nCourse: ${eventData.course_name}\nNew Date: ${eventData.demo_date}\nNew Time: ${eventData.demo_time}`;
      smsText = `Your ${eventData.course_name || 'Course'} demo is rescheduled to ${eventData.demo_date || 'Upcoming'}.`;
      templateName = 'demo_booking_rescheduled';
      break;
    }

    case 'demo_booking_cancelled': {
      title = `Demo Cancelled: ${eventData.course_name || 'Course'}`;
      subject = `Demo Class Cancelled: ${eventData.course_name || 'Course'}`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #dc2626;">Demo Class Cancelled</h2>
          <p>Dear ${escapeHtml(eventData.student_name || 'Learner')},</p>
          <p>Your scheduled demo session for <strong>${escapeHtml(eventData.course_name || 'Course')}</strong> has been cancelled.</p>
          <p>Feel free to book a new demo slot at your convenience.</p>
          <p style="font-size: 12px; color: #64748b;">Best regards,<br>${brand} Team</p>
        </div>
      `;
      text = `Demo Class Cancelled: ${eventData.course_name}.\nYou can reschedule anytime on our platform.`;
      smsText = `Demo session for ${eventData.course_name || 'Course'} was cancelled. You may reschedule anytime.`;
      templateName = 'demo_booking_cancelled';
      break;
    }

    case 'admin_account_created': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/administrators');
      const roleLabel = eventData.admin_role === 'super_admin' ? 'Super Admin' : 'Admin';
      title = `Administrator Provisioned: ${eventData.admin_name || 'New Admin'} (${roleLabel})`;
      subject = `[Security Notice] New ${roleLabel} Account Created`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #0f172a;">Administrator Account Provisioned</h2>
          <p><strong>Name:</strong> ${escapeHtml(eventData.admin_name || 'N/A')}</p>
          <p><strong>Email:</strong> ${escapeHtml(eventData.admin_email || 'N/A')}</p>
          <p><strong>Role:</strong> ${escapeHtml(roleLabel)}</p>
          <p><strong>Created At:</strong> ${escapeHtml(submittedAt)}</p>
          <p><a href="${escapeHtml(adminUrl)}">Review Administrator Registry</a></p>
        </div>
      `;
      text = `New ${roleLabel} account created: ${eventData.admin_name} (${eventData.admin_email}).\nRegistry: ${adminUrl}`;
      smsText = '';
      templateName = 'admin_account_created';
      break;
    }

    case 'admin_invitation_sent': {
      const loginUrl = buildAdminLink('/login');
      const roleLabel = eventData.admin_role === 'super_admin' ? 'Super Admin' : 'Admin';
      const invitePurpose = eventData.purpose === 'password_reset' ? 'Access Reset' : 'Administrator Invitation';
      title = `${invitePurpose}: ${eventData.admin_name || eventData.admin_email}`;
      subject = `${brand} — ${invitePurpose} (${roleLabel})`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #173d70;">${escapeHtml(invitePurpose)}</h2>
          <p>Hello ${escapeHtml(eventData.admin_name || 'Administrator')},</p>
          <p>Your <strong>${escapeHtml(roleLabel)}</strong> access for ${brand} has been provisioned by a Super Administrator.</p>
          <p>Please sign in using your authorized Google account (${escapeHtml(eventData.admin_email || '')}) at:</p>
          <p><a href="${escapeHtml(loginUrl)}" style="color: #0d9488; font-weight: bold;">${escapeHtml(loginUrl)}</a></p>
          <p style="font-size: 12px; color: #64748b;">For security, no credentials are included in email messages. This invitation link expires in 24 hours.</p>
        </div>
      `;
      text = `Hello ${eventData.admin_name || 'Administrator'},\nYour ${roleLabel} access for ${brand} is ready. Sign in using your authorized email (${eventData.admin_email}) at: ${loginUrl}\nNo credentials are included in this message.`;
      smsText = '';
      templateName = 'admin_invitation_notice';
      break;
    }

    case 'certificate_issued': {
      const studentName = eventData.student_name || 'Learner';
      const courseName = eventData.course_name || 'Course';
      const certNumber = eventData.certificate_number || 'N/A';
      const verifyUrl = eventData.verification_url || buildAdminLink('/verify');
      const studentPortalUrl = buildAdminLink('/student/certificates');
      title = `Certificate Issued: ${courseName}`;
      subject = `Congratulations! Your ${brand} Certificate for ${courseName} is Ready`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #1B366D;">Certificate Issued</h2>
          <p>Dear ${escapeHtml(studentName)},</p>
          <p>Congratulations on completing <strong>${escapeHtml(courseName)}</strong>! Your official certificate has been issued.</p>
          <p><strong>Certificate Number:</strong> ${escapeHtml(certNumber)}</p>
          <p><a href="${escapeHtml(studentPortalUrl)}" style="color: #1B366D; font-weight: bold;">Download in My Certificates</a></p>
          <p><strong>Public Verification Link:</strong> <a href="${escapeHtml(verifyUrl)}">${escapeHtml(verifyUrl)}</a></p>
        </div>
      `;
      text = `Congratulations ${studentName}! Your ${brand} certificate for ${courseName} (${certNumber}) has been issued.\nVerify: ${verifyUrl}\nPortal: ${studentPortalUrl}`;
      smsText = `Congratulations ${studentName}! Your ${brand} certificate (${certNumber}) for ${courseName} is ready.`;
      templateName = 'certificate_issued_notice';
      break;
    }

    case 'certificate_revoked': {
      const adminUrl = eventData.admin_link || buildAdminLink('/admin/certificates');
      const certNumber = eventData.certificate_number || 'N/A';
      const courseName = eventData.course_name || 'Course';
      title = `Certificate Revoked: ${certNumber}`;
      subject = `[Audit Notice] Certificate ${certNumber} Revoked`;
      html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
          <h2 style="color: #dc2626;">Certificate Revocation Recorded</h2>
          <p><strong>Certificate Number:</strong> ${escapeHtml(certNumber)}</p>
          <p><strong>Course:</strong> ${escapeHtml(courseName)}</p>
          <p><strong>Student:</strong> ${escapeHtml(eventData.student_name || 'Student')}</p>
          <p><strong>Revoked At:</strong> ${escapeHtml(submittedAt)}</p>
          <p><a href="${escapeHtml(adminUrl)}">Review in Admin Certificates Ledger</a></p>
        </div>
      `;
      text = `Certificate ${certNumber} (${courseName}) was revoked at ${submittedAt}.\nAdmin Ledger: ${adminUrl}`;
      smsText = '';
      templateName = 'certificate_revoked_notice';
      break;
    }

    default:
      title = `Notification: ${eventType}`;
      subject = `Notification from ${brand}`;
      html = `<p>${escapeHtml(JSON.stringify(eventData))}</p>`;
      text = JSON.stringify(eventData);
      smsText = `${brand}: ${eventType}`;
  }

  return { title, subject, html: wrapBrandedEmailHtml(html), text, smsText, templateName };
}

/**
 * Maps template variables into standard Meta WhatsApp parameter objects.
 */
export function buildWhatsAppParameters(templateName, eventData = {}) {
  if (!templateName) return null;

  switch (templateName) {
    case 'demo_booking_confirmation':
    case 'demo_booking_rescheduled':
      return [
        { type: 'text', text: String(eventData.student_name || 'Learner') },
        { type: 'text', text: String(eventData.course_name || 'Course') },
        { type: 'text', text: String(eventData.demo_date || 'Upcoming') },
        { type: 'text', text: String(eventData.demo_time || 'TBD') },
      ];
    case 'demo_booking_cancelled':
    case 'demo_completion_notice':
    case 'course_enrollment_confirmation':
    case 'course_enrollment_cancellation':
      return [
        { type: 'text', text: String(eventData.student_name || 'Learner') },
        { type: 'text', text: String(eventData.course_name || 'Course') },
      ];
    case 'contact_query_alert':
      return [
        { type: 'text', text: String(eventData.name || 'User') },
        { type: 'text', text: String(eventData.subject || 'Inquiry') },
      ];
    case 'course_inquiry_alert':
      return [
        { type: 'text', text: String(eventData.name || eventData.student_name || 'Student') },
        { type: 'text', text: String(eventData.course_name || 'Course') },
      ];
    case 'student_welcome_notice':
      return [
        { type: 'text', text: String(eventData.student_name || eventData.name || 'Student') },
      ];
    default:
      return null;
  }
}

/**
 * Resolve role-based notification recipients dynamically from database, deduplicating safely.
 */
async function resolveRecipients(eventType, setting, eventData = {}) {
  const recipients = [];
  const skippedRecipients = [];
  const seenKeys = new Set();

  const addRecipient = (candidate) => {
    const key = `${candidate.type}:${candidate.user_id || ''}:${candidate.email || ''}:${candidate.phone || ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    recipients.push(candidate);
  };

  // 1. Super Admin & Admin
  if (setting.notify_super_admin) {
    const admins = await repo.getStaffRecipients(['super_admin', 'admin']);
    if (admins.length === 0) {
      skippedRecipients.push({ role: 'super_admin', reason: 'No active super_admin or admin recipients found' });
    }
    for (const a of admins) {
      addRecipient({
        type: a.role === 'super_admin' ? 'super_admin' : 'admin',
        user_id: a.id,
        email: a.email,
        phone: a.phone,
      });
    }
  }

  // 2. Counsellor / Assigned Staff (strictly targeted to verified active assignee, never broadcast)
  if (setting.notify_counsellor) {
    const assignedStaffId = eventData.assigned_to || eventData.counsellor_id || null;
    if (!assignedStaffId) {
      skippedRecipients.push({ role: 'counsellor', reason: 'No counsellor assigned to event' });
    } else {
      const isContactEvent = eventType === 'contact_inquiry_assigned' || eventType === 'contact_status_changed';
      const staff = isContactEvent
        ? await repo.getAssignedStaffRecipient(assignedStaffId)
        : await repo.getCounsellorRecipient(assignedStaffId);

      if (staff) {
        addRecipient({
          type: staff.role || 'counsellor',
          user_id: staff.id,
          email: staff.email,
          phone: staff.phone,
        });
      } else {
        skippedRecipients.push({
          role: 'counsellor',
          user_id: assignedStaffId,
          reason: 'Assigned staff member not found, inactive, or deleted',
        });
      }
    }
  }

  // 2b. Targeted Administrator Invitation (single invited admin only, never student/broadcast)
  if (eventType === 'admin_invitation_sent' && eventData.admin_email) {
    addRecipient({
      type: eventData.admin_role || 'admin',
      user_id: eventData.admin_user_id || null,
      email: eventData.admin_email,
      phone: null,
    });
  }

  // 3. Course Instructors (strictly scoped by course_id; never broadcast to all instructors)
  if (setting.notify_instructor && eventType !== 'student_registered') {
    if (!eventData.course_id) {
      skippedRecipients.push({ role: 'instructor', reason: 'No course_id associated with event' });
    } else {
      const instructors = await repo.getCourseInstructorRecipients(eventData.course_id);
      if (instructors.length === 0) {
        skippedRecipients.push({ role: 'instructor', reason: `No active instructors assigned to course #${eventData.course_id}` });
      }
      for (const inst of instructors) {
        addRecipient({
          type: 'instructor',
          user_id: inst.user_id,
          email: inst.email,
          phone: inst.phone,
        });
      }
    }
  }

  // 4. Student / Customer
  if (setting.notify_student) {
    const studentEmail = eventData.email || eventData.student_email || null;
    const studentPhone = eventData.phone || eventData.student_phone || null;
    const studentUserId = eventData.user_id || null;

    if (!studentEmail && !studentPhone && !studentUserId) {
      skippedRecipients.push({ role: 'student', reason: 'No student contact channels available' });
    } else {
      addRecipient({
        type: 'student',
        user_id: studentUserId,
        email: studentEmail,
        phone: studentPhone,
      });
    }
  }

  if (skippedRecipients.length > 0) {
    console.info(`[Notification Routing] ${eventType} skipped optional recipients:`, JSON.stringify(skippedRecipients));
  }

  return { recipients, skippedRecipients };
}

/**
 * Emit a business event and queue notifications across enabled channels and roles
 */
export async function emitNotificationEvent(eventType, eventData = {}) {
  const setting = await resolveEventSetting(eventType);
  if (!setting) {
    console.log(`[Notification Warning] No settings configured for event: ${eventType}`);
    return [];
  }

  const channels = [];
  if (setting.email_enabled) channels.push('email');
  if (setting.sms_enabled) channels.push('sms');
  if (setting.whatsapp_enabled) channels.push('whatsapp');
  if (setting.inapp_enabled) channels.push('inapp');

  if (channels.length === 0) {
    return [];
  }

  const { recipients } = await resolveRecipients(eventType, setting, eventData);
  const queuedNotifications = [];
  const eventRef =
    eventData.event_id ||
    eventData.certificate_id ||
    eventData.contact_id ||
    eventData.booking_id ||
    eventData.demo_id ||
    eventData.user_id ||
    Date.now();

  let stateVersionPart = '';
  if (eventData.demo_date || eventData.scheduled_at) {
    const rawTime = eventData.demo_date || eventData.scheduled_at;
    const parsedTime = new Date(rawTime);
    const normalizedTime = !isNaN(parsedTime.getTime())
      ? parsedTime.getTime()
      : String(rawTime).trim().replace(/[^a-zA-Z0-9]/g, '');
    stateVersionPart += `_${normalizedTime}`;
  }
  if (eventData.new_status || eventData.enrollment_status) {
    stateVersionPart += `_${String(eventData.new_status || eventData.enrollment_status).replace(/[^a-zA-Z0-9_]/g, '')}`;
  }
  if (eventType === 'demo_request_assigned' || eventType === 'contact_inquiry_assigned') {
    stateVersionPart += `_a${eventData.assigned_to || 'none'}`;
  }

  for (const r of recipients) {
    const payload = buildNotificationPayload(eventType, eventData, r.type);
    const parameters = buildWhatsAppParameters(payload.templateName, eventData);

    for (const ch of channels) {
      let recipientAddress = null;
      if (ch === 'email') recipientAddress = r.email;
      else if (ch === 'sms' || ch === 'whatsapp') recipientAddress = r.phone;
      else if (ch === 'inapp') recipientAddress = r.user_id ? String(r.user_id) : r.email;

      if (!recipientAddress) {
        console.info(`[Notification Routing] Skipped ${ch} for ${r.type} (missing contact address)`);
        continue;
      }

      const idempotencyKey = `${eventType}_${eventRef}${stateVersionPart}_${ch}_${r.type}_${recipientAddress}`;

      let queued = null;
      try {
        queued = await repo.queueNotification({
          idempotency_key: idempotencyKey,
          user_id: r.user_id,
          type: eventType,
          event_type: eventType,
          event_id: String(eventRef),
          template_name: payload.templateName,
          title: payload.title,
          channel: ch,
          recipient: recipientAddress,
          recipient_role: r.type,
          payload: {
            title: payload.title,
            recipient_role: r.type,
            subject: payload.subject,
            html: payload.html,
            text: payload.text,
            smsText: payload.smsText,
            parameters: parameters || null,
            eventData,
          },
        });
      } catch (err) {
        if (err?.code === 'ER_NO_REFERENCED_ROW_2' && r.type !== 'student') {
          console.warn(`[Notification Warning] Skipping deleted staff recipient ${r.user_id}:`, err.message);
          continue;
        }
        throw err;
      }

      if (queued) queuedNotifications.push(queued);
    }
  }

  return queuedNotifications;
}

export {
  DEFAULT_EVENT_SETTINGS,
  buildNotificationPayload,
};

export default {
  emitNotificationEvent,
  buildWhatsAppParameters,
  DEFAULT_EVENT_SETTINGS,
  buildNotificationPayload,
};
