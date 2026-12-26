import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';

const isTest = env.NODE_ENV === 'test' ||
  process.env.NODE_ENV === 'test' ||
  process.env.npm_lifecycle_event === 'test' ||
  Boolean(process.env.NODE_TEST_CONTEXT) ||
  process.argv.some(arg => /test/i.test(arg)) ||
  process.execArgv.some(arg => /test/i.test(arg));

const SSR_MAX_TIMESTAMP_DRIFT_SECONDS = 120;
const PUBLIC_SSR_READ_PREFIXES = [
  '/api/homepage',
  '/api/categories',
  '/api/discovery',
  '/api/instructors',
  '/api/blogs',
  '/api/search',
  '/api/health',
  '/api/courses',
];

function isPublicSsrReadPath(originalUrl = '') {
  const pathOnly = String(originalUrl).split('?')[0];
  if (
    !PUBLIC_SSR_READ_PREFIXES.some(
      (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`)
    )
  ) {
    return false;
  }

  // Never exempt user-specific course eligibility or enrollment sub-routes
  if (pathOnly.startsWith('/api/courses/') && /\/(?:eligibility|enroll(?:ment)?s?)(?:\/|$)/i.test(pathOnly)) {
    return false;
  }

  return true;
}

/**
 * Verifies server-only HMAC-SHA256 authentication on internal public catalog SSR GET/HEAD requests.
 * Rejects unconfigured secrets, cookies/Authorization headers, non-GET methods, non-public paths,
 * expired timestamps, and malformed or mismatched signatures.
 */
function isValidInternalSsrRequest(req) {
  const method = String(req.method || '').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return false;
  }

  // Never bypass rate limits for user-authenticated or cookie-carrying requests
  if (req.headers.cookie || req.headers.authorization) {
    return false;
  }

  const originalUrl = String(req.originalUrl || req.url || '');
  if (!isPublicSsrReadPath(originalUrl)) {
    return false;
  }

  const rawSecret = Object.prototype.hasOwnProperty.call(process.env, 'INTERNAL_SSR_SECRET')
    ? process.env.INTERNAL_SSR_SECRET
    : env.INTERNAL_SSR_SECRET;
  const secret = String(rawSecret || '').trim();
  if (secret.length < 32) {
    return false;
  }

  const rawTimestamp = req.headers['x-ssr-timestamp'];
  const rawSignature = req.headers['x-ssr-signature'];
  if (typeof rawTimestamp !== 'string' || typeof rawSignature !== 'string') {
    return false;
  }

  const numericTs = Number(rawTimestamp);
  if (!Number.isFinite(numericTs) || numericTs <= 0) {
    return false;
  }
  const tsSeconds = numericTs > 1e12 ? Math.floor(numericTs / 1000) : Math.floor(numericTs);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - tsSeconds) > SSR_MAX_TIMESTAMP_DRIFT_SECONDS) {
    return false;
  }

  const cleanedSig = rawSignature.trim().replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(cleanedSig)) {
    return false;
  }

  const payload = `${tsSeconds}:${method}:${originalUrl}`;
  const expectedHex = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(cleanedSig.toLowerCase(), 'hex')
    );
  } catch {
    return false;
  }
}

// General API rate limiter (Section 19.1: 300 per 15 min)
const generalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 10000 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => isValidInternalSsrRequest(req),
  handler: (req, res) => {
    return sendError(res, 'Too many requests from this IP, please try again after 15 minutes', [], 429);
  },
});

// Auth / Login rate limiter (Section 19.1: 10 per 15 min)
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 10000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return sendError(res, 'Too many login attempts from this IP, please try again after 15 minutes', [], 429);
  },
});

// Demo booking rate limiter (Section 19.1 & 13.1: 5 per hour)
const demoFormRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: isTest ? 10000 : 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return sendError(res, 'Too many demo requests submitted from this IP, please try again after 1 hour', [], 429);
  },
});

// Course view tracking rate limiter (Section 19.1: 60 per min)
const viewsRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 10000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return sendError(res, 'Too many view events from this IP', [], 429);
  },
});

/**
 * Factory for dedicated public certificate verification rate limiter.
 * Restricts brute-force certificate number/token enumeration.
 */
function createVerifyCertificateRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = isTest ? 10000 : 30,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      return sendError(
        res,
        'Too many certificate verification requests from this IP, please try again after 15 minutes',
        [],
        429
      );
    },
  });
}

const verifyCertificateRateLimiter = createVerifyCertificateRateLimiter();

export {
  generalRateLimiter,
  authRateLimiter,
  demoFormRateLimiter,
  viewsRateLimiter,
  verifyCertificateRateLimiter,
  createVerifyCertificateRateLimiter,
  isValidInternalSsrRequest,
};

