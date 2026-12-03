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

/**
 * Validates whether a request Origin is permitted for credentialed CORS.
 * Preserves strict FRONTEND_URL matching in production and restricts
 * non-production browser origins to localhost / loopback addresses.
 */
export function isAllowedCorsOrigin(origin, nodeEnv = env.NODE_ENV, frontendUrl = env.FRONTEND_URL) {
  // Allow requests with no origin (e.g. mobile apps, curl, automated tests)
  if (!origin) return true;

  if (frontendUrl && origin === frontendUrl) {
    return true;
  }

  if (nodeEnv !== 'production') {
    try {
      const parsed = new URL(origin);
      return LOCAL_DEV_ORIGIN_RE.test(parsed.origin);
    } catch {
      return false;
    }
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

