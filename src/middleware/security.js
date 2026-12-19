import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from '../config/env.js';
import { generalRateLimiter } from './rateLimiter.js';

// Security headers
const helmetMiddleware = helmet({
  contentSecurityPolicy: env.NODE_ENV === 'production',
  crossOriginEmbedderPolicy: false,
});

const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

function addExactOrigin(allowedSet, rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return;
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.includes('*')) return;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      allowedSet.add(parsed.origin);
    }
  } catch {
    // Ignore invalid origin strings
  }
}

/**
 * Validates whether a request Origin is permitted for credentialed CORS.
 * Preserves strict origin matching in production (supporting https://vidyarthiwala.live,
 * https://www.vidyarthiwala.live, FRONTEND_URL, and explicit CORS_ALLOWED_ORIGINS),
 * while restricting non-production browser origins to localhost / loopback addresses.
 */
export function isAllowedCorsOrigin(
  origin,
  nodeEnv = env.NODE_ENV,
  frontendUrl = env.FRONTEND_URL,
  extraOrigins = env.CORS_ALLOWED_ORIGINS
) {
  // Allow requests with no origin (e.g. mobile apps, curl, automated tests)
  if (!origin) return true;

  let normalizedRequestOrigin;
  try {
    normalizedRequestOrigin = new URL(origin).origin;
  } catch {
    return false;
  }

  const allowedOrigins = new Set();
  addExactOrigin(allowedOrigins, frontendUrl);

  // Pair Vidyarthiwala apex and www origins cleanly when targeting Vidyarthiwala
  if (
    allowedOrigins.has('https://vidyarthiwala.live') ||
    allowedOrigins.has('https://www.vidyarthiwala.live')
  ) {
    allowedOrigins.add('https://vidyarthiwala.live');
    allowedOrigins.add('https://www.vidyarthiwala.live');
  }

  if (typeof extraOrigins === 'string' && extraOrigins.trim()) {
    for (const candidate of extraOrigins.split(',')) {
      addExactOrigin(allowedOrigins, candidate);
    }
  }

  if (nodeEnv === 'production' && allowedOrigins.size === 0) {
    allowedOrigins.add('https://vidyarthiwala.live');
    allowedOrigins.add('https://www.vidyarthiwala.live');
  }

  if (allowedOrigins.has(normalizedRequestOrigin)) {
    return true;
  }

  if (nodeEnv !== 'production') {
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
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
});

const cookieParserMiddleware = cookieParser();

export {
  helmetMiddleware,
  corsMiddleware,
  cookieParserMiddleware,
  generalRateLimiter,
};

