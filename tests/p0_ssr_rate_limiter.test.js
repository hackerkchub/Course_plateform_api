import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import request from 'supertest';

import { env } from '../src/config/env.js';
import { isValidInternalSsrRequest } from '../src/middleware/rateLimiter.js';
import { sendError } from '../src/utils/response.js';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';

function signSsrHeaders(method, pathWithQuery, secret = TEST_SECRET, timestamp = Math.floor(Date.now() / 1000)) {
  const payload = `${timestamp}:${method.toUpperCase()}:${pathWithQuery}`;
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    'x-ssr-timestamp': String(timestamp),
    'x-ssr-signature': signature,
  };
}

describe('P0-1 Backend Internal SSR Rate-Limiter Exemption Security & Behavior', () => {
  const origEnvSecret = process.env.INTERNAL_SSR_SECRET;
  const origConfigSecret = env.INTERNAL_SSR_SECRET;

  before(() => {
    process.env.INTERNAL_SSR_SECRET = TEST_SECRET;
    env.INTERNAL_SSR_SECRET = TEST_SECRET;
  });

  after(() => {
    if (origEnvSecret === undefined) {
      delete process.env.INTERNAL_SSR_SECRET;
    } else {
      process.env.INTERNAL_SSR_SECRET = origEnvSecret;
    }
    env.INTERNAL_SSR_SECRET = origConfigSecret;
  });

  it('1. Approves valid HMAC-signed public GET catalog SSR requests without cookies/Authorization', () => {
    const req = {
      method: 'GET',
      originalUrl: '/api/courses?limit=9',
      headers: signSsrHeaders('GET', '/api/courses?limit=9'),
    };
    assert.equal(isValidInternalSsrRequest(req), true);
  });

  it('2. Fails closed when INTERNAL_SSR_SECRET is unset or shorter than 32 chars', () => {
    process.env.INTERNAL_SSR_SECRET = 'short-secret';
    const req = {
      method: 'GET',
      originalUrl: '/api/courses',
      headers: signSsrHeaders('GET', '/api/courses', 'short-secret'),
    };
    assert.equal(isValidInternalSsrRequest(req), false);
    process.env.INTERNAL_SSR_SECRET = TEST_SECRET;
  });

  it('3. Rejects spoofed, mismatched-path, or expired-timestamp signatures', () => {
    const expiredTs = Math.floor(Date.now() / 1000) - 300;
    assert.equal(
      isValidInternalSsrRequest({
        method: 'GET',
        originalUrl: '/api/courses',
        headers: signSsrHeaders('GET', '/api/courses', TEST_SECRET, expiredTs),
      }),
      false
    );

    assert.equal(
      isValidInternalSsrRequest({
        method: 'GET',
        originalUrl: '/api/courses?limit=50',
        headers: signSsrHeaders('GET', '/api/courses?limit=9'),
      }),
      false
    );

    assert.equal(
      isValidInternalSsrRequest({
        method: 'GET',
        originalUrl: '/api/courses',
        headers: {
          'x-ssr-timestamp': String(Math.floor(Date.now() / 1000)),
          'x-ssr-signature': 'a'.repeat(64),
        },
      }),
      false
    );
  });

  it('4. Rejects non-GET methods, cookie/Authorization headers, and private/auth/eligibility paths even with valid HMAC', () => {
    for (const badReq of [
      {
        method: 'POST',
        originalUrl: '/api/courses',
        headers: signSsrHeaders('POST', '/api/courses'),
      },
      {
        method: 'GET',
        originalUrl: '/api/courses',
        headers: { ...signSsrHeaders('GET', '/api/courses'), cookie: 'access_token=abc' },
      },
      {
        method: 'GET',
        originalUrl: '/api/courses',
        headers: { ...signSsrHeaders('GET', '/api/courses'), authorization: 'Bearer tok' },
      },
      {
        method: 'GET',
        originalUrl: '/api/auth/me',
        headers: signSsrHeaders('GET', '/api/auth/me'),
      },
      {
        method: 'GET',
        originalUrl: '/api/student/dashboard',
        headers: signSsrHeaders('GET', '/api/student/dashboard'),
      },
      {
        method: 'GET',
        originalUrl: '/api/admin/courses',
        headers: signSsrHeaders('GET', '/api/admin/courses'),
      },
      {
        method: 'GET',
        originalUrl: '/api/courses/12/eligibility',
        headers: signSsrHeaders('GET', '/api/courses/12/eligibility'),
      },
    ]) {
      assert.equal(isValidInternalSsrRequest(badReq), false);
    }
  });

  it('5. Enforces 429 on public/unauthenticated bursts while allowing verified SSR bursts seamlessly', async () => {
    const testApp = express();
    const tightLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 2,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => isValidInternalSsrRequest(req),
      handler: (_req, res) => sendError(res, 'Too many requests', [], 429),
    });

    testApp.use('/api', tightLimiter);
    testApp.get('/api/courses', (_req, res) => res.json({ success: true, data: [] }));
    testApp.get('/api/auth/me', (_req, res) => res.status(401).json({ success: false }));

    // Unauthenticated public requests hit 429 on 3rd call
    await request(testApp).get('/api/courses').expect(200);
    await request(testApp).get('/api/courses').expect(200);
    await request(testApp).get('/api/courses').expect(429);

    // Spoofed SSR headers are STILL blocked with 429
    await request(testApp)
      .get('/api/courses')
      .set('x-ssr-timestamp', String(Math.floor(Date.now() / 1000)))
      .set('x-ssr-signature', '0'.repeat(64))
      .expect(429);

    // Verified signed public SSR requests bypass general limiter cleanly across 10 consecutive requests
    for (let i = 0; i < 10; i += 1) {
      const headers = signSsrHeaders('GET', '/api/courses');
      await request(testApp).get('/api/courses').set(headers).expect(200);
    }

    // Even with valid signature, /api/auth/me is NOT exempted and returns 429 after limit
    const authHeaders = signSsrHeaders('GET', '/api/auth/me');
    await request(testApp).get('/api/auth/me').set(authHeaders).expect(429);
  });
});
