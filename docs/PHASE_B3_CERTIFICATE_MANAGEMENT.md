# Phase B — Batch B3: Complete Dynamic Certificate Management System

**Workspace:** `D:\Course_plateform\backend`  
**Database Engine Verified:** MariaDB `10.4.32` (`utf8mb4_unicode_ci`, local disposable `course_platform_db`, Migration `026`)  
**Rendering Engine:** Pure-Node `pdfkit-qr-v1` (A4 Landscape & Portrait, bundled Noto Sans + Noto Sans Devanagari fonts, QRCode embedded, private UUID filesystem storage, SHA-256 integrity hash)

---

## 1. Architecture Overview

Batch B3 integrates the Phase A prerequisite hardening, Batch B1 schema (`026_dynamic_certificate_templates_and_versioning.sql`), and Batch B2 PDF/QR renderer (`pdfkit-qr-v1`) & private storage service into one unified certificate lifecycle:

1. **Template & Version Lifecycle (`certificate-template.service.js`, `certificate-template.repository.js`):**
   - Admins create certificate templates starting in `draft` status with an initial editable `v1` draft version.
   - Draft versions can be edited repeatedly and previewed synchronously (`POST .../preview`) as isolated in-memory PDFs without touching database records, filesystem storage, or notification queues.
   - Publishing a draft version (`POST .../publish`) executes inside a MariaDB transaction: validates layout bounds, uploaded asset files, and bundled fonts; supersedes prior `published` versions of that template; locks the published version permanently (`409 Conflict` on subsequent edits); and activates the template.
   - Setting a default template (`POST .../set-default`) clears prior defaults and sets the single active default protected by MariaDB `VIRTUAL` generated column unique index `uq_ct_single_active_default`.
2. **Course-Certificate Mapping & Effective Resolution (`resolveEffectiveTemplateForCourse`):**
   - Each course may optionally configure an entry in `course_certificate_mappings` (enforcing composite foreign key `(active_template_version_id, template_id)`).
   - Default active template resolution occurs **only** when a course has no explicit mapping. Inactive mappings or archived templates explicitly fail issuance (`400`) instead of silently falling back to `legacy-static-v1`.
3. **Completion, Issuance & Private Persistence (`certificate.service.js`, `certificate.repository.js`):**
   - Supports `auto` (during course completion finalization) and `manual` / `admin` issuance modes.
   - Rejects active enrollments whose `access_expires_at` has elapsed prior to completion, while preserving eligibility and certificate download rights for students who completed before access expiration (`enrollment_status = 'completed'`).
   - Enforces `FOR UPDATE` row locking + `UNIQUE(enrollment_id)` race protection and deletes any uncommitted private PDF artifact if the database transaction fails or rolls back.
   - Strips `pdf_storage_path` and `previous_pdf_storage_path` from all JSON responses (`sanitizeCertificateRecord`, `sanitizeReissueHistoryRecord`).
4. **Controlled Reissue, Revocation & Public Verification:**
   - **Reissue (`POST /api/admin/certificates/:certificateId/reissue`):** Preserves `certificate_number` and `enrollment_id`, rotates `verification_token`, renders a fresh `pdfkit-qr-v1` PDF under a new UUID storage path (never overwriting `previous_pdf_storage_path`), records an immutable entry in `certificate_reissue_history`, increments `reissue_count`, updates `issuance_mode = 'reissue'`, and writes an immutable `certificate.reissued` audit log.
   - **Superseded Token Verification:** Public `GET /api/certificates/verify/:identifier` recognizes rotated previous tokens via `certificate_reissue_history` and returns `{ is_valid: false, status: 'superseded', certificate_number, course_name, superseded_at }` with zero PII, internal reasons, or storage paths.
   - **Revocation (`POST /api/admin/certificates/:certificateId/revoke`):** Transactional status transition preserving private PDF files and reissue history, blocking future downloads (`400`) and future reissues (`400`).
5. **Post-Commit Notifications:**
   - `certificate_issued` (including reissues with distinct `event_id: "${certId}_reissue_${reissueCount}"`) and `certificate_revoked` (`event_id: "${certId}_revoked"`) dispatch strictly after transaction commit, preventing false notifications on rollback.

---

## 2. RBAC Matrix

| Endpoint Group | `super_admin` | `admin` (`certificates` perm) | `admin` (without perm) | `instructor` | `user` (Student) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Public Verify (`GET /api/certificates/verify/:identifier`) | Public | Public | Public | Public | Public |
| Student Self Routes (`/api/certificates/me`, `/claim`, `/complete`, `/:id`, `/:id/download`) | Own/Scoped | Own/Scoped | Own/Scoped | Own/Scoped | Own (`403` others) |
| Admin Reads (`GET /api/admin/certificates`, `/eligibility`, `/:id`, `/:id/reissue-history`, `/:id/audits`) | Allowed | Allowed | `403` | **Read-only on assigned courses** (`403` unassigned) | `403` |
| Admin Certificate Writes (`POST /issue`, `/:id/reissue`, `/:id/revoke`) | Allowed | Allowed | `403` | **`403` Denied** | `403` |
| Template & Version APIs (`/api/admin/certificates/templates*`) | Allowed | Allowed | `403` | **`403` Denied** | `403` |
| Course Mapping APIs (`/api/admin/certificates/mappings*`) | Allowed | Allowed | `403` | **`403` Denied** | `403` |

---

## 3. API Endpoints Reference (`/api/admin/certificates` & `/api/certificates`)

### Templates & Versions (`/api/admin/certificates/templates`)
- `GET /templates` — List templates (`status`, `search`, `page`, `limit`)
- `POST /templates` — Create draft template + initial `v1` draft version
- `GET /templates/:templateId` — Template details & version list
- `PATCH /templates/:templateId` — Update metadata (`name`, `description`, `status`)
- `DELETE /templates/:templateId` — Archive template (`409` if mapped actively or active default without replacement)
- `POST /templates/:templateId/set-default` — Set single active default template
- `GET /templates/:templateId/versions` — List all versions (`draft`, `published`, `superseded`)
- `POST /templates/:templateId/versions` — Create new draft version (optionally cloning `base_version_id`)
- `PATCH /templates/:templateId/versions/:versionId` — Edit draft version (`409` if published/superseded)
- `POST /templates/:templateId/versions/:versionId/preview` — Render sample PDF stream (`application/pdf`, `Cache-Control: no-store`)
- `POST /templates/:templateId/versions/:versionId/publish` — Publish immutable version & optionally activate

### Course Mappings (`/api/admin/certificates/mappings`)
- `GET /mappings` — List course-to-template mappings (`course_id`, `template_id`, `mapping_status`)
- `GET /mappings/:courseId` — Inspect course mapping + current default template info
- `PUT /mappings/:courseId` — Upsert course mapping (`template_id`, `active_template_version_id`, `issuance_policy`, `mapping_status`)
- `PATCH /mappings/:courseId/status` — Activate or pause course mapping (`active` / `inactive`)
- `DELETE /mappings/:courseId` — Remove explicit course mapping (course reverts to active default template)

### Issuance, Reissue, Revocation & History (`/api/admin/certificates`)
- `GET /` — Paginated certificate ledger (filterable by `course_id`, `user_id`, `status`, `issuance_mode`, `certificate_number`, `search`)
- `GET /eligibility` — Check student/course eligibility
- `POST /issue` — Manual admin issuance (supports optional `template_id`, `template_version_id`, `issuance_mode`)
- `GET /:certificateId` — Certificate detail view (sanitized)
- `GET /:certificateId/reissue-history` — Reissue history trail (sanitized)
- `GET /:certificateId/audits` — Immutable audit log entries for the certificate
- `POST /:certificateId/reissue` — Reissue active certificate (requires `reason`, rotates `verification_token`, writes new PDF + history)
- `POST /:certificateId/revoke` — Revoke active certificate (requires `reason`)
