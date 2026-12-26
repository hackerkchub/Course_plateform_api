import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import env from '../../config/env.js';

export class CertificateStorageError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.name = 'CertificateStorageError';
    this.statusCode = statusCode;
  }
}

export const PRIVATE_CERTIFICATE_URL_PREFIX = '/private/certificates/';
export const MAX_CERTIFICATE_PDF_BYTES = 15 * 1024 * 1024; // 15 MB hard ceiling

export function getPrivateCertificateRootDir() {
  return path.resolve(process.cwd(), env.UPLOAD_DIR, 'private', 'certificates');
}

/**
 * Computes lowercase hex SHA-256 digest of a Buffer.
 * @param {Buffer} buffer
 * @returns {string}
 */
export function computePdfSha256(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new CertificateStorageError('PDF payload must be a Buffer for hashing', 400);
  }
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Generates an unpredictable, collision-resistant relative storage path under /private/certificates/.
 * @param {string} [certificateNumber]
 * @param {Date} [now]
 * @returns {string}
 */
export function generatePrivateCertificateStoragePath(certificateNumber = 'cert', now = new Date()) {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const safePrefix = String(certificateNumber || 'cert')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24) || 'cert';
  const uuid = crypto.randomUUID();
  return `${PRIVATE_CERTIFICATE_URL_PREFIX}${year}/${month}/${safePrefix}-${uuid}.pdf`;
}

/**
 * Resolves a logical /private/certificates/... path to an absolute disk path inside
 * <UPLOAD_DIR>/private/certificates/, strictly blocking directory traversal or escape.
 * @param {string} storagePath
 * @returns {string}
 */
export function resolvePrivateCertificateDiskPath(storagePath) {
  if (!storagePath || typeof storagePath !== 'string') {
    throw new CertificateStorageError('Certificate storage path is required', 400);
  }

  const trimmed = storagePath.trim();
  if (trimmed.includes('..') || trimmed.includes('\0') || trimmed.includes('\\')) {
    throw new CertificateStorageError('Invalid certificate storage path detected', 400);
  }

  if (!trimmed.startsWith(PRIVATE_CERTIFICATE_URL_PREFIX)) {
    throw new CertificateStorageError(
      'Invalid certificate storage prefix; private certificate PDFs must reside under /private/certificates/',
      400
    );
  }

  const relSegment = trimmed.slice(PRIVATE_CERTIFICATE_URL_PREFIX.length);
  if (!relSegment || relSegment.startsWith('/')) {
    throw new CertificateStorageError('Malformed private certificate relative path', 400);
  }

  const privateRoot = getPrivateCertificateRootDir();
  const resolved = path.resolve(privateRoot, relSegment);

  if (resolved !== privateRoot && !resolved.startsWith(`${privateRoot}${path.sep}`)) {
    throw new CertificateStorageError('Access denied: Path escapes private certificate storage root', 403);
  }

  return resolved;
}

/**
 * Ensures the private certificate root directory exists and is writable.
 * @returns {Promise<string>}
 */
export async function verifyPrivateStorageWritable() {
  const privateRoot = getPrivateCertificateRootDir();
  try {
    await fs.promises.mkdir(privateRoot, { recursive: true, mode: 0o750 });
    await fs.promises.access(privateRoot, fs.constants.W_OK | fs.constants.R_OK);
    return privateRoot;
  } catch (err) {
    throw new CertificateStorageError(
      `Private certificate storage directory is not writable (${privateRoot}): ${err.message}`,
      500
    );
  }
}

/**
 * Atomically persists an issued certificate PDF into private storage using a temp file + rename.
 * Refuses to overwrite an already-existing issued PDF file.
 * @param {object} params
 * @param {Buffer} params.pdfBuffer
 * @param {string} [params.certificateNumber]
 * @param {string|null} [params.targetStoragePath]
 * @param {string|null} [params.existingStoragePath]
 * @returns {Promise<{ storagePath: string, diskPath: string, sha256: string, sizeBytes: number }>}
 */
export async function storePrivateCertificatePdf({
  pdfBuffer,
  certificateNumber = 'cert',
  targetStoragePath = null,
  existingStoragePath = null,
}) {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length < 8) {
    throw new CertificateStorageError('Generated certificate payload is invalid or empty', 400);
  }
  if (pdfBuffer.length > MAX_CERTIFICATE_PDF_BYTES) {
    throw new CertificateStorageError(
      `Generated PDF exceeds maximum allowed size (${MAX_CERTIFICATE_PDF_BYTES} bytes)`,
      400
    );
  }
  if (pdfBuffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new CertificateStorageError('Generated buffer is not a valid PDF document', 400);
  }

  // Immutable protection: never overwrite an already stored certificate PDF
  if (existingStoragePath) {
    const existingDiskPath = resolvePrivateCertificateDiskPath(existingStoragePath);
    if (fs.existsSync(existingDiskPath)) {
      throw new CertificateStorageError(
        'Issued certificate PDF already exists on disk and cannot be overwritten',
        409
      );
    }
  }

  await verifyPrivateStorageWritable();

  const storagePath = targetStoragePath
    ? targetStoragePath
    : generatePrivateCertificateStoragePath(certificateNumber);
  const destPath = resolvePrivateCertificateDiskPath(storagePath);

  if (fs.existsSync(destPath)) {
    throw new CertificateStorageError(
      'Destination certificate PDF file already exists and cannot be overwritten',
      409
    );
  }

  const destDir = path.dirname(destPath);
  await fs.promises.mkdir(destDir, { recursive: true, mode: 0o750 });

  const tmpPath = path.join(destDir, `.tmp-${crypto.randomUUID()}.pdf`);
  let fileHandle = null;

  try {
    // Exclusive temp creation ('wx') guarantees no symlink/race collision
    fileHandle = await fs.promises.open(tmpPath, 'wx', 0o640);
    await fileHandle.writeFile(pdfBuffer);
    await fileHandle.sync();
    await fileHandle.close();
    fileHandle = null;

    if (fs.existsSync(destPath)) {
      throw new CertificateStorageError(
        'Destination certificate PDF appeared concurrently; refusing overwrite',
        409
      );
    }

    await fs.promises.rename(tmpPath, destPath);

    // Compute integrity hash from final persisted file bytes
    const finalBytes = await fs.promises.readFile(destPath);
    const sha256 = computePdfSha256(finalBytes);

    return {
      storagePath,
      diskPath: destPath,
      sha256,
      sizeBytes: finalBytes.length,
    };
  } catch (err) {
    if (fileHandle) {
      await fileHandle.close().catch(() => {});
    }
    await fs.promises.unlink(tmpPath).catch(() => {});
    if (err instanceof CertificateStorageError) {
      throw err;
    }
    throw new CertificateStorageError(`Failed to persist private certificate PDF: ${err.message}`, 500);
  }
}

/**
 * Reads a persisted private certificate PDF and verifies optional SHA-256 checksum.
 * @param {string} storagePath
 * @param {string|null} [expectedSha256]
 * @returns {Promise<{ buffer: Buffer, diskPath: string, sha256: string, sizeBytes: number }>}
 */
export async function readPrivateCertificatePdf(storagePath, expectedSha256 = null) {
  const diskPath = resolvePrivateCertificateDiskPath(storagePath);

  if (!fs.existsSync(diskPath)) {
    throw new CertificateStorageError('Stored certificate PDF file not found on disk', 404);
  }

  const buffer = await fs.promises.readFile(diskPath);
  const sha256 = computePdfSha256(buffer);

  if (expectedSha256 && sha256 !== String(expectedSha256).trim().toLowerCase()) {
    throw new CertificateStorageError(
      'Certificate PDF integrity check failed (SHA-256 mismatch)',
      500
    );
  }

  return {
    buffer,
    diskPath,
    sha256,
    sizeBytes: buffer.length,
  };
}

/**
 * Safely removes an orphan PDF strictly inside private certificate storage (e.g. TX rollback cleanup).
 * Never operates outside /private/certificates/.
 * @param {string|null} storagePath
 * @returns {Promise<boolean>}
 */
export async function removeUncommittedPrivatePdf(storagePath) {
  if (!storagePath) return false;
  try {
    const diskPath = resolvePrivateCertificateDiskPath(storagePath);
    if (fs.existsSync(diskPath)) {
      await fs.promises.unlink(diskPath);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
