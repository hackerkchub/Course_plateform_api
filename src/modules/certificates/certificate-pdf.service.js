/**
 * Certificate PDF Rendering Service & Engine Registry
 *
 * Current active engine: 'legacy-static-v1' (zero-dependency pure Node.js PDF 1.4 generator).
 * Reserved engine hook: 'pdfkit-qr-v1' (for upcoming dynamic JSON template + PDFKit + QRCode renderer).
 *
 * Note: Do NOT introduce Chromium/Puppeteer as the server renderer; shared cPanel Node.js
 * hosting requires pure-Node PDF generation (PDFKit + QRCode in Phase B).
 */

import {
  BRAND_CONFIG,
  getCertificatePrefix,
  getCertificateVerificationUrl,
} from '../../config/brand.js';
import {
  CERTIFICATE_PAGE_SPEC,
  DEFAULT_PDF_ENGINE,
  PDFKIT_QR_ENGINE,
  sanitizePdfTextValue,
} from './certificate-pdf.constants.js';
import { renderPdfKitCertificate } from './certificate-pdfkit.renderer.js';

export {
  CERTIFICATE_PAGE_SPEC,
  DEFAULT_PDF_ENGINE,
  PDFKIT_QR_ENGINE,
  sanitizePdfTextValue,
};

const pdfRendererRegistry = new Map();

function escapePdfText(str) {
  if (!str) return '';
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Builds a normalized, canonical payload shared between legacy static PDF rendering
 * and future dynamic PDFKit + QRCode template rendering.
 * @param {object} certificate
 * @param {object} [options]
 * @returns {object}
 */
export function buildCertificateRenderPayload(certificate = {}, options = {}) {
  const defaultPrefix = getCertificatePrefix();
  const certNumber = certificate.certificate_number || `${defaultPrefix}-CERT`;
  const verificationToken = certificate.verification_token || null;
  const verificationUrl =
    certificate.verification_url ||
    getCertificateVerificationUrl(verificationToken || certNumber);

  return {
    certificate_number: String(certNumber),
    verification_token: verificationToken,
    verification_url: verificationUrl,
    qr_payload: verificationUrl,
    student_name: String(certificate.student_name_snapshot || 'Valued Learner'),
    course_name: String(certificate.course_name_snapshot || 'Course'),
    certificate_type: String(certificate.certificate_type || 'Certificate of Completion'),
    organization_name: String(
      certificate.organization_snapshot || BRAND_CONFIG.organizationSnapshot
    ),
    instructor_name: String(certificate.instructor_name_snapshot || 'Course Academic Team'),
    duration_or_grade: sanitizePdfTextValue(
      certificate.duration_or_grade ?? certificate.render_snapshot_json?.duration_or_grade ?? ''
    ),
    course_completed_at: certificate.course_completed_at || null,
    issued_at: certificate.issued_at || null,
    template_version: options.templateVersion || null,
    design_json: options.designJson || null,
    page_spec: options.pageSpec || CERTIFICATE_PAGE_SPEC.A4_LANDSCAPE,
  };
}

/**
 * Legacy zero-dependency PDF 1.4 generator preserved for backward compatibility.
 * Generates A4 landscape certificates (842 x 595 pt) using standard Type 1 Helvetica fonts.
 * @param {object} payload - Normalized render payload from buildCertificateRenderPayload
 * @returns {Buffer}
 */
export function renderLegacyStaticCertificatePdf(payload) {
  const studentName = escapePdfText(payload.student_name);
  const courseName = escapePdfText(payload.course_name);
  const certNumber = escapePdfText(payload.certificate_number);
  const orgName = escapePdfText(payload.organization_name);
  const verificationUrl = escapePdfText(payload.verification_url);
  const instructorName = escapePdfText(payload.instructor_name);

  const completionDate = payload.course_completed_at
    ? new Date(payload.course_completed_at).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const issueDate = payload.issued_at
    ? new Date(payload.issued_at).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const streamLines = [
    'q',
    '0.1 0.2 0.45 RG',
    '8 w',
    '30 30 782 535 re S',
    '0.75 0.6 0.2 RG',
    '2 w',
    '40 40 762 515 re S',
    'Q',

    'BT',
    '/F2 16 Tf',
    '0.2 0.25 0.35 rg',
    '1 0 0 1 70 510 Tm',
    `(${orgName}) Tj`,
    'ET',

    'BT',
    '/F2 32 Tf',
    '0.08 0.18 0.42 rg',
    '1 0 0 1 190 440 Tm',
    '(CERTIFICATE OF COMPLETION) Tj',
    'ET',

    'BT',
    '/F1 14 Tf',
    '0.4 0.45 0.5 rg',
    '1 0 0 1 315 395 Tm',
    '(This is proudly presented to) Tj',
    'ET',

    'BT',
    '/F2 26 Tf',
    '0.1 0.1 0.15 rg',
    '1 0 0 1 120 345 Tm',
    `(${studentName}) Tj`,
    'ET',

    'q',
    '0.75 0.6 0.2 RG',
    '1.5 w',
    '120 335 m 722 335 l S',
    'Q',

    'BT',
    '/F1 13 Tf',
    '0.3 0.35 0.4 rg',
    '1 0 0 1 120 295 Tm',
    '(for successfully fulfilling all curriculum requirements, lessons, and evaluations for) Tj',
    'ET',

    'BT',
    '/F2 20 Tf',
    '0.08 0.18 0.42 rg',
    '1 0 0 1 120 255 Tm',
    `(${courseName}) Tj`,
    'ET',

    'BT',
    '/F2 11 Tf',
    '0.2 0.2 0.2 rg',
    '1 0 0 1 120 160 Tm',
    `(${instructorName}) Tj`,
    '/F1 10 Tf',
    '0.4 0.4 0.4 rg',
    '1 0 0 1 120 145 Tm',
    '(Course Instructor / Academic Dean) Tj',
    'ET',

    'BT',
    '/F2 11 Tf',
    '0.2 0.2 0.2 rg',
    '1 0 0 1 540 160 Tm',
    `(${completionDate}) Tj`,
    '/F1 10 Tf',
    '0.4 0.4 0.4 rg',
    '1 0 0 1 540 145 Tm',
    '(Date of Completion) Tj',
    'ET',

    'BT',
    '/F1 9 Tf',
    '0.45 0.5 0.55 rg',
    '1 0 0 1 120 75 Tm',
    `(Certificate Number: ${certNumber}   |   Issued: ${issueDate}   |   Status: Verified) Tj`,
    '1 0 0 1 120 60 Tm',
    `(Official Verification: ${verificationUrl}) Tj`,
    'ET',
  ];

  const contentStream = streamLines.join('\n');
  const streamLength = Buffer.byteLength(contentStream, 'latin1');

  const objects = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj'
  );
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');
  objects.push(`6 0 obj\n<< /Length ${streamLength} >>\nstream\n${contentStream}\nendstream\nendobj`);

  let output = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(output, 'latin1'));
    output += objects[i] + '\n';
  }

  const xrefOffset = Buffer.byteLength(output, 'latin1');
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;

  for (let i = 0; i < offsets.length; i++) {
    const offStr = String(offsets[i]).padStart(10, '0');
    output += `${offStr} 00000 n \n`;
  }

  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(output, 'latin1');
}

/**
 * Registers a named certificate PDF renderer adapter (e.g., future 'pdfkit-qr-v1').
 * @param {string} engineName
 * @param {(payload: object, options?: object) => Buffer | Promise<Buffer>} rendererFn
 */
export function registerCertificatePdfRenderer(engineName, rendererFn) {
  if (!engineName || typeof engineName !== 'string') {
    throw new Error('PDF renderer engine name must be a non-empty string');
  }
  if (typeof rendererFn !== 'function') {
    throw new Error('PDF renderer must be a function');
  }
  pdfRendererRegistry.set(engineName, rendererFn);
}

export function getRegisteredPdfRenderers() {
  return Array.from(pdfRendererRegistry.keys());
}

// Register default pure-Node legacy renderer & Batch B2 PDFKit+QRCode renderer
registerCertificatePdfRenderer(DEFAULT_PDF_ENGINE, (payload) =>
  renderLegacyStaticCertificatePdf(payload)
);
registerCertificatePdfRenderer(PDFKIT_QR_ENGINE, (payload, options) =>
  renderPdfKitCertificate(payload, options)
);

/**
 * Synchronous backward-compatible PDF generator using the legacy static engine.
 * @param {object} certificate
 * @param {object} [options]
 * @returns {Buffer}
 */
export function generateCertificatePdf(certificate, options = {}) {
  const payload = buildCertificateRenderPayload(certificate, options);
  return renderLegacyStaticCertificatePdf(payload);
}

/**
 * Async renderer dispatch entry point prepared for upcoming PDFKit + QRCode renderers.
 * Falls back cleanly to 'legacy-static-v1' when no dynamic engine is selected.
 * @param {object} certificate
 * @param {object} [options]
 * @returns {Promise<Buffer>}
 */
export async function renderCertificatePdf(certificate, options = {}) {
  const engine = options.engine || DEFAULT_PDF_ENGINE;
  const renderer = pdfRendererRegistry.get(engine);
  if (!renderer) {
    const err = new Error(`Certificate PDF engine '${engine}' is not registered`);
    err.statusCode = 500;
    throw err;
  }

  const payload = buildCertificateRenderPayload(certificate, options);
  const buffer = await renderer(payload, options);
  if (!Buffer.isBuffer(buffer)) {
    throw new Error(`Certificate PDF engine '${engine}' did not return a Buffer`);
  }
  return buffer;
}
