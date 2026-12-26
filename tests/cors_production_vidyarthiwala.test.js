import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { env } from '../src/config/env.js';
import { enableMockMode, disableMockMode, setMockPool } from '../src/config/db.js';
import { isAllowedCorsOrigin } from '../src/middleware/security.js';
import { getCookieOptions } from '../src/utils/token.js';
import {
  setGoogleTokenVerifierForTesting,
  resetGoogleTokenVerifierForTesting,
} from '../src/config/google.js';
import app from '../src/app.js';

describe('Vidyarthiwala Production CORS & Auth Compatibility Suite', () => {
  let server;
  let baseUrl;

  const origNodeEnv = env.NODE_ENV;
  const origFrontendUrl = env.FRONTEND_URL;
  const origCorsExtra = env.CORS_ALLOWED_ORIGINS;
  const origCookieDomain = env.COOKIE_DOMAIN;

  const mockUser = {
    id: 777,
    google_id: 'google-777',
    name: 'Vidyarthi Learner',
    email: 'learner@vidyarthiwala.live',
    avatar_url: null,
    phone: null,
    phone_verified: 0,
    role: 'user',
    status: 'active',
    created_at: new Date().toISOString(),
  };

  before(async () => {
    enableMockMode();
    setMockPool({
      async query(sql) {
        const q = String(sql).toLowerCase();
        if (q.includes('from users') && q.includes('where')) {
          return [[mockUser], []];
        }
        if (q.includes('update users')) {
          return [{ affectedRows: 1 }, []];
        }
        if (q.includes('insert into refresh_tokens')) {
          return [{ insertId: 10 }, []];
        }
        if (q.includes('update refresh_tokens')) {
          return [{ affectedRows: 1 }, []];
        }
        return [[], []];
      },
    });

    env.NODE_ENV = 'production';
    env.FRONTEND_URL = 'https://vidyarthiwala.live';
    env.CORS_ALLOWED_ORIGINS = undefined;
    env.COOKIE_DOMAIN = undefined;

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    env.NODE_ENV = origNodeEnv;
    env.FRONTEND_URL = origFrontendUrl;
    env.CORS_ALLOWED_ORIGINS = origCorsExtra;
    env.COOKIE_DOMAIN = origCookieDomain;

    resetGoogleTokenVerifierForTesting();
    setMockPool(null);
    disableMockMode();

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. Allows https://vidyarthiwala.live and https://www.vidyarthiwala.live in production even if FRONTEND_URL defaults to localhost or guidexa.in', () => {
    assert.equal(isAllowedCorsOrigin('https://vidyarthiwala.live', 'production', 'http://localhost:3000'), true);
    assert.equal(isAllowedCorsOrigin('https://www.vidyarthiwala.live', 'production', 'http://localhost:3000'), true);
    assert.equal(isAllowedCorsOrigin('https://vidyarthiwala.live', 'production', 'https://guidexa.in'), true);
    assert.equal(isAllowedCorsOrigin('http://localhost:3000', 'production', 'http://localhost:3000'), false);
    assert.equal(isAllowedCorsOrigin('https://evil.example.com', 'production', 'https://vidyarthiwala.live'), false);
  });

  it('2. Allows live HTTP GET from https://vidyarthiwala.live with single ACAO header and credentials=true', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://vidyarthiwala.live' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://vidyarthiwala.live');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const exposeHeaders = (res.headers.get('access-control-expose-headers') || '').toLowerCase();
    assert.ok(exposeHeaders.includes('content-disposition'), 'Expected Content-Disposition in exposedHeaders');

    const rawKeys = [];
    for (const [k] of res.headers.entries()) {
      if (k.toLowerCase() === 'access-control-allow-origin') rawKeys.push(k);
    }
    assert.equal(rawKeys.length, 1);
  });

  it('3. Allows live HTTP GET from https://www.vidyarthiwala.live with exact echoed origin', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://www.vidyarthiwala.live' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://www.vidyarthiwala.live');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  });

  it('4. Responds 204 to OPTIONS preflight with required methods and headers (including Accept)', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://vidyarthiwala.live',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, Authorization, Accept, X-Requested-With',
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://vidyarthiwala.live');
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true');

    const methods = res.headers.get('access-control-allow-methods') || '';
    for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      assert.ok(methods.includes(m), `Missing allowed method ${m}`);
    }

    const headers = (res.headers.get('access-control-allow-headers') || '').toLowerCase();
    for (const h of ['content-type', 'authorization', 'accept', 'x-requested-with']) {
      assert.ok(headers.includes(h), `Missing allowed header ${h}`);
    }
  });

  it('5. Rejects unauthorized origin with 403 JSON error and no ACAO header', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://unauthorized-attacker.example.com' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.message, 'Not allowed by CORS');
  });

  it('6. Supports Google OAuth login, credentialed session cookie persistence (/api/auth/me), and logout across CORS', async () => {
    setGoogleTokenVerifierForTesting(async () => ({
      google_id: 'google-777',
      email: mockUser.email,
      name: mockUser.name,
      avatar_url: null,
      email_verified: true,
    }));

    // Production cookie options check
    const cookieOpts = getCookieOptions(false);
    assert.equal(cookieOpts.httpOnly, true);
    assert.equal(cookieOpts.secure, true);
    assert.equal(cookieOpts.sameSite, 'lax');
    assert.equal(cookieOpts.path, '/');
    assert.equal(cookieOpts.domain, '.vidyarthiwala.live');

    const loginRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: {
        Origin: 'https://vidyarthiwala.live',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ id_token: 'mock-valid-google-token' }),
    });

    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers.get('access-control-allow-origin'), 'https://vidyarthiwala.live');
    assert.equal(loginRes.headers.get('access-control-allow-credentials'), 'true');

    const setCookies = typeof loginRes.headers.getSetCookie === 'function'
      ? loginRes.headers.getSetCookie()
      : [];
    assert.ok(setCookies.some((c) => c.startsWith('access_token=')), 'access_token cookie must be issued');
    assert.ok(setCookies.some((c) => c.startsWith('refresh_token=')), 'refresh_token cookie must be issued');
    assert.ok(setCookies.every((c) => /HttpOnly/i.test(c) && /Secure/i.test(c) && /SameSite=Lax/i.test(c)));

    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Origin: 'https://www.vidyarthiwala.live',
        Cookie: cookieHeader,
        Accept: 'application/json',
      },
    });

    assert.equal(meRes.status, 200);
    assert.equal(meRes.headers.get('access-control-allow-origin'), 'https://www.vidyarthiwala.live');
    assert.equal(meRes.headers.get('access-control-allow-credentials'), 'true');
    const meBody = await meRes.json();
    assert.equal(meBody.success, true);
    assert.equal(meBody.data.email, mockUser.email);

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'https://vidyarthiwala.live',
        Cookie: cookieHeader,
      },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.headers.get('access-control-allow-origin'), 'https://vidyarthiwala.live');
  });
});
