import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import env from '../src/config/env.js';
import {
  DEFAULT_PDF_ENGINE,
  getRegisteredPdfRenderers,
  generateCertificatePdf,
  renderCertificatePdf,
} from '../src/modules/certificates/certificate-pdf.service.js';
import {
  PDFKIT_QR_ENGINE,
  DEFAULT_CERTIFICATE_FONT_DIR,
  CertificatePdfRenderError,
  segmentTextByScript,
  parseAndValidateLayoutConfig,
  loadAndValidateCertificateImageAsset,
  renderPdfKitCertificate,
} from '../src/modules/certificates/certificate-pdfkit.renderer.js';
import {
  CertificateStorageError,
  computePdfSha256,
  resolvePrivateCertificateDiskPath,
  verifyPrivateStorageWritable,
  storePrivateCertificatePdf,
  readPrivateCertificatePdf,
  removeUncommittedPrivatePdf,
} from '../src/modules/certificates/certificate-storage.service.js';
import {
  _setActiveRepo,
  _resetRepo,
  renderAndPersistCertificatePdf,
  downloadCertificatePdf,
  verifyCertificate,
} from '../src/modules/certificates/certificate.service.js';
import { getVerificationBaseUrl } from '../src/config/brand.js';

/**
 * Generates a real valid 4x4 PNG buffer dynamically via zlib without hardcoding binary blobs.
 */
function createSolidPngBuffer(width = 8, height = 8, [r, g, b, a] = [27, 54, 109, 255]) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function createSampleLayout({
  orientation = 'landscape',
  bgPath = null,
  logoPath = null,
  qrEnabled = true,
} = {}) {
  const isPortrait = orientation === 'portrait';
  const widthPt = isPortrait ? 595 : 842;
  const heightPt = isPortrait ? 842 : 595;

  const elements = [
    {
      id: 'outer-border',
      type: 'rect',
      x: 24,
      y: 24,
      width: widthPt - 48,
      height: heightPt - 48,
      stroke_color: '#1B366D',
      line_width: 3,
    },
    {
      id: 'org-title',
      type: 'placeholder',
      placeholder_key: 'organization_name',
      x: 60,
      y: 52,
      width: widthPt - 120,
      font_family: 'NotoSans',
      font_weight: 'bold',
      font_size: 16,
      color: '#1B366D',
      align: 'center',
    },
    {
      id: 'main-heading',
      type: 'text',
      text: 'CERTIFICATE OF COMPLETION — {{certificate_type}}',
      x: 60,
      y: 110,
      width: widthPt - 120,
      font_family: 'NotoSans',
      font_weight: 'bold',
      font_size: 24,
      color: '#0F172A',
      align: 'center',
    },
    {
      id: 'student-name',
      type: 'placeholder',
      placeholder_key: 'student_name',
      x: 60,
      y: 190,
      width: widthPt - 120,
      font_family: 'NotoSans',
      font_weight: 'bold',
      font_size: 26,
      color: '#1B366D',
      align: 'center',
    },
    {
      id: 'course-name',
      type: 'placeholder',
      placeholder_key: 'course_name',
      x: 60,
      y: 260,
      width: widthPt - 120,
      font_family: 'NotoSans',
      font_weight: 'bold',
      font_size: 18,
      color: '#334155',
      align: 'center',
    },
    {
      id: 'hindi-caption',
      type: 'text',
      text: 'विद्यार्थीवाला कौशल विकास एवं प्रशिक्षण प्रमाणपत्र',
      x: 60,
      y: 310,
      width: widthPt - 120,
      font_family: 'NotoSansDevanagari',
      font_weight: 'normal',
      font_size: 15,
      color: '#1E293B',
      align: 'center',
    },
    {
      id: 'cert-meta',
      type: 'text',
      text: 'Certificate ID: {{certificate_number}} | Issued: {{issue_date}}',
      x: 60,
      y: heightPt - 95,
      width: widthPt - 220,
      font_family: 'NotoSans',
      font_weight: 'normal',
      font_size: 10,
      color: '#475569',
      align: 'left',
      date_format: 'long',
    },
  ];

  if (logoPath) {
    elements.push({
      id: 'brand-logo',
      type: 'image',
      x: 48,
      y: 44,
      width: 64,
      height: 64,
      asset_path: logoPath,
      fit: 'contain',
    });
  }

  return {
    schema_version: 1,
    page_size: 'A4',
    orientation,
    safe_margin_pt: 24,
    background: bgPath ? { asset_path: bgPath, opacity: 1 } : null,
    qr: qrEnabled
      ? {
          enabled: true,
          x: widthPt - 130,
          y: heightPt - 130,
          size: 84,
          dark_color: '#0F172A',
          light_color: '#FFFFFF',
          quiet_zone_modules: 2,
          error_correction: 'M',
        }
      : { enabled: false, x: 40, y: 40, size: 72 },
    elements,
  };
}

describe('Phase B Batch B2: PDFKit Renderer, QR Verification, Hindi Fonts & Private Storage', () => {
  let prevUploadDir;
  let tempUploadRoot;

  const baseCertRecord = {
    id: 101,
    certificate_number: 'VW-2026-ABCD-1234-EF',
    verification_token: 'opaque48hexverificationtokenabcdef0123456789abcd',
    enrollment_id: 501,
    user_id: 10,
    course_id: 1,
    student_name_snapshot: 'Aarav Sharma — आरव शर्मा',
    course_name_snapshot: 'Full Stack Engineering & प्रौद्योगिकी',
    organization_snapshot: 'Vidyarthiwala',
    instructor_name_snapshot: 'Dr. Priya Verma',
    course_completed_at: '2026-12-20T10:00:00Z',
    issued_at: '2026-12-24T10:00:00Z',
    status: 'active',
  };

  beforeEach(() => {
    prevUploadDir = env.UPLOAD_DIR;
    tempUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-b2-cert-'));
    env.UPLOAD_DIR = tempUploadRoot;
    fs.mkdirSync(path.join(tempUploadRoot, 'public', 'certificate-assets'), { recursive: true });
    fs.mkdirSync(path.join(tempUploadRoot, 'public', 'images'), { recursive: true });
  });

  afterEach(() => {
    env.UPLOAD_DIR = prevUploadDir;
    _resetRepo();
    if (tempUploadRoot && fs.existsSync(tempUploadRoot)) {
      fs.rmSync(tempUploadRoot, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 1. Renderer Registry, Valid Generation & Page Geometry
  // -------------------------------------------------------------------------
  describe('1. PDFKit Renderer Registry & Page Dimensions', () => {
    it('1.1 registers pdfkit-qr-v1 alongside legacy-static-v1 without breaking legacy sync output', () => {
      const engines = getRegisteredPdfRenderers();
      assert.ok(engines.includes(DEFAULT_PDF_ENGINE));
      assert.ok(engines.includes(PDFKIT_QR_ENGINE));

      const legacyPdf = generateCertificatePdf(baseCertRecord);
      assert.ok(Buffer.isBuffer(legacyPdf));
      assert.match(legacyPdf.subarray(0, 8).toString('latin1'), /^%PDF-1\.4/);
      assert.ok(legacyPdf.toString('latin1').includes('%%EOF'));
    });

    it('1.2 renders valid A4 landscape PDF (842 x 595 pt) and A4 portrait PDF (595 x 842 pt) with PNG assets', async () => {
      const bgFile = path.join(tempUploadRoot, 'public', 'certificate-assets', 'bg-sample.png');
      const logoFile = path.join(tempUploadRoot, 'public', 'certificate-assets', 'logo-sample.png');
      fs.writeFileSync(bgFile, createSolidPngBuffer(16, 12, [248, 250, 252, 255]));
      fs.writeFileSync(logoFile, createSolidPngBuffer(12, 12, [27, 54, 109, 255]));

      const landscapePdf = await renderCertificatePdf(baseCertRecord, {
        engine: PDFKIT_QR_ENGINE,
        designJson: createSampleLayout({
          orientation: 'landscape',
          bgPath: '/files/certificate-assets/bg-sample.png',
          logoPath: '/files/certificate-assets/logo-sample.png',
        }),
      });
      const landscapeStr = landscapePdf.toString('latin1');
      assert.match(landscapeStr.slice(0, 8), /^%PDF-1\.\d/);
      assert.ok(landscapeStr.includes('/MediaBox [0 0 842 595]'));
      assert.ok(landscapeStr.includes('%%EOF'));

      const portraitPdf = await renderCertificatePdf(baseCertRecord, {
        engine: PDFKIT_QR_ENGINE,
        designJson: createSampleLayout({
          orientation: 'portrait',
          logoPath: '/files/certificate-assets/logo-sample.png',
        }),
      });
      const portraitStr = portraitPdf.toString('latin1');
      assert.ok(portraitStr.includes('/MediaBox [0 0 595 842]'));
      assert.ok(portraitStr.includes('%%EOF'));
    });

    it('1.3 handles missing optional elements gracefully and rejects invalid layouts/orientations/fonts/corrupt images', async () => {
      // Missing optional background, logo, instructor fallback
      const minimalLayout = {
        page_size: 'A4',
        orientation: 'landscape',
        elements: [
          {
            type: 'placeholder',
            placeholder_key: 'student_name',
            x: 40,
            y: 120,
            width: 500,
            font_size: 20,
          },
        ],
      };
      const minPdf = await renderCertificatePdf(
        { certificate_number: 'VW-2026-MIN', student_name_snapshot: 'Test Learner' },
        { engine: PDFKIT_QR_ENGINE, designJson: minimalLayout }
      );
      assert.match(minPdf.subarray(0, 8).toString('latin1'), /^%PDF-/);

      // Invalid layout JSON string
      await assert.rejects(
        () => renderCertificatePdf(baseCertRecord, { engine: PDFKIT_QR_ENGINE, designJson: '{bad json' }),
        (err) => err instanceof CertificatePdfRenderError && err.statusCode === 400
      );

      // Unsupported orientation
      await assert.rejects(
        () =>
          renderCertificatePdf(baseCertRecord, {
            engine: PDFKIT_QR_ENGINE,
            designJson: { page_size: 'A4', orientation: 'square', elements: [] },
          }),
        (err) => err.statusCode === 400 && /Unsupported orientation/i.test(err.message)
      );

      // Unsupported page size
      await assert.rejects(
        () =>
          renderCertificatePdf(baseCertRecord, {
            engine: PDFKIT_QR_ENGINE,
            designJson: { page_size: 'Letter', orientation: 'landscape', elements: [] },
          }),
        (err) => err.statusCode === 400
      );

      // Out-of-bounds element
      assert.throws(
        () =>
          parseAndValidateLayoutConfig({
            page_size: 'A4',
            orientation: 'portrait',
            elements: [{ type: 'text', text: 'Outside', x: 700, y: 100, width: 100, font_size: 12 }],
          }),
        (err) => err.statusCode === 400 && /outside A4 portrait/i.test(err.message)
      );

      // Missing font directory
      const emptyFontDir = path.join(tempUploadRoot, 'empty-fonts');
      fs.mkdirSync(emptyFontDir);
      await assert.rejects(
        () =>
          renderCertificatePdf(baseCertRecord, {
            engine: PDFKIT_QR_ENGINE,
            designJson: minimalLayout,
            fontDir: emptyFontDir,
          }),
        (err) => err.statusCode === 500 && /font file is missing/i.test(err.message)
      );

      // Corrupted PNG background (valid PNG header, garbage IHDR/body)
      const corruptBg = path.join(tempUploadRoot, 'public', 'certificate-assets', 'corrupt.png');
      fs.writeFileSync(
        corruptBg,
        Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('CORRUPT')])
      );
      await assert.rejects(
        () =>
          renderCertificatePdf(baseCertRecord, {
            engine: PDFKIT_QR_ENGINE,
            designJson: createSampleLayout({ bgPath: '/files/certificate-assets/corrupt.png' }),
          }),
        (err) => err.statusCode === 400 && /Corrupted background image/i.test(err.message)
      );
    });

    it('1.4 rejects unsafe asset URLs (SSRF, traversal, SVG, WebP) and unknown placeholders', async () => {
      assert.throws(
        () => loadAndValidateCertificateImageAsset('https://evil.example.com/bg.png'),
        (err) => err.statusCode === 400 && /External URLs/i.test(err.message)
      );
      assert.throws(
        () => loadAndValidateCertificateImageAsset('/files/certificate-assets/../../secret.png'),
        (err) => err.statusCode === 400 && /traversal/i.test(err.message)
      );
      assert.throws(
        () => loadAndValidateCertificateImageAsset('/files/certificate-assets/evil.svg'),
        (err) => err.statusCode === 400 && /SVG/i.test(err.message)
      );

      const webpFile = path.join(tempUploadRoot, 'public', 'certificate-assets', 'asset.webp');
      const webpBuf = Buffer.alloc(16);
      webpBuf.write('RIFF', 0);
      webpBuf.write('WEBP', 8);
      fs.writeFileSync(webpFile, webpBuf);
      assert.throws(
        () => loadAndValidateCertificateImageAsset('/files/certificate-assets/asset.webp'),
        (err) => err.statusCode === 400 && /WebP/i.test(err.message)
      );

      // Unknown template placeholder rejected
      await assert.rejects(
        () =>
          renderCertificatePdf(baseCertRecord, {
            engine: PDFKIT_QR_ENGINE,
            designJson: {
              page_size: 'A4',
              orientation: 'landscape',
              elements: [{ type: 'text', text: 'Email: {{student_email}}', x: 50, y: 50, width: 300, font_size: 12 }],
            },
          }),
        (err) => err.statusCode === 400 && /Unknown template placeholder/i.test(err.message)
      );
    });
  });

  // -------------------------------------------------------------------------
  // 2. Unicode, Hindi / Devanagari Shaping & Font Embedding
  // -------------------------------------------------------------------------
  describe('2. Bundled Fonts, English & Hindi/Devanagari Shaping Verification', () => {
    it('2.1 embeds NotoSans & NotoSansDevanagari fonts and verifies OpenType GSUB conjuncts & matras', async () => {
      const probeDoc = new PDFDocument({ size: [842, 595] });
      probeDoc.registerFont('Latin', path.join(DEFAULT_CERTIFICATE_FONT_DIR, 'NotoSans-Regular.ttf'));
      probeDoc.registerFont('Deva', path.join(DEFAULT_CERTIFICATE_FONT_DIR, 'NotoSansDevanagari-Regular.ttf'));
      probeDoc.font('Latin');
      const latinFk = probeDoc._font.font;
      probeDoc.font('Deva');
      const devaFk = probeDoc._font.font;

      // Verify GSUB/GPOS Devanagari shaping: pre-base i-matra reordering, conjunct ligatures, and reph
      assert.ok(devaFk.GSUB?.scriptList?.some((s) => s.tag === 'dev2' || s.tag === 'deva'));

      const kiRun = devaFk.layout('\u0915\u093F'); // कि -> iMatra must precede ka-deva
      assert.equal(kiRun.glyphs[0].name, 'iMatra-deva.04');
      assert.equal(kiRun.glyphs[1].name, 'ka-deva');

      const conjunctKsha = devaFk.layout('\u0915\u094D\u0937'); // क्ष
      assert.equal(conjunctKsha.glyphs.length, 1);
      assert.equal(conjunctKsha.glyphs[0].name, 'k_ssa-deva');

      const conjunctTra = devaFk.layout('\u0924\u094D\u0930'); // त्र
      assert.equal(conjunctTra.glyphs.length, 1);
      assert.equal(conjunctTra.glyphs[0].name, 't_ra-deva');

      const wordRun = devaFk.layout('विद्यार्थीवाला।');
      assert.ok(wordRun.glyphs.some((g) => g.name === 'd_ya-deva'), 'Expected d_ya conjunct ligature');
      assert.ok(wordRun.glyphs.some((g) => g.name === 'iiMatra_reph-deva'), 'Expected reph + ii-matra ligature');

      // Verify mixed-script routing & missing glyph behavior (never replaces Hindi with Latin)
      const segmented = segmentTextByScript('Aarav — विद्यार्थीवाला \u{1F680}', {
        latinFont: latinFk,
        devaFont: devaFk,
      });
      assert.equal(segmented.segments[0].fontAlias, 'NotoSans-Regular');
      assert.ok(segmented.segments.some((s) => s.fontAlias === 'NotoSansDevanagari-Regular' && s.text.includes('विद्यार्थीवाला')));
      assert.ok(segmented.unsupportedCodePoints.includes(0x1f680));

      const pdfBuffer = await renderCertificatePdf(
        {
          ...baseCertRecord,
          student_name_snapshot: 'श्री कृष्ण कुमार शर्मा',
          course_name_snapshot: 'विज्ञान एवं प्रौद्योगिकी।',
        },
        {
          engine: PDFKIT_QR_ENGINE,
          designJson: createSampleLayout({ orientation: 'landscape' }),
        }
      );
      const rawPdf = pdfBuffer.toString('latin1');
      assert.ok(rawPdf.includes('NotoSans'), 'NotoSans font must be embedded in PDF');
      assert.ok(rawPdf.includes('NotoSansDevanagari'), 'NotoSansDevanagari font must be embedded in PDF');
    });
  });

  // -------------------------------------------------------------------------
  // 3. QR Code Generation & Pixel Extraction Verification from PDF Output
  // -------------------------------------------------------------------------
  describe('3. QR Verification URL & PDF XObject Decoding', () => {
    it('3.1 encodes opaque verification URL into QR PNG inside PDF without PII and matches QR modules', async () => {
      const expectedVerifyUrl = `${getVerificationBaseUrl()}/${baseCertRecord.verification_token}`;
      assert.match(expectedVerifyUrl, /\/verify\/opaque48hexverificationtoken/);

      const pdfBuffer = await renderPdfKitCertificate(
        {
          certificate_number: baseCertRecord.certificate_number,
          verification_token: baseCertRecord.verification_token,
          verification_url: expectedVerifyUrl,
          qr_payload: expectedVerifyUrl,
          student_name: 'Student Name',
          course_name: 'Course Name',
          organization_name: 'Vidyarthiwala',
          instructor_name: 'Instructor',
        },
        {
          designJson: createSampleLayout({ orientation: 'landscape', qrEnabled: true }),
        }
      );

      // Extract embedded uncompressed RGB Image XObject from PDF and verify exact module pattern matches QRCode.create(expectedVerifyUrl)
      const pdfLatin1 = pdfBuffer.toString('latin1');
      const imgMatch = pdfLatin1.match(
        /\/Subtype \/Image[\s\S]*?\/Width (\d+)[\s\S]*?\/Height (\d+)[\s\S]*?stream\r?\n([\s\S]*?)\r?\nendstream/
      );
      assert.ok(imgMatch, 'Expected embedded PNG QR XObject inside generated PDF');

      const widthPx = Number(imgMatch[1]);
      const heightPx = Number(imgMatch[2]);
      const rgbPixels = zlib.inflateSync(Buffer.from(imgMatch[3], 'latin1'));
      assert.equal(rgbPixels.length, widthPx * heightPx * 3);

      const expectedQr = QRCode.create(expectedVerifyUrl, { errorCorrectionLevel: 'M' });
      const modCount = expectedQr.modules.size;
      const quietModules = 2;
      const totalGrid = modCount + quietModules * 2;
      const cellPx = widthPx / totalGrid;

      let matchedModules = 0;
      for (let r = 0; r < modCount; r++) {
        for (let c = 0; c < modCount; c++) {
          const px = Math.floor((quietModules + c + 0.5) * cellPx);
          const py = Math.floor((quietModules + r + 0.5) * cellPx);
          const offset = (py * widthPx + px) * 3;
          const isDarkPixel = rgbPixels[offset] < 128;
          const expectedDark = Boolean(expectedQr.modules.data[r * modCount + c]);
          if (isDarkPixel === expectedDark) {
            matchedModules++;
          }
        }
      }
      assert.equal(
        matchedModules,
        modCount * modCount,
        'Every QR module extracted from generated PDF must match opaque verification URL'
      );

      // Confirm QR does NOT encode certificate_number when verification_token is present
      const certNumQr = QRCode.create(`${getVerificationBaseUrl()}/${baseCertRecord.certificate_number}`, {
        errorCorrectionLevel: 'M',
      });
      assert.notDeepEqual(expectedQr.modules.data, certNumQr.modules.data);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Private PDF Storage, Atomic Writes, Traversal Protection & SHA-256
  // -------------------------------------------------------------------------
  describe('4. Private PDF Storage & SHA-256 Integrity', () => {
    it('4.1 stores PDF atomically in /private/certificates/, cleans temp files, and computes exact SHA-256', async () => {
      const pdfBuf = await renderCertificatePdf(baseCertRecord, {
        engine: PDFKIT_QR_ENGINE,
        designJson: createSampleLayout({ orientation: 'landscape' }),
      });

      const stored = await storePrivateCertificatePdf({
        pdfBuffer: pdfBuf,
        certificateNumber: baseCertRecord.certificate_number,
      });

      assert.match(stored.storagePath, /^\/private\/certificates\/\d{4}\/\d{2}\/vw-2026-[a-f0-9-]+\.pdf$/);
      assert.ok(!stored.storagePath.startsWith('/files/'));
      assert.ok(fs.existsSync(stored.diskPath));

      // No leftover .tmp files
      const dirEntries = fs.readdirSync(path.dirname(stored.diskPath));
      assert.equal(dirEntries.some((f) => f.startsWith('.tmp-')), false);

      // Independently recalculate SHA-256
      const diskBytes = fs.readFileSync(stored.diskPath);
      const independentHash = crypto.createHash('sha256').update(diskBytes).digest('hex');
      assert.equal(stored.sha256, independentHash);
      assert.equal(computePdfSha256(diskBytes), independentHash);

      const loaded = await readPrivateCertificatePdf(stored.storagePath, independentHash);
      assert.deepEqual(loaded.buffer, diskBytes);
    });

    it('4.2 blocks overwriting existing issued PDFs and detects SHA-256 tampering', async () => {
      const pdfBuf = generateCertificatePdf(baseCertRecord);
      const stored = await storePrivateCertificatePdf({
        pdfBuffer: pdfBuf,
        certificateNumber: baseCertRecord.certificate_number,
      });

      // Refuse overwrite via existingStoragePath or duplicate targetStoragePath
      await assert.rejects(
        () =>
          storePrivateCertificatePdf({
            pdfBuffer: pdfBuf,
            certificateNumber: baseCertRecord.certificate_number,
            existingStoragePath: stored.storagePath,
          }),
        (err) => err instanceof CertificateStorageError && err.statusCode === 409
      );

      await assert.rejects(
        () =>
          storePrivateCertificatePdf({
            pdfBuffer: pdfBuf,
            targetStoragePath: stored.storagePath,
          }),
        (err) => err.statusCode === 409
      );

      // Tampering detection via SHA-256 mismatch
      fs.appendFileSync(stored.diskPath, Buffer.from('%tamper'));
      await assert.rejects(
        () => readPrivateCertificatePdf(stored.storagePath, stored.sha256),
        (err) => err.statusCode === 500 && /SHA-256 mismatch/i.test(err.message)
      );
    });

    it('4.3 rejects path traversal and non-private storage prefixes, and cleans temp file on write failure', async () => {
      assert.throws(
        () => resolvePrivateCertificateDiskPath('/private/certificates/../../etc/passwd'),
        (err) => err.statusCode === 400
      );
      assert.throws(
        () => resolvePrivateCertificateDiskPath('/files/images/public.pdf'),
        (err) => err.statusCode === 400
      );
      assert.throws(
        () => resolvePrivateCertificateDiskPath('/private/materials/course.pdf'),
        (err) => err.statusCode === 400
      );

      // Simulate disk write failure during rename and verify no temp file lingers
      const origRename = fs.promises.rename;
      fs.promises.rename = async () => {
        throw new Error('ENOSPC: no space left on device');
      };
      try {
        await assert.rejects(
          () =>
            storePrivateCertificatePdf({
              pdfBuffer: generateCertificatePdf(baseCertRecord),
              certificateNumber: 'VW-2026-ERR',
            }),
          (err) => err.statusCode === 500 && /ENOSPC/i.test(err.message)
        );
        const certRoot = path.join(tempUploadRoot, 'private', 'certificates');
        const allFiles = [];
        const walk = (d) => {
          for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else allFiles.push(p);
          }
        };
        if (fs.existsSync(certRoot)) walk(certRoot);
        assert.equal(allFiles.length, 0, 'Temporary file must be cleaned up after failed write');
      } finally {
        fs.promises.rename = origRename;
      }
    });
  });

  // -------------------------------------------------------------------------
  // 5. Service Integration & Legacy Compatibility
  // -------------------------------------------------------------------------
  describe('5. Certificate Service Persistence, Download & Legacy GDX Compatibility', () => {
    it('5.1 persists rendered PDF artifact, serves immutable bytes on download, and keeps legacy GDX lookup', async () => {
      const certs = [
        { ...baseCertRecord, pdf_storage_path: null, pdf_sha256: null },
        {
          id: 102,
          certificate_number: 'GDX-2025-LEGACY-11-22',
          verification_token: 'legacytok0123456789abcdef0123456789abcdef0123456',
          enrollment_id: 502,
          user_id: 10,
          course_id: 1,
          course_slug: 'legacy-course',
          student_name_snapshot: 'Legacy Student',
          course_name_snapshot: 'Legacy Course',
          organization_snapshot: 'Guidexa — Softmaxs LLP',
          instructor_name_snapshot: 'Mentor',
          course_completed_at: '2025-04-01T00:00:00Z',
          issued_at: '2025-04-02T00:00:00Z',
          status: 'active',
          pdf_storage_path: null,
          pdf_sha256: null,
        },
      ];

      _setActiveRepo({
        findCertificateById: async (id) => certs.find((c) => c.id === Number(id)) || null,
        findCertificateByIdentifier: async (ident) =>
          certs.find((c) => c.certificate_number === ident || c.verification_token === ident) || null,
        updateCertificatePdfArtifact: async (id, { pdf_storage_path, pdf_sha256 }) => {
          const target = certs.find((c) => c.id === Number(id));
          if (target && !target.pdf_storage_path) {
            target.pdf_storage_path = pdf_storage_path;
            target.pdf_sha256 = pdf_sha256;
          }
          return target || null;
        },
        recordCertificateAudit: async () => true,
      });

      const persisted = await renderAndPersistCertificatePdf({
        certificate: certs[0],
        designJson: createSampleLayout({ orientation: 'landscape' }),
      });

      assert.equal(certs[0].pdf_storage_path, persisted.storagePath);
      assert.equal(certs[0].pdf_sha256, persisted.sha256);

      // Downloading reads the stored immutable PDF and validates SHA-256
      const downloaded = await downloadCertificatePdf(101, 10, 'user');
      assert.equal(downloaded.contentType, 'application/pdf');
      assert.equal(downloaded.sha256, persisted.sha256);
      assert.deepEqual(downloaded.buffer, persisted.buffer);

      // Legacy GDX cert verification & legacy static PDF download still work cleanly
      const gdxVerified = await verifyCertificate('GDX-2025-LEGACY-11-22');
      assert.equal(gdxVerified.is_valid, true);
      assert.equal(gdxVerified.certificate_number, 'GDX-2025-LEGACY-11-22');

      const gdxDownload = await downloadCertificatePdf(102, 10, 'user');
      assert.match(gdxDownload.buffer.subarray(0, 8).toString('latin1'), /^%PDF-1\.4/);

      // Rollback cleanup utility removes uncommitted file cleanly
      const removed = await removeUncommittedPrivatePdf(persisted.storagePath);
      assert.equal(removed, true);
    });

    it('renders centered mixed Latin + Devanagari runs with monotonically advancing X coordinates (no overlap)', async () => {
      const mixedLayout = {
        schema_version: 1,
        page_size: 'A4',
        orientation: 'landscape',
        qr: null,
        elements: [
          {
            id: 'mixed-stu',
            type: 'placeholder',
            x: 56,
            y: 220,
            width: 730,
            placeholder_key: 'student_name',
            font_family: 'NotoSans',
            font_weight: 'bold',
            font_size: 22,
            color: '#0F172A',
            align: 'center',
          },
        ],
      };

      const pdfBuf = await renderPdfKitCertificate(
        {
          certificate_number: 'VW-2026-MIXED-01',
          verification_url: 'https://vidyarthiwala.live/verify/mixed',
          student_name: 'Priya Verma / प्रिया वर्मा Very Long',
          course_name: 'AI & क्लाउड',
        },
        { designJson: mixedLayout }
      );

      assert.equal(pdfBuf.subarray(0, 5).toString('latin1'), '%PDF-');
      // Inflate PDF content streams using deterministic index scanning and verify monotonic Tm X coords
      const latin = pdfBuf.toString('latin1');
      let combinedDecoded = '';
      let scanPos = 0;
      while (true) {
        const sIdx = latin.indexOf('stream\n', scanPos);
        if (sIdx === -1) break;
        const eIdx = latin.indexOf('\nendstream', sIdx);
        if (eIdx === -1) break;
        const slice = Buffer.from(latin.slice(sIdx + 7, eIdx), 'latin1');
        try {
          combinedDecoded += zlib.inflateSync(slice).toString('latin1') + '\n';
        } catch {
          combinedDecoded += slice.toString('latin1') + '\n';
        }
        scanPos = eIdx + 10;
      }

      const tmCoords = [...combinedDecoded.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map((m) => ({
        x: Number(m[1]),
        y: Number(m[2]),
      }));
      assert.ok(tmCoords.length >= 6, `Expected >=6 positioned mixed-script tokens, got ${tmCoords.length}`);
      const firstLineY = tmCoords[0].y;
      const firstLineXs = tmCoords.filter((c) => Math.abs(c.y - firstLineY) < 10).map((c) => c.x);
      assert.ok(firstLineXs.length >= 4, 'Expected multiple font segments on first line');
      for (let i = 1; i < firstLineXs.length; i++) {
        assert.ok(
          firstLineXs[i] > firstLineXs[i - 1],
          `Overlapping/backward X coordinate on same line: ${JSON.stringify(firstLineXs)}`
        );
      }
    });
  });
});
