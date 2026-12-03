import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { sendError } from '../../utils/response.js';
import logger from '../../config/logger.js';
import {
  buildMigrationCanonicalPayload,
  signMigrationRequest,
} from './migrations.signing.js';

export { buildMigrationCanonicalPayload, signMigrationRequest };

const MAX_TIMESTAMP_DRIFT_SECONDS = 300; // 5 minutes
const NONCE_TTL_MS = MAX_TIMESTAMP_DRIFT_SECONDS * 1000;
const MAX_NONCE_CACHE_SIZE = 5000;

// In-memory replay protection cache: nonce -> expiryEpochMs
const seenNonces = new Map();

function pruneExpiredNonces(nowMs = Date.now()) {
  for (const [nonce, expiresAt] of seenNonces.entries()) {
    if (expiresAt <= nowMs) {
      seenNonces.delete(nonce);
    }
  }
}

export function clearMigrationNonceCacheForTesting() {
  seenNonces.clear();
}

function normalizeTimestampToSeconds(rawTimestamp) {
  const numeric = Number(rawTimestamp);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  // Support both Unix seconds (10 digits) and milliseconds (13 digits)
  return numeric > 1e12 ? Math.floor(numeric / 1000) : Math.floor(numeric);
}

export function verifyMigrationHmac(req, res, next) {
  const rawSecret = Object.prototype.hasOwnProperty.call(process.env, 'MIGRATION_SIGNING_SECRET')
    ? process.env.MIGRATION_SIGNING_SECRET
    : env.MIGRATION_SIGNING_SECRET;
  const secret = String(rawSecret || '').trim();

  if (!secret || secret.length < 32) {
    logger.error({
      msg: '[MigrationAuth] MIGRATION_SIGNING_SECRET is missing or shorter than 32 characters',
      url: req.originalUrl,
    });
    return sendError(res, 'Internal migration endpoint is not configured', [], 503);
  }

  const rawTimestamp = req.headers['x-migration-timestamp'];
  const nonce = req.headers['x-migration-nonce'];
  const rawSignature = req.headers['x-migration-signature'];

  if (
    typeof rawTimestamp !== 'string' ||
    typeof nonce !== 'string' ||
    typeof rawSignature !== 'string'
  ) {
    return sendError(res, 'Missing required migration authentication headers', [], 401);
  }

  const tsSeconds = normalizeTimestampToSeconds(rawTimestamp);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (tsSeconds === null || Math.abs(nowSeconds - tsSeconds) > MAX_TIMESTAMP_DRIFT_SECONDS) {
    return sendError(res, 'Migration request timestamp is invalid or expired', [], 401);
  }

  const cleanNonce = nonce.trim();
  if (cleanNonce.length < 16 || cleanNonce.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(cleanNonce)) {
    return sendError(res, 'Invalid migration request nonce', [], 401);
  }

  const cleanedSig = rawSignature.trim().replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(cleanedSig)) {
    return sendError(res, 'Malformed migration signature', [], 401);
  }

  const reqPath = (req.originalUrl || `${req.baseUrl || ''}${req.path || ''}`).split('?')[0];
  const rawBody =
    typeof req.rawBody === 'string'
      ? req.rawBody
      : req.body && Object.keys(req.body).length > 0
        ? JSON.stringify(req.body)
        : '';

  const expectedHex = signMigrationRequest({
    secret,
    method: req.method,
    path: reqPath,
    timestamp: rawTimestamp.trim(),
    nonce: cleanNonce,
    rawBody,
  });

  const providedBuf = Buffer.from(cleanedSig.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');

  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    logger.warn({
      msg: '[MigrationAuth] Invalid HMAC signature attempt',
      path: reqPath,
      ip: req.ip,
    });
    return sendError(res, 'Invalid migration signature', [], 401);
  }

  // Replay protection: reject previously used nonces within TTL window
  const nowMs = Date.now();
  pruneExpiredNonces(nowMs);
  if (seenNonces.has(cleanNonce)) {
    logger.warn({
      msg: '[MigrationAuth] Replay attack blocked (duplicate nonce)',
      path: reqPath,
      ip: req.ip,
    });
    return sendError(res, 'Replay detected: migration nonce already used', [], 401);
  }

  if (seenNonces.size >= MAX_NONCE_CACHE_SIZE) {
    const oldestKey = seenNonces.keys().next().value;
    if (oldestKey) seenNonces.delete(oldestKey);
  }
  seenNonces.set(cleanNonce, nowMs + NONCE_TTL_MS);

  return next();
}
