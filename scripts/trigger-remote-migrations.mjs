import crypto from 'node:crypto';
import process from 'node:process';
import { signMigrationRequest } from '../src/modules/internal/migrations.signing.js';

function getRequiredBaseUrl() {
  const raw = (process.env.PROD_API_URL || process.env.API_BASE_URL || 'https://api.vidyarthiwala.live').trim();
  return raw.replace(/\/+$/, '').replace(/\/api$/, '');
}

function getSigningSecret() {
  const secret = (process.env.MIGRATION_SIGNING_SECRET || '').trim();
  if (!secret || secret.length < 32) {
    throw new Error('MIGRATION_SIGNING_SECRET must be configured and at least 32 characters long.');
  }
  return secret;
}

async function signedRequest({ baseUrl, secret, method, endpointPath, bodyObj = null }) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(16).toString('hex');
  const rawBody = bodyObj !== null ? JSON.stringify(bodyObj) : '';
  const signature = signMigrationRequest({
    secret,
    method,
    path: endpointPath,
    timestamp,
    nonce,
    rawBody,
  });

  const headers = {
    'x-migration-timestamp': timestamp,
    'x-migration-nonce': nonce,
    'x-migration-signature': signature,
  };
  if (rawBody) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${endpointPath}`, {
    method,
    headers,
    body: rawBody || undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 300) };
  }

  return { status: res.status, ok: res.ok, body: json };
}

async function checkHealth(baseUrl) {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthJson = await healthRes.json().catch(() => ({}));
  if (!healthRes.ok || !healthJson?.success) {
    throw new Error(`Health check failed (HTTP ${healthRes.status}): ${JSON.stringify(healthJson)}`);
  }

  const dbRes = await fetch(`${baseUrl}/api/health/db`);
  const dbJson = await dbRes.json().catch(() => ({}));
  if (!dbRes.ok || dbJson?.data?.status !== 'up') {
    throw new Error(`Database health check failed (HTTP ${dbRes.status}): ${JSON.stringify(dbJson)}`);
  }

  console.log(`✅ Health & DB checks passed on ${baseUrl} (db=${dbJson.data.database}, latency=${dbJson.data.latencyMs}ms)`);
}

async function waitForEndpointReady(baseUrl, secret, maxAttempts = 18, delayMs = 5000) {
  console.log(`⏳ Triggering Passenger warm-up & waiting for ${baseUrl}/api/internal/migrations/status...`);
  try {
    await fetch(`${baseUrl}/api/health`);
  } catch {
    // Ignore transient warm-up error while Passenger recycles worker
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await signedRequest({
        baseUrl,
        secret,
        method: 'GET',
        endpointPath: '/api/internal/migrations/status',
      });

      if (res.ok) {
        console.log(`✅ New backend code active (attempt ${attempt}/${maxAttempts}). Pending migrations: ${res.body?.data?.pendingCount ?? 'unknown'}`);
        return res.body;
      }

      if (res.status === 401 || res.status === 403) {
        throw new Error(`Migration endpoint rejected request (HTTP ${res.status}): ${JSON.stringify(res.body)}`);
      }

      if (res.status === 503 && res.body?.message === 'Internal migration endpoint is not configured') {
        throw new Error(`Migration endpoint is unconfigured on target server (set MIGRATION_SIGNING_SECRET in cPanel env & restart): ${JSON.stringify(res.body)}`);
      }

      console.log(`   Attempt ${attempt}/${maxAttempts}: HTTP ${res.status} — waiting ${delayMs / 1000}s...`);
    } catch (err) {
      if (err.message.includes('rejected request') || err.message.includes('unconfigured on target server')) {
        throw err;
      }
      console.log(`   Attempt ${attempt}/${maxAttempts}: ${err.message} — waiting ${delayMs / 1000}s...`);
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  throw new Error(`Timed out waiting for ${baseUrl}/api/internal/migrations/status after ${maxAttempts} attempts.`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const baseUrl = getRequiredBaseUrl();

  if (args.has('--health-only')) {
    await checkHealth(baseUrl);
    return;
  }

  const secret = getSigningSecret();

  if (args.has('--wait-ready')) {
    await waitForEndpointReady(baseUrl, secret);
    return;
  }

  if (args.has('--dry-run')) {
    const res = await signedRequest({
      baseUrl,
      secret,
      method: 'POST',
      endpointPath: '/api/internal/migrations/run',
      bodyObj: { dryRun: true },
    });
    if (!res.ok) {
      throw new Error(`Remote dry-run failed (HTTP ${res.status}): ${JSON.stringify(res.body)}`);
    }
    console.log('✅ Remote migration dry-run result:', JSON.stringify(res.body, null, 2));
    return;
  }

  // Default / --run: wait for Passenger reload, run pending migrations, then verify health
  await waitForEndpointReady(baseUrl, secret);

  console.log('🚀 Executing pending production migrations via signed endpoint...');
  const runRes = await signedRequest({
    baseUrl,
    secret,
    method: 'POST',
    endpointPath: '/api/internal/migrations/run',
    bodyObj: { dryRun: false },
  });

  if (!runRes.ok) {
    throw new Error(`Remote migration execution failed (HTTP ${runRes.status}): ${JSON.stringify(runRes.body)}`);
  }

  console.log('✅ Migration execution succeeded:', JSON.stringify(runRes.body, null, 2));
  await checkHealth(baseUrl);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Remote migration trigger failed:', err.message);
    process.exit(1);
  });
