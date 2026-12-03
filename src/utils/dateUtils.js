/**
 * Date and Timezone Utilities for Course Platform Backend
 * Strictly enforces Asia/Kolkata timezone rules across aggregation,
 * boundary definitions, and retention pruning.
 */

const KOLKATA_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns the current calendar date formatted as 'YYYY-MM-DD' in Asia/Kolkata time.
 * @param {Date} [date=new Date()]
 * @returns {string} 'YYYY-MM-DD'
 */
export function getKolkataDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: KOLKATA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Computes a half-open timestamp range [dayStart, nextDayStart) in Asia/Kolkata time.
 * Covers all seconds and fractional seconds of the target date without gaps or overlaps.
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {{ dayStart: string, nextDayStart: string, dateStr: string, nextDateStr: string }}
 */
export function getKolkataHalfOpenRange(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid date string format: ${dateStr}. Expected YYYY-MM-DD.`);
  }

  const [y, m, d] = dateStr.split('-').map(Number);
  // Construct UTC date at noon to avoid DST/offset boundary jitter
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + 1);

  const nextYear = dt.getUTCFullYear();
  const nextMonth = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(dt.getUTCDate()).padStart(2, '0');
  const nextDateStr = `${nextYear}-${nextMonth}-${nextDay}`;

  return {
    dayStart: `${dateStr} 00:00:00`,
    nextDayStart: `${nextDateStr} 00:00:00`,
    dateStr,
    nextDateStr,
  };
}

/**
 * Formats a Date object to 'YYYY-MM-DD HH:mm:ss' in Asia/Kolkata timezone.
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export function formatKolkataTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: KOLKATA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  return `${map.year}-${map.month}-${map.day} ${map.hour === '24' ? '00' : map.hour}:${map.minute}:${map.second}`;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function isValidYmdHms(year, month, day, hour, minute, second) {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day &&
    dt.getUTCHours() === hour &&
    dt.getUTCMinutes() === minute &&
    dt.getUTCSeconds() === second
  );
}

/**
 * Normalizes ISO-8601, datetime-local, Date objects, or MySQL DATETIME strings
 * into a valid 'YYYY-MM-DD HH:mm:ss' string in Asia/Kolkata (+05:30) time.
 * Returns null if invalid.
 * @param {string|Date} value
 * @returns {string|null}
 */
export function normalizeToMysqlDatetime(value) {
  if (value === null || value === undefined) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const istDate = new Date(value.getTime() + IST_OFFSET_MS);
    return istDate.toISOString().slice(0, 19).replace('T', ' ');
  }

  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Match naive local / MySQL datetime: YYYY-MM-DD[T ]HH:mm(:ss)?(.sss)?
  const naiveMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,6})?$/
  );
  if (naiveMatch) {
    const year = Number(naiveMatch[1]);
    const month = Number(naiveMatch[2]);
    const day = Number(naiveMatch[3]);
    const hour = Number(naiveMatch[4]);
    const minute = Number(naiveMatch[5]);
    const second = Number(naiveMatch[6] || '0');
    if (!isValidYmdHms(year, month, day, hour, minute, second)) {
      return null;
    }
    const pad = (n) => String(n).padStart(2, '0');
    return `${naiveMatch[1]}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
  }

  // Require explicit date prefix + timezone indicator ('Z' or '+/-HH:MM') for ISO strings
  const isoMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$/i
  );
  if (!isoMatch) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  // Prevent JS Date auto-rollover (e.g. 2026-02-31T00:00:00Z -> March)
  const rawY = Number(isoMatch[1]);
  const rawM = Number(isoMatch[2]);
  const rawD = Number(isoMatch[3]);
  const rawH = Number(isoMatch[4]);
  const rawMin = Number(isoMatch[5]);
  const rawSec = Number(isoMatch[6] || '0');
  if (!isValidYmdHms(rawY, rawM, rawD, rawH, rawMin, rawSec)) {
    return null;
  }

  const istDate = new Date(parsed.getTime() + IST_OFFSET_MS);
  return istDate.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Checks whether a User-Agent header belongs to an automated crawler or bot.
 * @param {string} [userAgent='']
 * @returns {boolean}
 */
export function isBotUserAgent(userAgent = '') {
  if (!userAgent || typeof userAgent !== 'string') {
    return false;
  }
  const botPattern = /bot|crawler|spider|crawling|slurp|duckduckbot|baiduspider|yandexbot|facebookexternalhit|bingbot|googlebot/i;
  return botPattern.test(userAgent);
}

export default {
  getKolkataDateString,
  getKolkataHalfOpenRange,
  formatKolkataTimestamp,
  normalizeToMysqlDatetime,
  isBotUserAgent,
};
