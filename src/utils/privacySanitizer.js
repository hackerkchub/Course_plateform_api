/**
 * Privacy Sanitizer Utility for Search Telemetry (Phase 4.3)
 * Masks sensitive PII patterns (email, phone, card, secrets) from search query strings
 * before persistent storage to ensure privacy-conscious telemetry.
 */

// Regular expressions for detecting and masking sensitive PII patterns
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CARD_REGEX = /\b(?:\d{4}[-\s]?){3}\d{4}\b/g;
const PHONE_REGEX = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\+91[\s-]?\d{5}[\s-]?\d{5}|\b[6-9]\d{9}\b/g;
const SECRET_REGEX = /(?:ghp_[a-zA-Z0-9]{20,}|sk_live_[a-zA-Z0-9]{20,}|(?:password|passwd|pwd|token|api[_-]?key|secret|otp)[\s:=]+[^\s,;]+)/gi;

/**
 * Sanitizes a search query string by masking sensitive PII patterns
 * and restricting length to a safe maximum (255 characters).
 *
 * @param {string} rawQuery
 * @param {number} [maxLength=255]
 * @returns {string} Sanitized query string safe for storage
 */
export function sanitizeQueryForTelemetry(rawQuery, maxLength = 255) {
  if (typeof rawQuery !== 'string') {
    return '';
  }

  let cleaned = rawQuery;

  // Strip control characters (ASCII 0-31 and ASCII 127) replacing with space
  cleaned = cleaned.replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return '';
  }

  // Mask secrets / tokens
  cleaned = cleaned.replace(SECRET_REGEX, '[SECRET]');

  // Mask credit card numbers
  cleaned = cleaned.replace(CARD_REGEX, '[CARD]');

  // Mask email addresses
  cleaned = cleaned.replace(EMAIL_REGEX, '[EMAIL]');

  // Mask phone numbers
  cleaned = cleaned.replace(PHONE_REGEX, '[PHONE]');

  // Truncate to safe length limit
  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).trim();
  }

  return cleaned;
}

// Export alias for semantic readability
export const maskSensitiveQuery = sanitizeQueryForTelemetry;

/**
 * Validates whether an incoming search ID matches an allowed format:
 * - Standard UUID v4 (36 chars) or
 * - Safe alphanumeric token (16 to 64 chars)
 *
 * @param {string} searchId
 * @returns {boolean}
 */
export function isValidSearchId(searchId) {
  if (typeof searchId !== 'string') {
    return false;
  }
  const trimmed = searchId.trim();
  if (trimmed.length < 16 || trimmed.length > 64) {
    return false;
  }
  return /^[a-zA-Z0-9_-]+$/.test(trimmed);
}

export default {
  sanitizeQueryForTelemetry,
  maskSensitiveQuery,
  isValidSearchId,
};
