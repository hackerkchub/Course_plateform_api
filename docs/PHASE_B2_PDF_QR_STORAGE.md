# Phase B — Batch B2: PDFKit Renderer, QR Verification & Private Storage

## 1. Renderer Architecture & Registry

- **Engine Registry:** Managed by [`certificate-pdf.service.js`](../src/modules/certificates/certificate-pdf.service.js).
  - `'legacy-static-v1'` (`DEFAULT_PDF_ENGINE`): Preserved unchanged for backward compatibility with existing `GDX-*` and pre-B3 certificates. Generates synchronous A4 landscape PDF 1.4 buffers with Type 1 Helvetica.
  - `'pdfkit-qr-v1'` (`PDFKIT_QR_ENGINE`, [`certificate-pdfkit.renderer.js`](../src/modules/certificates/certificate-pdfkit.renderer.js)): Async pure-Node engine using `pdfkit` (`^0.21.0`) and `qrcode` (`^1.5.4`). Integrated via `registerCertificatePdfRenderer()`.

## 2. Declarative Layout & Page Configuration

- **Page Sizes:** Strictly `A4` (`72 pt = 1 inch`):
  - `landscape`: `842 x 595 pt`
  - `portrait`: `595 x 842 pt`
- **Coordinate System:** Origin `(0, 0)` at top-left, `+x` right, `+y` down. Elements outside page bounds are rejected (`400 Bad Request`); widths/heights clamp inside printable margins.
- **Supported Layers:** `text` (with safe allowlisted `{{placeholder}}` interpolation), `placeholder`, `image` (aspect-ratio preserved via `fit`), `rect`, `line`, optional `background`, and optional `qr`.

## 3. Bundled Fonts, Licensing & Hindi Support

- **Bundled Fonts (`src/assets/fonts/`):**
  - `NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`
  - `NotoSansDevanagari-Regular.ttf`, `NotoSansDevanagari-Bold.ttf`
  - License: SIL Open Font License 1.1 (`src/assets/fonts/OFL.txt`).
- **Multi-Script Routing:** `segmentTextByScript()` splits mixed Latin/Devanagari strings using `fontkit.hasGlyphForCodePoint()` and Devanagari block detection. Unrenderable characters across all bundled fonts fall back to U+FFFD without silently converting Hindi text to Latin.
- **Devanagari Shaping Verification Status:**
  - **Verified at `fontkit` GSUB/GPOS layout level (`dev2`/`deva`):** Conjunct ligatures (`क्ष` -> `k_ssa-deva`, `त्र` -> `t_ra-deva`, `ज्ञ` -> `j_nya-deva`, `द्य` -> `d_ya-deva`), pre-base `iMatra` reordering (`कि` -> `iMatra-deva.04 + ka-deva`), `reph` (`कर्म`), and combined `iiMatra_reph-deva` (`विद्यार्थीवाला`) lay out properly in `pdfkit` (`fontkit` `TTFFont`).
  - **Pending Human Visual Sign-off:** Visual pixel review of rendered sample Hindi PDFs in desktop/browser PDF viewers must be completed during staging QA before claiming final visual sign-off for complex multi-line Devanagari paragraphs.

## 4. QR Code Verification Contract

- Uses existing verified Phase A route ([`brand.js`](../src/config/brand.js)): `${getCourseSiteUrl()}/verify/<opaque-verification-token>` (e.g. `https://vidyarthiwala.live/verify/<48-hex-token>`).
- Embedded as a crisp 3x-oversampled PNG QR code (`errorCorrectionLevel: 'M'`, default `2` quiet-zone modules).
- Never embeds `user_id`, `enrollment_id`, `email`, or `phone`. Does not rotate or mint tokens inside the renderer.

## 5. Private Storage, Atomicity & SHA-256

- Implemented in [`certificate-storage.service.js`](../src/modules/certificates/certificate-storage.service.js).
- Writes strictly inside `<UPLOAD_DIR>/private/certificates/<YYYY>/<MM>/<prefix>-<uuid>.pdf` (logical `/private/certificates/...`).
- Uses `fs.promises.open(..., 'wx', 0o640)` temp files + `sync()` + atomic `rename()`. Temp files are unlinked on any error.
- **Immutability:** Refuses to overwrite existing files (`409 Conflict`). Computes lowercase 64-char hex `sha256` from final disk bytes and persists (`pdf_storage_path`, `pdf_sha256`) cleanly when Migration `026` columns exist (while remaining backward-compatible pre-026).

## 6. Security Controls & Limitations

- Rejects remote URLs (`http(s)://`, `data:`, `javascript:`), `..` traversal, `.svg`/HTML/executable files, and corrupted buffers.
- Image assets must reside under `/files/certificate-assets/` or `/files/images/` (PNG/JPEG only; **WebP is rejected cleanly with 400** because PDFKit natively decodes PNG and JPEG only).

## 7. Hosting Notes & Local Test Commands

- **Shared cPanel CloudLinux Node 22:** Pure-Node stack (no Chromium). Ensure `<UPLOAD_DIR>/private/certificates/` is writable by the Node.js process user; `.github/workflows/deploy.yml` preserves `uploads/**`.
- **Run B2 Tests:**
  ```powershell
  node scripts/run-tests.mjs tests/phaseB2_pdf_qr_storage.test.js
  ```
