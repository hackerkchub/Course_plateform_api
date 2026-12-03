/**
 * Classify and sanitize notification transport errors so administrators see clear,
 * actionable failure descriptions without exposing SMTP traces, tokens, or secrets.
 */

const SECRET_PATTERNS = [
  /(Authorization:\s*(?:Bearer|Basic)\s+)[^\s\r\n]+/gi,
  /(\bBearer\s+)[^\s\r\n]+/gi,
  /(authkey\s*[:=]\s*)[^\s\r\n,;]+/gi,
  /(api[_-]?key\s*[:=]\s*)[^\s\r\n,;]+/gi,
  /(password|pass|secret|token)\s*[:=]\s*[^\s\r\n,;]+/gi,
];

export function sanitizeDiagnosticDetail(rawError) {
  if (!rawError) return null;
  let text = String(rawError);
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, '$1[REDACTED]');
  }
  // Strip stack trace lines if an Error stack was passed
  text = text.split(/\r?\n\s+at\s+/)[0].trim();
  return text.slice(0, 500);
}

export function classifyAndSanitizeNotificationError(rawError, channel = 'email') {
  const raw = String(rawError || '').trim();
  const lower = raw.toLowerCase();

  // 1. WhatsApp missing consent
  if (
    lower.includes('opted_in consent') ||
    lower.includes('consent is missing') ||
    lower.includes('consent missing') ||
    lower.includes('whatsapp guard')
  ) {
    return {
      userMessage: 'Message not sent because recipient consent is missing.',
      isPermanent: true,
      category: 'consent_missing',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  // 2. Email SMTP authentication failures (535 / 534 / 530 / bad credentials)
  if (
    /smtp error 53[045]\b/i.test(raw) ||
    lower.includes('535 5.7.8') ||
    lower.includes('username and password not accepted') ||
    lower.includes('authentication failed') ||
    lower.includes('invalid login') ||
    lower.includes('auth login')
  ) {
    return {
      userMessage: 'Email authentication failed. Check SMTP credentials.',
      isPermanent: true,
      category: 'auth_failure',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  // 3. Missing / disabled / invalid provider configuration
  if (
    lower.includes('invalid smtp sender') ||
    /smtp error 555\b/i.test(raw) ||
    lower.includes('5.5.2 syntax error') ||
    lower.includes('does not advertise required starttls')
  ) {
    return {
      userMessage: 'Email sender or server configuration is invalid. Check SMTP_FROM / SMTP settings.',
      isPermanent: true,
      category: 'unconfigured',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  if (
    lower.includes('not configured') ||
    lower.includes('disabled by') ||
    lower.includes('notifications are disabled') ||
    lower.includes('missing smtp_') ||
    lower.includes('missing sms_') ||
    lower.includes('requires twilio_account_sid') ||
    lower.includes('requires sms_webhook_url') ||
    lower.includes('missing token or phone number id')
  ) {
    const providerLabel =
      channel === 'sms' ? 'SMS' : channel === 'whatsapp' ? 'WhatsApp' : 'Email';
    return {
      userMessage: `${providerLabel} provider is not configured.`,
      isPermanent: true,
      category: 'unconfigured',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  // 4. Invalid recipient / bounce errors
  if (
    lower.includes('invalid sms recipient') ||
    lower.includes('invalid recipient') ||
    /smtp error 55[01234]\b/i.test(raw) ||
    lower.includes('user unknown') ||
    lower.includes('mailbox unavailable') ||
    lower.includes('recipient address rejected')
  ) {
    return {
      userMessage: 'Delivery failed because recipient contact information is invalid.',
      isPermanent: true,
      category: 'invalid_recipient',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  // 5. WhatsApp API permanent rejection / unauthorized
  if (channel === 'whatsapp' && (lower.includes('oauth') || lower.includes('invalid access token') || lower.includes('401') || lower.includes('403'))) {
    return {
      userMessage: 'WhatsApp authentication failed. Check provider credentials.',
      isPermanent: true,
      category: 'auth_failure',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  // 6. Transient network, timeout, rate-limit, or 5xx errors
  if (
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('eai_again') ||
    lower.includes('socket') ||
    lower.includes('rate limit') ||
    /http 5\d\d|smtp error 4\d\d/i.test(raw)
  ) {
    return {
      userMessage: 'Temporary delivery failure. Retry will be available.',
      isPermanent: false,
      category: 'transient',
      diagnostic: sanitizeDiagnosticDetail(raw),
    };
  }

  // 7. Safe generic fallback (never leak raw traces or secrets to main UI)
  return {
    userMessage: raw ? 'Temporary delivery failure. Retry will be available.' : 'Delivery failed.',
    isPermanent: false,
    category: 'unknown',
    diagnostic: sanitizeDiagnosticDetail(raw),
  };
}

export default {
  sanitizeDiagnosticDetail,
  classifyAndSanitizeNotificationError,
};
