export const CERTIFICATE_PAGE_SPEC = Object.freeze({
  A4_LANDSCAPE: Object.freeze({
    size: 'A4',
    orientation: 'landscape',
    widthPt: 842,
    heightPt: 595,
    dpi: 72,
    unit: 'pt',
  }),
  A4_PORTRAIT: Object.freeze({
    size: 'A4',
    orientation: 'portrait',
    widthPt: 595,
    heightPt: 842,
    dpi: 72,
    unit: 'pt',
  }),
});

export const DEFAULT_PDF_ENGINE = 'legacy-static-v1';
export const PDFKIT_QR_ENGINE = 'pdfkit-qr-v1';

/**
 * Strips ASCII control characters and angle brackets while preserving full Unicode (Hindi/Devanagari).
 * @param {unknown} val
 * @returns {string}
 */
export function sanitizePdfTextValue(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
}
