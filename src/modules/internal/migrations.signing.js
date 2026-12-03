import crypto from 'node:crypto';

export function buildMigrationCanonicalPayload({ method, path, timestamp, nonce, rawBody = '' }) {
  const bodyHash = crypto
    .createHash('sha256')
    .update(typeof rawBody === 'string' ? rawBody : '', 'utf8')
    .digest('hex');

  return [
    String(method || 'POST').toUpperCase(),
    String(path || ''),
    String(timestamp || ''),
    String(nonce || ''),
    bodyHash,
  ].join('\n');
}

export function signMigrationRequest({ secret, method, path, timestamp, nonce, rawBody = '' }) {
  const canonical = buildMigrationCanonicalPayload({ method, path, timestamp, nonce, rawBody });
  return crypto.createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}
