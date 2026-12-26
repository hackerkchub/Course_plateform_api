import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from '../config/env.js';
import { generalRateLimiter } from './rateLimiter.js';

// Security headers
const helmetMiddleware = helmet({
  contentSecurityPolicy: env.NODE_ENV === 'production',
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

const PRODUCTION_VIDYARTHIWALA_ORIGINS = Object.freeze([
  'https://vidyarthiwala.live',
  'https://www.vidyarthiwala.live',
]);

function addExactOrigin(allowedSet, rawOrigin, { allowLocalhost = true } = {}) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return;
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.includes('*')) return;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return;
    }
    if (!allowLocalhost && LOCAL_DEV_ORIGIN_RE.test(parsed.origin)) {
      return;
    }
    allowedSet.add(parsed.origin);
  } catch {
    // Ignore invalid origin strings
  }
}

/**
 * Validates whether a request Origin is permitted for credentialed CORS.
 * In production: enforces an explicit allowlist containing https://vidyarthiwala.live,
 * https://www.vidyarthiwala.live, configured non-localhost FRONTEND_URL, and explicit
 * CORS_ALLOWED_ORIGINS (never wildcard '*' and never localhost).
 * In non-production: additionally allows localhost / loopback origins for local development.
 */
export function isAllowedCorsOrigin(
  origin,
  nodeEnv = env.NODE_ENV,
  frontendUrl = env.FRONTEND_URL,
  extraOrigins = env.CORS_ALLOWED_ORIGINS
) {
  // Allow requests with no origin (e.g. mobile apps, curl, SSR, automated tests)
  if (!origin) return true;

  let normalizedRequestOrigin;
  try {
    normalizedRequestOrigin = new URL(origin).origin;
  } catch {
    return false;
  }

  const isProduction = nodeEnv === 'production';
  const allowedOrigins = new Set();

  addExactOrigin(allowedOrigins, frontendUrl, { allowLocalhost: !isProduction });

  if (typeof extraOrigins === 'string' && extraOrigins.trim()) {
    for (const candidate of extraOrigins.split(',')) {
      addExactOrigin(allowedOrigins, candidate, { allowLocalhost: !isProduction });
    }
  }

  if (isProduction) {
    for (const prodOrigin of PRODUCTION_VIDYARTHIWALA_ORIGINS) {
      allowedOrigins.add(prodOrigin);
    }
  }

  if (allowedOrigins.has(normalizedRequestOrigin)) {
    return true;
  }

  if (!isProduction) {
    return LOCAL_DEV_ORIGIN_RE.test(normalizedRequestOrigin);
  }

  return false;
}

// CORS configuration
const corsMiddleware = cors({
  origin: function (origin, callback) {
    if (isAllowedCorsOrigin(origin)) {
      return callback(null, true);
    }

    return callback(new Error('Blocked by CORS policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With'],
  exposedHeaders: ['Content-Disposition'],
  optionsSuccessStatus: 204,
  preflightContinue: false,
});

const cookieParserMiddleware = cookieParser();

export {
  helmetMiddleware,
  corsMiddleware,
  cookieParserMiddleware,
  generalRateLimiter,
};

