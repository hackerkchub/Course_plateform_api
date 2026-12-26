import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  CERTIFICATE_PAGE_SPEC,
  PDFKIT_QR_ENGINE,
  sanitizePdfTextValue,
} from './certificate-pdf.constants.js';
import {
  DIRECTOR_SIGNATURE_CANONICAL_PATH,
  detectMagicBytes,
  resolveDirectorSignatureDiskPath,
  resolveDiskPath,
} from '../uploads/upload.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export { PDFKIT_QR_ENGINE };
export const DEFAULT_CERTIFICATE_FONT_DIR = path.resolve(__dirname, '../../assets/fonts');
export const DEFAULT_SYSTEM_CERT_ASSET_DIR = path.resolve(__dirname, '../../assets/certificates');
export const MAX_ASSET_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_LAYOUT_ELEMENTS = 50;

export class CertificatePdfRenderError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CertificatePdfRenderError';
    this.statusCode = statusCode;
  }
}

export const BUNDLED_FONT_FILES = Object.freeze({
  'NotoSans-Regular': 'NotoSans-Regular.ttf',
  'NotoSans-Bold': 'NotoSans-Bold.ttf',
  'NotoSansDevanagari-Regular': 'NotoSansDevanagari-Regular.ttf',
  'NotoSansDevanagari-Bold': 'NotoSansDevanagari-Bold.ttf',
});

export const ALLOWED_PLACEHOLDER_KEYS = Object.freeze([
  'student_name',
  'course_name',
  'certificate_type',
  'certificate_number',
  'issue_date',
  'completion_date',
  'institute_name',
  'organization_name',
  'instructor_name',
  'duration_or_grade',
  'verification_url',
]);

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex string (e.g. #1B366D)');

const textOrPlaceholderElementSchema = z.object({
  id: z.string().trim().max(64).optional(),
  type: z.enum(['text', 'placeholder']),
  x: z.number().finite().min(0).max(842),
  y: z.number().finite().min(0).max(842),
  width: z.number().finite().min(10).max(842),
  height: z.number().finite().min(8).max(842).optional(),
  text: z.string().max(1000).optional(),
  placeholder_key: z.enum(ALLOWED_PLACEHOLDER_KEYS).optional(),
  font_family: z.enum(['NotoSans', 'NotoSansDevanagari']).default('NotoSans'),
  font_weight: z.enum(['normal', 'bold']).default('normal'),
  font_size: z.number().finite().min(6).max(120).default(16),
  color: hexColorSchema.default('#0F172A'),
  align: z.enum(['left', 'center', 'right']).default('left'),
  line_gap: z.number().finite().min(0).max(40).default(2),
  date_format: z.enum(['long', 'short', 'iso']).default('long'),
});

const imageElementSchema = z.object({
  id: z.string().trim().max(64).optional(),
  type: z.literal('image'),
  x: z.number().finite().min(0).max(842),
  y: z.number().finite().min(0).max(842),
  width: z.number().finite().min(8).max(842),
  height: z.number().finite().min(8).max(842),
  asset_path: z.string().trim().min(1).max(500),
  fit: z.enum(['contain', 'cover']).default('contain'),
  opacity: z.number().finite().min(0.05).max(1).default(1),
});

const shapeElementSchema = z.object({
  id: z.string().trim().max(64).optional(),
  type: z.enum(['rect', 'line']),
  x: z.number().finite().min(0).max(842),
  y: z.number().finite().min(0).max(842),
  width: z.number().finite().min(1).max(842).optional(),
  height: z.number().finite().min(1).max(842).optional(),
  x2: z.number().finite().min(0).max(842).optional(),
  y2: z.number().finite().min(0).max(842).optional(),
  stroke_color: hexColorSchema.optional(),
  fill_color: hexColorSchema.optional(),
  line_width: z.number().finite().min(0.5).max(24).default(1),
});

export const certificateLayoutSchema = z.object({
  schema_version: z.number().int().min(1).max(5).default(1),
  page_size: z.literal('A4', {
    errorMap: () => ({ message: 'Unsupported page size; only A4 is permitted' }),
  }).default('A4'),
  orientation: z.enum(['landscape', 'portrait'], {
    errorMap: () => ({ message: 'Unsupported orientation; must be landscape or portrait' }),
  }).default('landscape'),
  safe_margin_pt: z.number().finite().min(0).max(100).default(24),
  background: z
    .object({
      asset_path: z.string().trim().min(1).max(500),
      opacity: z.number().finite().min(0.05).max(1).default(1),
    })
    .nullable()
    .optional(),
  qr: z
    .object({
      enabled: z.boolean().default(true),
      x: z.number().finite().min(0).max(842),
      y: z.number().finite().min(0).max(842),
      size: z.number().finite().min(36).max(240).default(84),
      dark_color: hexColorSchema.default('#0F172A'),
      light_color: hexColorSchema.default('#FFFFFF'),
      quiet_zone_modules: z.number().int().min(1).max(8).default(2),
      error_correction: z.enum(['L', 'M', 'Q', 'H']).default('M'),
    })
    .nullable()
    .optional(),
  elements: z
    .array(
      z.union([textOrPlaceholderElementSchema, imageElementSchema, shapeElementSchema])
    )
    .max(MAX_LAYOUT_ELEMENTS, `Layout cannot exceed ${MAX_LAYOUT_ELEMENTS} elements`)
    .default([]),
});

/**
 * Resolves and verifies bundled TTF font files on disk.
 * @param {string} [fontDir]
 * @returns {Record<string, string>}
 */
export function resolveBundledFontPaths(fontDir = DEFAULT_CERTIFICATE_FONT_DIR) {
  const resolved = {};
  for (const [alias, filename] of Object.entries(BUNDLED_FONT_FILES)) {
    const fullPath = path.resolve(fontDir, filename);
    if (!fs.existsSync(fullPath)) {
      throw new CertificatePdfRenderError(
        `Required bundled certificate font file is missing: ${filename}`,
        500
      );
    }
    resolved[alias] = fullPath;
  }
  return resolved;
}

/**
 * Identifies whether a layout image element represents the optional canonical Director signature.
 */
export function isOptionalSystemSignatureElement(el) {
  if (!el || el.type !== 'image') return false;
  if (el.id === 'director-signature') return true;
  const trimmed = String(el.asset_path || '').trim().toLowerCase();
  return /^\/files\/certificate-assets\/system\/director-signature(?:\.(?:png|jpe?g))?$/.test(trimmed);
}

/**
 * Strictly validates that an image asset path refers to an approved local raster upload
 * inside /files/certificate-assets/ or /files/images/, blocking SSRF, SVG, and traversal.
 * @param {string} rawAssetPath
 * @param {{ optional?: boolean }} [options]
 * @returns {{ diskPath: string, buffer: Buffer, mime: string } | null}
 */
export function loadAndValidateCertificateImageAsset(rawAssetPath, options = {}) {
  if (!rawAssetPath || typeof rawAssetPath !== 'string') {
    throw new CertificatePdfRenderError('Image asset path is required', 400);
  }

  const trimmed = rawAssetPath.trim();
  const lower = trimmed.toLowerCase();

  if (/^(https?:|data:|file:|javascript:|\/\/)/i.test(lower)) {
    throw new CertificatePdfRenderError(
      'External URLs and data URIs are not permitted in certificate image assets',
      400
    );
  }
  if (trimmed.includes('..') || trimmed.includes('\0') || trimmed.includes('\\')) {
    throw new CertificatePdfRenderError('Invalid path traversal detected in image asset path', 400);
  }
  if (!lower.startsWith('/files/certificate-assets/') && !lower.startsWith('/files/images/')) {
    throw new CertificatePdfRenderError(
      'Certificate image assets must originate from /files/certificate-assets/ or /files/images/',
      400
    );
  }
  if (lower.endsWith('.svg') || lower.endsWith('.svgz')) {
    throw new CertificatePdfRenderError('SVG image assets are not permitted in PDF rendering', 400);
  }

  let diskPath;
  if (trimmed === DIRECTOR_SIGNATURE_CANONICAL_PATH) {
    diskPath = resolveDirectorSignatureDiskPath()?.diskPath || null;
  } else {
    try {
      diskPath = resolveDiskPath(trimmed);
    } catch (err) {
      throw new CertificatePdfRenderError(err.message, err.statusCode || 400);
    }
  }

  // Fallback to bundled read-only system certificate assets if not yet synced to current UPLOAD_DIR
  if ((!diskPath || !fs.existsSync(diskPath)) && lower.startsWith('/files/certificate-assets/system/')) {
    const basename = trimmed.slice('/files/certificate-assets/system/'.length);
    if (/^[a-z0-9._-]+\.(?:png|jpe?g)$/i.test(basename)) {
      const bundledPath = path.resolve(DEFAULT_SYSTEM_CERT_ASSET_DIR, basename);
      if (bundledPath.startsWith(`${DEFAULT_SYSTEM_CERT_ASSET_DIR}${path.sep}`) && fs.existsSync(bundledPath)) {
        diskPath = bundledPath;
      }
    }
  }

  if (!diskPath || !fs.existsSync(diskPath)) {
    if (options.optional) {
      return null;
    }
    throw new CertificatePdfRenderError(`Certificate image asset not found: ${trimmed}`, 404);
  }

  const stat = fs.statSync(diskPath);
  if (stat.size <= 0 || stat.size > MAX_ASSET_IMAGE_BYTES) {
    throw new CertificatePdfRenderError(
      `Certificate image asset size exceeds allowed bounds (${MAX_ASSET_IMAGE_BYTES} bytes)`,
      400
    );
  }

  const buffer = fs.readFileSync(diskPath);
  const headSample = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8').toLowerCase();
  if (headSample.includes('<svg') || headSample.includes('<html') || headSample.includes('<script')) {
    throw new CertificatePdfRenderError('Unsafe markup rejected inside certificate image asset', 400);
  }

  const detected = detectMagicBytes(buffer);
  if (!detected) {
    throw new CertificatePdfRenderError(
      `Corrupted or unrecognized image asset format: ${trimmed}`,
      400
    );
  }

  if (detected.ext === 'webp') {
    throw new CertificatePdfRenderError(
      'WebP image assets are not supported for PDF embedding; upload PNG or JPEG instead',
      400
    );
  }

  if (detected.ext !== 'png' && detected.ext !== 'jpg') {
    throw new CertificatePdfRenderError(
      `Unsupported image asset format (${detected.ext}); only PNG and JPEG are allowed`,
      400
    );
  }

  return {
    diskPath,
    buffer,
    mime: detected.mime,
  };
}

function formatCertificateDate(rawDate, formatStyle = 'long') {
  if (!rawDate) return '';
  const dateObj = new Date(rawDate);
  if (Number.isNaN(dateObj.getTime())) return sanitizePdfTextValue(String(rawDate));

  if (formatStyle === 'iso') {
    return dateObj.toISOString().slice(0, 10);
  }
  if (formatStyle === 'short') {
    return dateObj.toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      timeZone: 'Asia/Kolkata',
    });
  }
  return dateObj.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Resolves allowlisted placeholders safely without HTML/script injection.
 */
export function resolveRenderPlaceholders(payload, dateFormat = 'long') {
  return {
    student_name: sanitizePdfTextValue(payload.student_name || 'Valued Learner'),
    course_name: sanitizePdfTextValue(payload.course_name || 'Course'),
    certificate_type: sanitizePdfTextValue(payload.certificate_type || 'Certificate of Completion'),
    certificate_number: sanitizePdfTextValue(payload.certificate_number || ''),
    issue_date: formatCertificateDate(payload.issued_at || new Date(), dateFormat),
    completion_date: formatCertificateDate(
      payload.course_completed_at || payload.issued_at || new Date(),
      dateFormat
    ),
    institute_name: sanitizePdfTextValue(payload.organization_name || 'Vidyarthiwala'),
    organization_name: sanitizePdfTextValue(payload.organization_name || 'Vidyarthiwala'),
    instructor_name: sanitizePdfTextValue(payload.instructor_name || 'Course Academic Team'),
    duration_or_grade: sanitizePdfTextValue(payload.duration_or_grade || ''),
    verification_url: sanitizePdfTextValue(payload.verification_url || ''),
  };
}

function interpolateSafeText(rawTemplate, placeholders) {
  const sanitized = sanitizePdfTextValue(rawTemplate);
  return sanitized.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, key) => {
    const normalizedKey = String(key).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(placeholders, normalizedKey)) {
      throw new CertificatePdfRenderError(`Unknown template placeholder: {{${normalizedKey}}}`, 400);
    }
    return placeholders[normalizedKey];
  });
}

function isDevanagariCodePoint(cp) {
  return (
    (cp >= 0x0900 && cp <= 0x097f) || // Devanagari
    (cp >= 0xa8e0 && cp <= 0xa8ff) || // Devanagari Extended
    (cp >= 0x1cd0 && cp <= 0x1cff) // Vedic Extensions
  );
}

/**
 * Segments UTF-8 text cleanly across bundled NotoSans (Latin) and NotoSansDevanagari (Hindi) fonts.
 * Preserves Devanagari characters cleanly; replaces only code points missing from ALL bundled fonts.
 * @param {string} text
 * @param {{ preferredFamily?: string, weight?: string, latinFont: object, devaFont: object }} opts
 * @returns {{ segments: Array<{ fontAlias: string, text: string }>, unsupportedCodePoints: number[] }}
 */
export function segmentTextByScript(
  text,
  { preferredFamily = 'NotoSans', weight = 'normal', latinFont, devaFont }
) {
  const suffix = weight === 'bold' ? 'Bold' : 'Regular';
  const latinAlias = `NotoSans-${suffix}`;
  const devaAlias = `NotoSansDevanagari-${suffix}`;
  const unsupportedCodePoints = [];
  const segments = [];

  let currentAlias = null;
  let currentText = '';

  const pushChar = (alias, ch) => {
    if (currentAlias === alias) {
      currentText += ch;
    } else {
      if (currentText) {
        segments.push({ fontAlias: currentAlias, text: currentText });
      }
      currentAlias = alias;
      currentText = ch;
    }
  };

  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;

    // Attach ZWJ/ZWNJ to active Devanagari run cleanly
    if ((cp === 0x200c || cp === 0x200d) && currentAlias === devaAlias) {
      pushChar(devaAlias, ch);
      continue;
    }

    if (isDevanagariCodePoint(cp)) {
      const hasDevaGlyph =
        typeof devaFont?.hasGlyphForCodePoint === 'function'
          ? devaFont.hasGlyphForCodePoint(cp)
          : true;
      if (hasDevaGlyph) {
        pushChar(devaAlias, ch);
      } else {
        unsupportedCodePoints.push(cp);
        pushChar(latinAlias, '\uFFFD');
      }
      continue;
    }

    if (preferredFamily === 'NotoSansDevanagari' && devaFont?.hasGlyphForCodePoint?.(cp)) {
      pushChar(devaAlias, ch);
      continue;
    }

    const hasLatin = latinFont?.hasGlyphForCodePoint ? latinFont.hasGlyphForCodePoint(cp) : true;
    if (hasLatin) {
      pushChar(latinAlias, ch);
    } else if (devaFont?.hasGlyphForCodePoint?.(cp)) {
      pushChar(devaAlias, ch);
    } else {
      unsupportedCodePoints.push(cp);
      pushChar(latinAlias, '\uFFFD');
    }
  }

  if (currentText) {
    segments.push({ fontAlias: currentAlias, text: currentText });
  }

  return { segments, unsupportedCodePoints };
}

/**
 * Validates and normalizes layout configuration and page bounds.
 */
export function parseAndValidateLayoutConfig(rawLayout, options = {}) {
  let layoutInput = rawLayout;
  if (typeof layoutInput === 'string') {
    try {
      layoutInput = JSON.parse(layoutInput);
    } catch {
      throw new CertificatePdfRenderError('Malformed certificate layout JSON', 400);
    }
  }

  if (!layoutInput || typeof layoutInput !== 'object' || Array.isArray(layoutInput)) {
    throw new CertificatePdfRenderError(
      'Declarative layout configuration object is required for pdfkit-qr-v1 renderer',
      400
    );
  }

  const parsed = certificateLayoutSchema.safeParse({
    ...layoutInput,
    ...(options.orientation ? { orientation: options.orientation } : {}),
  });
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new CertificatePdfRenderError(
      `Invalid certificate layout configuration: ${firstIssue?.path?.join('.') || 'root'} - ${firstIssue?.message}`,
      400
    );
  }

  const layout = parsed.data;
  const pageSpec =
    layout.orientation === 'portrait'
      ? CERTIFICATE_PAGE_SPEC.A4_PORTRAIT
      : CERTIFICATE_PAGE_SPEC.A4_LANDSCAPE;

  // Validate bounds against resolved A4 orientation dimensions
  if (layout.qr?.enabled) {
    if (
      layout.qr.x + layout.qr.size > pageSpec.widthPt ||
      layout.qr.y + layout.qr.size > pageSpec.heightPt
    ) {
      throw new CertificatePdfRenderError(
        'QR element coordinates/size exceed printable A4 page dimensions',
        400
      );
    }
  }

  for (const el of layout.elements) {
    if (el.x >= pageSpec.widthPt || el.y >= pageSpec.heightPt) {
      throw new CertificatePdfRenderError(
        `Element '${el.id || el.type}' position (${el.x}, ${el.y}) lies outside A4 ${layout.orientation} page bounds`,
        400
      );
    }
  }

  return { layout, pageSpec };
}

/**
 * Renders a certificate PDF using PDFKit, bundled Unicode fonts, validated image assets, and QRCode.
 * Does NOT generate or mutate verification tokens, nor touch DB state.
 * @param {object} payload - Normalized payload from buildCertificateRenderPayload
 * @param {object} [options]
 * @returns {Promise<Buffer>}
 */
/**
 * Wraps and renders mixed-script (Latin + Devanagari) text cleanly without PDFKit
 * cross-font `continued` centering overlap.
 */
function renderMixedScriptTextBox(
  doc,
  segments,
  { x, y, maxPrintableWidth, align, fontSize, lineGap, maxHeight, pageHeightPt }
) {
  const measureWidth = (fontAlias, str) => {
    if (!str) return 0;
    doc.font(fontAlias).fontSize(fontSize);
    return doc.widthOfString(str);
  };

  doc.font(segments[0].fontAlias).fontSize(fontSize);
  const baseLineHeight = doc.currentLineHeight() || fontSize * 1.2;
  const lineStep = baseLineHeight + (lineGap || 0);

  // Split segment stream by explicit newlines first
  const paragraphs = [[]];
  for (const seg of segments) {
    const lines = String(seg.text || '').split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      if (li > 0) paragraphs.push([]);
      if (lines[li]) {
        paragraphs[paragraphs.length - 1].push({ fontAlias: seg.fontAlias, text: lines[li] });
      }
    }
  }

  const visualLines = [];
  for (const paraSegs of paragraphs) {
    const tokens = [];
    for (const seg of paraSegs) {
      const parts = seg.text.match(/\S+|\s+/g) || [];
      for (const part of parts) {
        const isSpace = /^\s+$/.test(part);
        tokens.push({
          fontAlias: seg.fontAlias,
          text: part,
          isSpace,
          width: measureWidth(seg.fontAlias, part),
        });
      }
    }

    if (tokens.length === 0) {
      visualLines.push({ tokens: [], width: 0 });
      continue;
    }

    let current = [];
    let currentWidth = 0;

    const flushLine = () => {
      while (current.length > 0 && current[current.length - 1].isSpace) {
        const removed = current.pop();
        currentWidth -= removed.width;
      }
      visualLines.push({ tokens: current, width: Math.max(0, currentWidth) });
      current = [];
      currentWidth = 0;
    };

    for (const tok of tokens) {
      if (tok.isSpace && current.length === 0) {
        continue;
      }
      if (currentWidth + tok.width <= maxPrintableWidth || current.length === 0) {
        if (tok.width > maxPrintableWidth && !tok.isSpace && current.length === 0) {
          // Break oversized single word character-by-character within printable width
          let chunk = '';
          let chunkWidth = 0;
          for (const ch of tok.text) {
            const chW = measureWidth(tok.fontAlias, ch);
            if (chunk && chunkWidth + chW > maxPrintableWidth) {
              current.push({ fontAlias: tok.fontAlias, text: chunk, isSpace: false, width: chunkWidth });
              currentWidth = chunkWidth;
              flushLine();
              chunk = ch;
              chunkWidth = chW;
            } else {
              chunk += ch;
              chunkWidth += chW;
            }
          }
          if (chunk) {
            current.push({ fontAlias: tok.fontAlias, text: chunk, isSpace: false, width: chunkWidth });
            currentWidth = chunkWidth;
          }
        } else {
          current.push(tok);
          currentWidth += tok.width;
        }
      } else {
        flushLine();
        if (!tok.isSpace) {
          current.push(tok);
          currentWidth = tok.width;
        }
      }
    }
    if (current.length > 0) {
      flushLine();
    }
  }

  let keptLines = visualLines;
  if (maxHeight && maxHeight > 0 && lineStep > 0) {
    const maxLines = Math.max(1, Math.floor((maxHeight + (lineGap || 0)) / lineStep));
    if (visualLines.length > maxLines) {
      keptLines = visualLines.slice(0, maxLines);
      const lastLine = keptLines[keptLines.length - 1];
      const ellAlias =
        lastLine.tokens[lastLine.tokens.length - 1]?.fontAlias || segments[0].fontAlias;
      const ellWidth = measureWidth(ellAlias, '...');
      while (lastLine.tokens.length > 0 && lastLine.width + ellWidth > maxPrintableWidth) {
        const popTok = lastLine.tokens.pop();
        lastLine.width -= popTok.width;
      }
      lastLine.tokens.push({ fontAlias: ellAlias, text: '...', isSpace: false, width: ellWidth });
      lastLine.width += ellWidth;
    }
  }

  for (let lineIdx = 0; lineIdx < keptLines.length; lineIdx++) {
    const cursorY = y + lineIdx * lineStep;
    if (cursorY >= pageHeightPt) break;
    const line = keptLines[lineIdx];
    let cursorX = x;
    if (align === 'center') {
      cursorX = x + Math.max(0, (maxPrintableWidth - line.width) / 2);
    } else if (align === 'right') {
      cursorX = x + Math.max(0, maxPrintableWidth - line.width);
    }

    for (const tok of line.tokens) {
      doc.font(tok.fontAlias).fontSize(fontSize);
      doc.text(tok.text, cursorX, cursorY, { lineBreak: false });
      cursorX += tok.width;
    }
  }
}

export async function renderPdfKitCertificate(payload, options = {}) {
  const fontPaths = resolveBundledFontPaths(options.fontDir || DEFAULT_CERTIFICATE_FONT_DIR);
  const rawLayout = options.designJson ?? payload.design_json ?? payload.template_version?.layout_config_json;
  const { layout, pageSpec } = parseAndValidateLayoutConfig(rawLayout, options);

  // Preload & validate all image assets synchronously before building PDF stream
  const bgAsset = layout.background?.asset_path
    ? loadAndValidateCertificateImageAsset(layout.background.asset_path)
    : null;

  const elementAssets = new Map();
  for (let i = 0; i < layout.elements.length; i++) {
    const el = layout.elements[i];
    if (el.type === 'image') {
      const loaded = loadAndValidateCertificateImageAsset(el.asset_path, {
        optional: isOptionalSystemSignatureElement(el),
      });
      if (loaded) {
        elementAssets.set(i, loaded);
      }
    }
  }

  // Generate QR buffer strictly from payload verification_url / opaque token payload
  let qrPngBuffer = null;
  if (layout.qr?.enabled) {
    const qrTargetUrl = payload.qr_payload || payload.verification_url;
    if (!qrTargetUrl) {
      throw new CertificatePdfRenderError(
        'Verification URL is required to generate certificate QR code',
        400
      );
    }
    qrPngBuffer = await QRCode.toBuffer(qrTargetUrl, {
      type: 'png',
      width: Math.max(128, Math.round(layout.qr.size * 3)),
      margin: layout.qr.quiet_zone_modules,
      errorCorrectionLevel: layout.qr.error_correction,
      color: {
        dark: layout.qr.dark_color,
        light: layout.qr.light_color,
      },
    });
  }

  const fixedTimestamp = payload.issued_at
    ? new Date(payload.issued_at)
    : payload.course_completed_at
      ? new Date(payload.course_completed_at)
      : new Date('2026-01-01T00:00:00Z');
  const safeDocDate = Number.isNaN(fixedTimestamp.getTime())
    ? new Date('2026-01-01T00:00:00Z')
    : fixedTimestamp;

  const doc = new PDFDocument({
    size: [pageSpec.widthPt, pageSpec.heightPt],
    margin: 0,
    autoFirstPage: true,
    compress: options.compress !== undefined ? Boolean(options.compress) : false,
    info: {
      Title: `Certificate - ${sanitizePdfTextValue(payload.certificate_number)}`,
      Author: sanitizePdfTextValue(payload.organization_name || 'Vidyarthiwala'),
      Subject: sanitizePdfTextValue(payload.course_name || 'Course Completion Certificate'),
      Creator: 'Vidyarthiwala Certificate Engine (pdfkit-qr-v1)',
      Producer: 'Vidyarthiwala LMS',
      CreationDate: safeDocDate,
      ModDate: safeDocDate,
    },
  });

  const chunks = [];
  const pdfFinished = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));
  });

  try {
    for (const [alias, fontPath] of Object.entries(fontPaths)) {
      doc.registerFont(alias, fontPath);
    }

    // Grab fontkit references to inspect glyph coverage accurately
    doc.font('NotoSans-Regular');
    const latinRegularFk = doc._font.font;
    doc.font('NotoSans-Bold');
    const latinBoldFk = doc._font.font;
    doc.font('NotoSansDevanagari-Regular');
    const devaRegularFk = doc._font.font;
    doc.font('NotoSansDevanagari-Bold');
    const devaBoldFk = doc._font.font;

    // 1. Background image (fills page cleanly while keeping aspect/opacity)
    if (bgAsset) {
      doc.save();
      if (layout.background.opacity < 1) {
        doc.opacity(layout.background.opacity);
      }
      try {
        doc.image(bgAsset.buffer, 0, 0, {
          width: pageSpec.widthPt,
          height: pageSpec.heightPt,
        });
      } catch (imgErr) {
        throw new CertificatePdfRenderError(
          `Corrupted background image asset cannot be decoded: ${imgErr.message}`,
          400
        );
      }
      doc.restore();
    }

    // 2. Render ordered visual elements
    for (let i = 0; i < layout.elements.length; i++) {
      const el = layout.elements[i];

      if (el.type === 'rect') {
        const clampedW = Math.min(el.width || pageSpec.widthPt - el.x, pageSpec.widthPt - el.x);
        const clampedH = Math.min(el.height || pageSpec.heightPt - el.y, pageSpec.heightPt - el.y);
        doc.save();
        doc.lineWidth(el.line_width || 1);
        if (el.fill_color && el.stroke_color) {
          doc.rect(el.x, el.y, clampedW, clampedH).fillAndStroke(el.fill_color, el.stroke_color);
        } else if (el.fill_color) {
          doc.rect(el.x, el.y, clampedW, clampedH).fill(el.fill_color);
        } else if (el.stroke_color) {
          doc.rect(el.x, el.y, clampedW, clampedH).stroke(el.stroke_color);
        }
        doc.restore();
        continue;
      }

      if (el.type === 'line') {
        const targetX2 = Math.min(el.x2 ?? el.x + (el.width || 100), pageSpec.widthPt);
        const targetY2 = Math.min(el.y2 ?? el.y, pageSpec.heightPt);
        doc.save();
        doc
          .lineWidth(el.line_width || 1)
          .strokeColor(el.stroke_color || '#CBD5E1')
          .moveTo(el.x, el.y)
          .lineTo(targetX2, targetY2)
          .stroke();
        doc.restore();
        continue;
      }

      if (el.type === 'image') {
        const loaded = elementAssets.get(i);
        if (!loaded) {
          continue;
        }
        const maxW = Math.min(el.width, pageSpec.widthPt - el.x);
        const maxH = Math.min(el.height, pageSpec.heightPt - el.y);
        doc.save();
        if (el.opacity < 1) {
          doc.opacity(el.opacity);
        }
        try {
          doc.image(loaded.buffer, el.x, el.y, {
            fit: [maxW, maxH],
            align: 'center',
            valign: 'center',
          });
        } catch (imgErr) {
          throw new CertificatePdfRenderError(
            `Corrupted image element cannot be decoded: ${imgErr.message}`,
            400
          );
        }
        doc.restore();
        continue;
      }

      // Text or Placeholder element
      const resolvedMap = resolveRenderPlaceholders(payload, el.date_format);
      let renderedText = '';
      if (el.type === 'placeholder') {
        if (!el.placeholder_key) {
          throw new CertificatePdfRenderError(
            `Placeholder element '${el.id || i}' is missing placeholder_key`,
            400
          );
        }
        renderedText = resolvedMap[el.placeholder_key] || '';
      } else {
        const rawTemplate = el.text || '';
        // Suppress conditional Duration / Grade label completely when course/attempt metric is unavailable
        if (/\{\{\s*duration_or_grade\s*\}\}/i.test(rawTemplate) && !resolvedMap.duration_or_grade) {
          continue;
        }
        renderedText = interpolateSafeText(rawTemplate, resolvedMap);
      }

      if (!renderedText) {
        continue;
      }

      const maxPrintableWidth = Math.max(10, Math.min(el.width, pageSpec.widthPt - el.x));
      const { segments } = segmentTextByScript(renderedText, {
        preferredFamily: el.font_family,
        weight: el.font_weight,
        latinFont: el.font_weight === 'bold' ? latinBoldFk : latinRegularFk,
        devaFont: el.font_weight === 'bold' ? devaBoldFk : devaRegularFk,
      });

      doc.save();
      doc.fillColor(el.color);
      doc.fontSize(el.font_size);

      if (segments.length === 1) {
        doc.font(segments[0].fontAlias);
        doc.text(segments[0].text, el.x, el.y, {
          width: maxPrintableWidth,
          align: el.align,
          lineGap: el.line_gap,
          ...(el.height ? { height: Math.min(el.height, pageSpec.heightPt - el.y), ellipsis: true } : {}),
        });
      } else {
        renderMixedScriptTextBox(doc, segments, {
          x: el.x,
          y: el.y,
          maxPrintableWidth,
          align: el.align,
          fontSize: el.font_size,
          lineGap: el.line_gap,
          maxHeight: el.height ? Math.min(el.height, pageSpec.heightPt - el.y) : null,
          pageHeightPt: pageSpec.heightPt,
        });
      }

      doc.restore();
    }

    // 3. Verification QR code image (fixed square aspect ratio)
    if (layout.qr?.enabled && qrPngBuffer) {
      doc.image(qrPngBuffer, layout.qr.x, layout.qr.y, {
        width: layout.qr.size,
        height: layout.qr.size,
      });
    }

    doc.end();
  } catch (err) {
    doc.end();
    if (err instanceof CertificatePdfRenderError) {
      throw err;
    }
    throw new CertificatePdfRenderError(`Failed to render PDF certificate: ${err.message}`, 500);
  }

  return pdfFinished;
}
