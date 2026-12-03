/**
 * Configurable SMS transport supporting multiple providers with safe mock/skip behavior.
 * Never fabricates live delivery success when credentials are missing.
 */
export async function sendSmsMessage({ to, text }, options = {}) {
  const cleanPhone = String(to || '').replace(/[^0-9+]/g, '');
  if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 7) {
    throw new Error('Invalid SMS recipient phone number');
  }
  if (!text || !String(text).trim()) {
    throw new Error('SMS message content is empty');
  }

  const enabledEnv = process.env.SMS_NOTIFICATIONS_ENABLED;
  if (enabledEnv === 'false') {
    return {
      skipped: true,
      reason: 'SMS notifications disabled by SMS_NOTIFICATIONS_ENABLED=false',
    };
  }

  const provider = (options.provider || process.env.SMS_PROVIDER || 'webhook').trim().toLowerCase();
  const apiKey = options.apiKey || process.env.SMS_API_KEY;
  const senderId = options.senderId || process.env.SMS_SENDER_ID || 'GUIDXA';
  const webhookUrl = options.webhookUrl || process.env.SMS_WEBHOOK_URL;
  const bypassMock = Boolean(options.bypassMock);

  // Explicit test/mock mode for automated test suites
  if (!bypassMock && (process.env.NODE_ENV === 'test' || process.env.MOCK_NOTIFICATIONS === 'true')) {
    const mockId = `mock-sms-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    console.log(`[SMS MOCK] Provider: ${provider} | To: ${cleanPhone} | Sender: ${senderId} | MockID: ${mockId}`);
    return {
      success: true,
      messageId: mockId,
      mock: true,
      provider,
      senderId,
    };
  }

  if (enabledEnv !== 'true' || !apiKey) {
    return {
      skipped: true,
      reason: enabledEnv !== 'true'
        ? 'SMS notifications are disabled (SMS_NOTIFICATIONS_ENABLED is not enabled)'
        : 'SMS provider credentials are not configured (missing SMS_API_KEY)',
    };
  }

  if (provider === 'webhook') {
    if (!webhookUrl) {
      return {
        skipped: true,
        reason: 'SMS webhook provider requires SMS_WEBHOOK_URL',
      };
    }

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: cleanPhone,
        sender_id: senderId,
        message: String(text).trim(),
      }),
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(body?.message || body?.error || `SMS provider HTTP ${response.status}`);
    }

    return {
      success: true,
      messageId: body?.messageId || body?.id || `sms-${Date.now()}`,
      provider,
    };
  }

  if (provider === 'msg91') {
    const templateId = process.env.SMS_TEMPLATE_ID || options.templateId;
    const payload = {
      sender: senderId,
      route: process.env.SMS_MSG91_ROUTE || '4',
      country: process.env.SMS_DEFAULT_COUNTRY || '91',
      sms: [
        {
          message: String(text).trim(),
          to: [cleanPhone.replace(/^\+/, '')],
        },
      ],
    };
    if (templateId) payload.DLT_TE_ID = templateId;

    const response = await fetch('https://api.msg91.com/api/v2/sendsms', {
      method: 'POST',
      headers: {
        authkey: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.type === 'error') {
      throw new Error(data?.message || `MSG91 API error ${response.status}`);
    }

    return {
      success: true,
      messageId: data?.message || `msg91-${Date.now()}`,
      provider,
    };
  }

  if (provider === 'twilio') {
    const accountSid = process.env.TWILIO_ACCOUNT_SID || options.accountSid;
    const fromPhone = process.env.TWILIO_FROM_NUMBER || senderId;
    if (!accountSid) {
      return {
        skipped: true,
        reason: 'Twilio SMS provider requires TWILIO_ACCOUNT_SID',
      };
    }

    const form = new URLSearchParams({
      To: cleanPhone,
      From: fromPhone,
      Body: String(text).trim(),
    });
    const authHeader = Buffer.from(`${accountSid}:${apiKey}`).toString('base64');

    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.message || `Twilio API error ${response.status}`);
    }

    return {
      success: true,
      messageId: data?.sid || `twilio-${Date.now()}`,
      provider,
    };
  }

  throw new Error(`Unsupported SMS provider: ${provider}`);
}

export default { sendSmsMessage };
