import { getPool } from '../../config/db.js';
import { classifyAndSanitizeNotificationError } from './notification.errors.js';

let cachedCapabilities = null;

/**
 * Inspect notification schema columns & ENUM values safely once per process
 * so pre-023 and post-023 databases both operate cleanly without SQL truncation errors.
 */
export async function getNotificationCapabilities({ forceRefresh = false } = {}) {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities;
  }

  const pool = getPool();
  const [cols] = await pool.query(
    `SELECT table_name, column_name, column_type
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name IN ('notifications', 'notification_settings')`
  );

  const map = new Map();
  for (const row of cols) {
    const tName = row.table_name || row.TABLE_NAME;
    const cName = row.column_name || row.COLUMN_NAME;
    const cType = String(row.column_type || row.COLUMN_TYPE || '').toLowerCase();
    map.set(`${tName}.${cName}`, cType);
  }

  cachedCapabilities = {
    hasTitleCol: map.has('notifications.title'),
    hasRecipientRoleCol: map.has('notifications.recipient_role'),
    hasSmsChannel: (map.get('notifications.channel') || '').includes("'sms'"),
    hasSkippedStatus: (map.get('notifications.status') || '').includes("'skipped'"),
    hasSmsEnabledCol: map.has('notification_settings.sms_enabled'),
  };

  return cachedCapabilities;
}

/**
 * Fetch notification settings for an event type
 */
export async function getSettingByEventType(eventType) {
  const pool = getPool();
  const [rows] = await pool.query(
    'SELECT * FROM notification_settings WHERE event_type = ?',
    [eventType]
  );
  return rows[0] || null;
}

/**
 * Fetch all notification settings
 */
export async function getAllSettings() {
  const pool = getPool();
  const [rows] = await pool.query('SELECT * FROM notification_settings ORDER BY id ASC');
  return rows.map((r) => ({
    sms_enabled: 0,
    ...r,
  }));
}

/**
 * Update notification setting
 */
export async function updateSetting(eventType, updates) {
  const pool = getPool();
  const caps = await getNotificationCapabilities();
  const allowed = [
    'email_enabled',
    ...(caps.hasSmsEnabledCol ? ['sms_enabled'] : []),
    'whatsapp_enabled',
    'inapp_enabled',
    'notify_super_admin',
    'notify_counsellor',
    'notify_instructor',
    'notify_student',
  ];

  const fields = [];
  const params = [];
  for (const col of allowed) {
    if (updates[col] !== undefined) {
      fields.push(`${col} = ?`);
      params.push(updates[col] ? 1 : 0);
    }
  }

  if (fields.length === 0) return getSettingByEventType(eventType);

  params.push(eventType);
  await pool.query(`UPDATE notification_settings SET ${fields.join(', ')} WHERE event_type = ?`, params);
  return getSettingByEventType(eventType);
}

/**
 * Queue a new notification (with idempotency and optional title/recipient_role support)
 */
export async function queueNotification({
  idempotency_key,
  user_id = null,
  type,
  event_type = null,
  event_id = null,
  template_name = null,
  channel,
  recipient,
  recipient_role = null,
  title = null,
  payload = null,
  max_retries = 3,
}) {
  const pool = getPool();
  const caps = await getNotificationCapabilities();

  if (channel === 'sms' && !caps.hasSmsChannel) {
    console.warn('[Notification Repository] Skipping SMS insert because database channel ENUM has not yet added sms (run migration 023).');
    return null;
  }

  let normalizedPayload = payload;
  if (typeof payload === 'object' && payload !== null) {
    normalizedPayload = {
      ...payload,
      ...(title && !payload.title ? { title } : {}),
      ...(recipient_role && !payload.recipient_role ? { recipient_role } : {}),
    };
  }
  const payloadStr =
    typeof normalizedPayload === 'object' && normalizedPayload !== null
      ? JSON.stringify(normalizedPayload)
      : normalizedPayload;

  const cols = [
    'idempotency_key',
    'user_id',
    'type',
    'event_type',
    'event_id',
    'template_name',
    ...(caps.hasTitleCol ? ['title'] : []),
    'channel',
    'recipient',
    ...(caps.hasRecipientRoleCol ? ['recipient_role'] : []),
    'payload',
    'status',
    'max_retries',
  ];

  const vals = [
    idempotency_key || null,
    user_id || null,
    type,
    event_type || null,
    event_id ? String(event_id) : null,
    template_name || null,
    ...(caps.hasTitleCol ? [title ? String(title).slice(0, 255) : null] : []),
    channel,
    recipient,
    ...(caps.hasRecipientRoleCol ? [recipient_role ? String(recipient_role).slice(0, 50) : null] : []),
    payloadStr,
    max_retries,
  ];

  const placeholders = cols.map((c) => (c === 'status' ? "'queued'" : '?')).join(', ');

  const [result] = await pool.query(
    `INSERT INTO notifications (${cols.join(', ')})
     VALUES (${placeholders})
     ON DUPLICATE KEY UPDATE updated_at = NOW()`,
    vals
  );

  if (result.insertId) {
    const [rows] = await pool.query('SELECT * FROM notifications WHERE id = ?', [result.insertId]);
    return rows[0];
  }
  return null;
}

/**
 * Atomic CAS Claim for MariaDB 10.4.32 (which lacks SKIP LOCKED)
 * Step 1: Query IDs of candidates that are queued and ready
 * Step 2: Try atomic single-row UPDATE where status = 'queued'
 */
export async function claimQueuedNotifications(batchSize = 10, { targetId = null } = {}) {
  const pool = getPool();

  // Find candidate IDs
  const [candidates] = targetId
    ? await pool.query(`
        SELECT id FROM notifications
        WHERE id = ? AND status = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= NOW())
        LIMIT 1
      `, [targetId])
    : await pool.query(`
        SELECT id FROM notifications
        WHERE status = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= NOW())
        ORDER BY id ASC
        LIMIT ?
      `, [batchSize]);

  if (candidates.length === 0) return [];

  const claimed = [];
  for (const c of candidates) {
    const [result] = await pool.query(`
      UPDATE notifications
      SET status = 'processing', updated_at = NOW()
      WHERE id = ? AND status = 'queued'
    `, [c.id]);

    if (result.affectedRows === 1) {
      const [rows] = await pool.query('SELECT * FROM notifications WHERE id = ?', [c.id]);
      if (rows[0]) claimed.push(rows[0]);
    }
  }

  return claimed;
}

/**
 * Stale lease recovery for worker crash or hung requests
 * Recovers notifications stuck in 'processing' for > 5 minutes
 */
export async function recoverStaleProcessing(timeoutMinutes = 5) {
  const pool = getPool();
  const [result] = await pool.query(`
    UPDATE notifications
    SET status = 'queued', next_retry_at = NOW()
    WHERE status = 'processing' AND updated_at < DATE_SUB(NOW(), INTERVAL ? MINUTE)
  `, [timeoutMinutes]);

  return result.affectedRows;
}

/**
 * Mark notification as successfully sent
 */
export async function markNotificationSent(id) {
  const pool = getPool();
  await pool.query(`
    UPDATE notifications
    SET status = 'sent', sent_at = NOW(), error_message = NULL, updated_at = NOW()
    WHERE id = ?
  `, [id]);
}

/**
 * Fetch a single notification row by ID
 */
export async function getNotificationById(id) {
  const pool = getPool();
  const [rows] = await pool.query('SELECT * FROM notifications WHERE id = ?', [id]);
  return rows[0] || null;
}

/**
 * Mark notification failure with exponential backoff for temporary errors
 * and immediate stop for permanent configuration/authentication failures.
 */
export async function markNotificationFailed(
  id,
  errorMessage,
  { isPermanent = false, failureCategory = null, diagnostic = null } = {}
) {
  const pool = getPool();
  const [rows] = await pool.query(
    'SELECT retry_count, max_retries, channel, payload FROM notifications WHERE id = ?',
    [id]
  );
  if (rows.length === 0) return;

  const row = rows[0];
  const currentRetry = Number(row.retry_count || 0);
  const maxRetries = Number(row.max_retries || 3);
  const nextRetryCount = currentRetry + 1;

  const classified = classifyAndSanitizeNotificationError(errorMessage, row.channel);
  const sanitizedMessage = classified.userMessage || 'Delivery failed.';
  const permanent = Boolean(isPermanent || classified.isPermanent);
  const category = failureCategory || classified.category || (permanent ? 'permanent' : 'transient');

  let updatedPayloadStr = null;
  try {
    const parsedPayload =
      typeof row.payload === 'string' ? JSON.parse(row.payload || '{}') : (row.payload || {});
    parsedPayload.failure_type = permanent ? 'permanent' : 'temporary';
    parsedPayload.failure_category = category;
    if (diagnostic || classified.diagnostic) {
      parsedPayload.diagnostic = diagnostic || classified.diagnostic;
    }
    updatedPayloadStr = JSON.stringify(parsedPayload);
  } catch {
    updatedPayloadStr = row.payload;
  }

  if (!permanent && nextRetryCount < maxRetries) {
    // Exponential backoff: 2^retryCount * 60 seconds (1m, 2m, 4m...)
    const backoffSeconds = Math.pow(2, currentRetry) * 60;
    await pool.query(
      `UPDATE notifications
       SET status = 'queued',
           retry_count = ?,
           next_retry_at = DATE_ADD(NOW(), INTERVAL ? SECOND),
           error_message = ?,
           payload = COALESCE(?, payload),
           updated_at = NOW()
       WHERE id = ?`,
      [nextRetryCount, backoffSeconds, sanitizedMessage.slice(0, 1000), updatedPayloadStr, id]
    );
  } else {
    // Permanent failure (e.g. SMTP auth error) or max retries exhausted -> fail immediately without retrying
    await pool.query(
      `UPDATE notifications
       SET status = 'failed',
           retry_count = ?,
           next_retry_at = NULL,
           error_message = ?,
           payload = COALESCE(?, payload),
           updated_at = NOW()
       WHERE id = ?`,
      [nextRetryCount, sanitizedMessage.slice(0, 1000), updatedPayloadStr, id]
    );
  }
}

/**
 * Mark notification as skipped when transport is disabled/unconfigured/consent missing
 */
export async function markNotificationSkipped(id, reason) {
  const pool = getPool();
  const caps = await getNotificationCapabilities();
  const [rows] = await pool.query('SELECT channel, payload FROM notifications WHERE id = ?', [id]);
  const channel = rows[0]?.channel || 'email';
  const classified = classifyAndSanitizeNotificationError(reason, channel);
  const safeReason = (classified.userMessage || reason || 'Skipped').slice(0, 1000);

  let updatedPayloadStr = null;
  if (rows[0]?.payload) {
    try {
      const parsed =
        typeof rows[0].payload === 'string'
          ? JSON.parse(rows[0].payload || '{}')
          : (rows[0].payload || {});
      parsed.failure_type = 'skipped';
      parsed.failure_category = classified.category || 'skipped';
      updatedPayloadStr = JSON.stringify(parsed);
    } catch {
      updatedPayloadStr = rows[0].payload;
    }
  }

  if (caps.hasSkippedStatus) {
    await pool.query(
      `UPDATE notifications
       SET status = 'skipped',
           error_message = ?,
           payload = COALESCE(?, payload),
           updated_at = NOW()
       WHERE id = ?`,
      [safeReason, updatedPayloadStr, id]
    );
  } else {
    await pool.query(
      `UPDATE notifications
       SET status = 'failed',
           error_message = ?,
           payload = COALESCE(?, payload),
           updated_at = NOW()
       WHERE id = ?`,
      [`[SKIPPED] ${safeReason}`.slice(0, 1000), updatedPayloadStr, id]
    );
  }
}

/**
 * Manually retry a failed or skipped notification (Admin action).
 * Never resends already delivered ('sent') notifications.
 */
export async function retryNotification(id) {
  const pool = getPool();
  const [result] = await pool.query(`
    UPDATE notifications
    SET status = 'queued', next_retry_at = NOW(), error_message = NULL, updated_at = NOW()
    WHERE id = ? AND status IN ('failed', 'skipped')
  `, [id]);
  return result.affectedRows > 0;
}

/**
 * Query delivery logs with filtering, recipient enrichment, sanitized errors, pagination & real DB summary
 */
export async function getNotificationLogs({
  channel,
  status,
  eventType,
  recipientRole,
  fromDate,
  toDate,
  search,
  limit = 25,
  offset = 0,
} = {}) {
  const pool = getPool();
  const caps = await getNotificationCapabilities();
  const conditions = [];
  const params = [];

  if (channel && channel !== 'all') {
    conditions.push('n.channel = ?');
    params.push(channel);
  }
  if (status && status !== 'all') {
    if (status === 'pending') {
      conditions.push("n.status IN ('queued', 'processing')");
    } else if (status === 'delivered') {
      conditions.push("n.status = 'sent'");
    } else {
      conditions.push('n.status = ?');
      params.push(status);
    }
  }
  if (eventType && eventType !== 'all') {
    conditions.push('n.event_type = ?');
    params.push(eventType);
  }
  if (recipientRole && recipientRole !== 'all') {
    if (caps.hasRecipientRoleCol) {
      conditions.push("(n.recipient_role = ? OR (n.recipient_role IS NULL AND n.payload LIKE ?))");
      params.push(recipientRole, `%"recipient_role":"${recipientRole}"%`);
    } else {
      conditions.push('n.payload LIKE ?');
      params.push(`%"recipient_role":"${recipientRole}"%`);
    }
  }
  if (fromDate) {
    conditions.push('n.created_at >= ?');
    params.push(`${String(fromDate).trim().slice(0, 10)} 00:00:00`);
  }
  if (toDate) {
    conditions.push('n.created_at <= ?');
    params.push(`${String(toDate).trim().slice(0, 10)} 23:59:59`);
  }
  if (search && String(search).trim()) {
    const term = `%${String(search).trim()}%`;
    conditions.push(
      '(n.recipient LIKE ? OR COALESCE(u.name, \'\') LIKE ? OR n.error_message LIKE ? OR n.event_type LIKE ? OR n.payload LIKE ?)'
    );
    params.push(term, term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM notifications n
     LEFT JOIN users u ON u.id = n.user_id
     ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  // Real DB summary counts across all notifications
  const [summaryRows] = await pool.query(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS delivered,
       SUM(CASE WHEN status IN ('queued', 'processing') THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
       SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped
     FROM notifications`
  );
  const summary = {
    total: Number(summaryRows[0]?.total || 0),
    delivered: Number(summaryRows[0]?.delivered || 0),
    pending: Number(summaryRows[0]?.pending || 0),
    failed: Number(summaryRows[0]?.failed || 0),
    skipped: Number(summaryRows[0]?.skipped || 0),
  };

  const [eventRows] = await pool.query(
    `SELECT DISTINCT event_type FROM (
       SELECT event_type FROM notification_settings
       UNION
       SELECT event_type FROM notifications WHERE event_type IS NOT NULL
     ) t ORDER BY event_type ASC`
  );
  const eventTypes = eventRows.map((e) => e.event_type).filter(Boolean);

  const optionalCols = [
    ...(caps.hasTitleCol ? ['n.title'] : []),
    ...(caps.hasRecipientRoleCol ? ['n.recipient_role'] : []),
  ];
  const extraSelect = optionalCols.length > 0 ? `, ${optionalCols.join(', ')}` : '';

  const [rows] = await pool.query(
    `SELECT n.id, n.idempotency_key, n.user_id, n.type, n.event_type, n.event_id, n.template_name,
            n.channel, n.recipient, n.payload, n.status, n.retry_count, n.max_retries, n.sent_at,
            n.next_retry_at, n.error_message, n.created_at, n.updated_at,
            u.name AS recipient_user_name, u.role AS recipient_user_role${extraSelect}
     FROM notifications n
     LEFT JOIN users u ON u.id = n.user_id
     ${whereClause}
     ORDER BY n.created_at DESC, n.id DESC
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, safeOffset]
  );

  return {
    logs: rows.map((r) => {
      let parsedPayload = {};
      try {
        parsedPayload = typeof r.payload === 'string' ? JSON.parse(r.payload || '{}') : (r.payload || {});
      } catch {
        parsedPayload = {};
      }

      const rawError = r.error_message;
      let displayError = rawError || null;
      let failureType = parsedPayload?.failure_type || null;

      if (rawError && (r.status === 'failed' || r.status === 'skipped')) {
        const classified = classifyAndSanitizeNotificationError(rawError, r.channel);
        displayError = classified.userMessage;
        if (!failureType) {
          failureType = r.status === 'skipped' ? 'skipped' : (classified.isPermanent ? 'permanent' : 'temporary');
        }
      }

      const eventTypeVal = r.event_type || r.type;
      const inferredRole = r.recipient_role || parsedPayload?.recipient_role || r.recipient_user_role || null;
      const recipientName =
        r.recipient_user_name ||
        parsedPayload?.eventData?.student_name ||
        parsedPayload?.eventData?.name ||
        null;

      return {
        id: Number(r.id),
        user_id: r.user_id ? Number(r.user_id) : null,
        type: r.type,
        event_type: eventTypeVal,
        event_id: r.event_id,
        template_name: r.template_name,
        title: r.title || parsedPayload?.title || parsedPayload?.subject || eventTypeVal || null,
        channel: r.channel,
        recipient: r.recipient,
        recipient_name: recipientName,
        recipient_role: inferredRole,
        status: r.status,
        retry_count: Number(r.retry_count || 0),
        max_retries: Number(r.max_retries || 3),
        failure_type: failureType,
        diagnostic_detail: parsedPayload?.diagnostic || null,
        sent_at: r.sent_at,
        next_retry_at: r.next_retry_at,
        error_message: displayError,
        created_at: r.created_at,
        updated_at: r.updated_at,
        // Preserve safe subset of payload for UI display without leaking internal tokens/html blobs
        payload: {
          title: parsedPayload?.title || parsedPayload?.subject || null,
          recipient_role: inferredRole,
        },
      };
    }),
    total,
    summary,
    eventTypes,
  };
}

/**
 * Check WhatsApp consent for a phone number
 */
export async function getWhatsAppConsent(phone) {
  const pool = getPool();
  const cleanPhone = phone.replace(/[^0-9+]/g, '');
  const [rows] = await pool.query(
    'SELECT * FROM whatsapp_consents WHERE phone = ?',
    [cleanPhone]
  );
  return rows[0] || null;
}

/**
 * Record WhatsApp opt-in consent
 */
export async function recordWhatsAppConsent({ phone, user_id, source = 'web_form', evidence, ip }) {
  const pool = getPool();
  const cleanPhone = phone.replace(/[^0-9+]/g, '');

  await pool.query(`
    INSERT INTO whatsapp_consents
      (phone, user_id, status, consent_source, consent_evidence, consent_ip, consent_at)
    VALUES (?, ?, 'opted_in', ?, ?, ?, NOW())
    ON DUPLICATE KEY UPDATE
      status = 'opted_in',
      user_id = COALESCE(VALUES(user_id), user_id),
      consent_source = VALUES(consent_source),
      consent_evidence = VALUES(consent_evidence),
      consent_ip = VALUES(consent_ip),
      consent_at = NOW(),
      opt_out_at = NULL,
      opt_out_source = NULL,
      opt_out_reason = NULL,
      updated_at = NOW()
  `, [cleanPhone, user_id || null, source, evidence || null, ip || null]);

  return getWhatsAppConsent(cleanPhone);
}

/**
 * Record WhatsApp opt-out
 */
export async function recordWhatsAppOptOut({ phone, source = 'user_action', reason }) {
  const pool = getPool();
  const cleanPhone = phone.replace(/[^0-9+]/g, '');

  await pool.query(`
    UPDATE whatsapp_consents
    SET status = 'opted_out',
        opt_out_at = NOW(),
        opt_out_source = ?,
        opt_out_reason = ?,
        updated_at = NOW()
    WHERE phone = ?
  `, [source, reason || null, cleanPhone]);

  return getWhatsAppConsent(cleanPhone);
}

/**
 * Fetch staff users for notification recipient resolution
 */
export async function getStaffRecipients(roles = ['super_admin', 'admin', 'counsellor']) {
  const pool = getPool();
  const placeholders = roles.map(() => '?').join(',');
  const [rows] = await pool.query(`
    SELECT id, name, email, phone, role
    FROM users
    WHERE role IN (${placeholders}) AND status = 'active' AND deleted_at IS NULL
  `, roles);

  return rows.map(r => ({
    ...r,
    id: Number(r.id),
  }));
}

/**
 * Fetch a specific active, non-deleted counsellor by user ID (targeted recipient resolution)
 */
export async function getCounsellorRecipient(userId) {
  if (!userId) return null;
  const pool = getPool();
  const [rows] = await pool.query(
    "SELECT id, name, email, phone, role FROM users WHERE id = ? AND role = 'counsellor' AND status = 'active' AND deleted_at IS NULL",
    [userId]
  );
  if (rows.length === 0) return null;
  return {
    ...rows[0],
    id: Number(rows[0].id),
  };
}

/**
 * Fetch any active assigned staff member (counsellor, admin, or super_admin) by ID
 */
export async function getAssignedStaffRecipient(userId) {
  if (!userId) return null;
  const pool = getPool();
  const [rows] = await pool.query(
    "SELECT id, name, email, phone, role FROM users WHERE id = ? AND role IN ('counsellor', 'admin', 'super_admin') AND status = 'active' AND deleted_at IS NULL",
    [userId]
  );
  if (rows.length === 0) return null;
  return {
    ...rows[0],
    id: Number(rows[0].id),
  };
}

/**
 * Fetch active, non-deleted course instructors for recipient resolution
 */
export async function getCourseInstructorRecipients(courseId) {
  const pool = getPool();
  const [rows] = await pool.query(`
    SELECT i.id AS instructor_id, i.name, i.email, u.phone, u.id AS user_id
    FROM course_instructors ci
    JOIN instructors i ON i.id = ci.instructor_id
    LEFT JOIN users u ON u.id = i.user_id
    WHERE ci.course_id = ?
      AND i.status = 'active'
      AND (i.user_id IS NULL OR (u.status = 'active' AND u.deleted_at IS NULL))
  `, [courseId]);

  return rows.map((r) => ({
    ...r,
    instructor_id: Number(r.instructor_id),
    user_id: r.user_id ? Number(r.user_id) : null,
  }));
}

/**
 * Find the latest assigned active counsellor for a student + course demo lead (if any)
 */
export async function getLatestCounsellorForStudentCourse(userId, courseId) {
  if (!userId || !courseId) return null;
  const pool = getPool();
  const [rows] = await pool.query(
    `SELECT assigned_to
     FROM demo_requests
     WHERE user_id = ? AND course_id = ? AND assigned_to IS NOT NULL AND deleted_at IS NULL
     ORDER BY updated_at DESC, id DESC
     LIMIT 1`,
    [userId, courseId]
  );
  return rows[0]?.assigned_to ? Number(rows[0].assigned_to) : null;
}

export default {
  getNotificationCapabilities,
  getNotificationById,
  getSettingByEventType,
  getAllSettings,
  updateSetting,
  queueNotification,
  claimQueuedNotifications,
  recoverStaleProcessing,
  markNotificationSent,
  markNotificationSkipped,
  markNotificationFailed,
  retryNotification,
  getNotificationLogs,
  getWhatsAppConsent,
  recordWhatsAppConsent,
  recordWhatsAppOptOut,
  getStaffRecipients,
  getCounsellorRecipient,
  getAssignedStaffRecipient,
  getCourseInstructorRecipients,
  getLatestCounsellorForStudentCourse,
};
