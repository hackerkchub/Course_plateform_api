import repo from './notification.repository.js';
import validation from './notification.validation.js';
import { logAudit } from '../../middleware/audit.js';

function getReqContext(req) {
  return {
    ip: req.ip || req.connection?.remoteAddress,
    userAgent: req.get('user-agent'),
  };
}

export async function getSettings(req, res, next) {
  try {
    const settings = await repo.getAllSettings();
    res.json({ success: true, data: settings });
  } catch (error) {
    next(error);
  }
}

export async function updateSetting(req, res, next) {
  try {
    const eventType = req.params.eventType;
    const parsed = validation.updateNotificationSettingSchema.parse(req.body);
    const existing = await repo.getSettingByEventType(eventType);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Event type not found in settings' });
    }

    const updated = await repo.updateSetting(eventType, parsed);

    await logAudit({
      user_id: req.user?.id,
      action: 'NOTIFICATION_SETTING_UPDATE',
      resource_type: 'notification_settings',
      resource_id: existing.id,
      old_values: existing,
      new_values: parsed,
      ip_address: req.ip,
      user_agent: req.get('user-agent'),
    }).catch(() => {});

    res.json({ success: true, message: 'Notification settings updated successfully', data: updated });
  } catch (error) {
    next(error);
  }
}

export async function getLogs(req, res, next) {
  try {
    const data = await repo.getNotificationLogs({
      channel: req.query.channel,
      status: req.query.status,
      eventType: req.query.eventType,
      recipientRole: req.query.recipientRole,
      fromDate: req.query.fromDate,
      toDate: req.query.toDate,
      search: req.query.search,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json({ success: true, ...data });
  } catch (error) {
    next(error);
  }
}

export async function retryLog(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid notification log ID' });
    }

    const existing = await repo.getNotificationById(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Notification record not found' });
    }
    if (existing.status === 'sent') {
      return res.status(409).json({ success: false, message: 'Already delivered notifications cannot be resent' });
    }

    const retried = await repo.retryNotification(id);
    if (!retried) {
      return res.status(400).json({ success: false, message: 'Notification could not be retried (must be in failed or skipped status)' });
    }

    await logAudit({
      user_id: req.user?.id,
      action: 'NOTIFICATION_RETRY',
      resource_type: 'notifications',
      resource_id: id,
      ip_address: req.ip,
      user_agent: req.get('user-agent'),
    }).catch(() => {});

    res.json({ success: true, message: 'Notification re-queued for processing' });
  } catch (error) {
    next(error);
  }
}

export async function recordWhatsAppConsent(req, res, next) {
  try {
    const parsed = validation.recordConsentSchema.parse(req.body);
    const reqCtx = getReqContext(req);

    let result;
    if (parsed.status === 'opted_in') {
      result = await repo.recordWhatsAppConsent({
        phone: parsed.phone,
        user_id: req.user?.id || null,
        source: parsed.source || 'web_form',
        evidence: parsed.evidence || 'User explicit opt-in form submission',
        ip: reqCtx.ip,
      });

      await logAudit({
        user_id: req.user?.id || null,
        action: 'WHATSAPP_CONSENT_OPT_IN',
        resource_type: 'whatsapp_consents',
        resource_id: result.id,
        new_values: { phone: result.phone, status: 'opted_in', source: parsed.source },
        ip_address: reqCtx.ip,
        user_agent: reqCtx.userAgent,
      }).catch(() => {});
    } else {
      result = await repo.recordWhatsAppOptOut({
        phone: parsed.phone,
        source: parsed.source || 'user_action',
        reason: parsed.reason || 'User requested opt-out',
      });

      await logAudit({
        user_id: req.user?.id || null,
        action: 'WHATSAPP_CONSENT_OPT_OUT',
        resource_type: 'whatsapp_consents',
        resource_id: result.id,
        new_values: { phone: result.phone, status: 'opted_out', reason: parsed.reason },
        ip_address: reqCtx.ip,
        user_agent: reqCtx.userAgent,
      }).catch(() => {});
    }

    res.json({
      success: true,
      message: `WhatsApp consent status set to '${parsed.status}'`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getWhatsAppConsentStatus(req, res, next) {
  try {
    const phone = req.query.phone;
    if (!phone) {
      return res.status(400).json({ success: false, message: 'Phone number is required' });
    }
    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const consent = await repo.getWhatsAppConsent(cleanPhone);
    const isOptedIn = Boolean(consent && consent.status === 'opted_in');

    res.json({
      success: true,
      data: {
        phone: cleanPhone,
        status: isOptedIn ? 'opted_in' : (consent?.status || 'pending'),
        is_opted_in: isOptedIn,
      },
    });
  } catch (error) {
    next(error);
  }
}

export default {
  getSettings,
  updateSetting,
  getLogs,
  retryLog,
  recordWhatsAppConsent,
  getWhatsAppConsentStatus,
};
