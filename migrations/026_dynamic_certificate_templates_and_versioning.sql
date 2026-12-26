-- =====================================================================================
-- Migration: 026_dynamic_certificate_templates_and_versioning.sql
-- Module: Dynamic Certificate Templates, Versioning, Mappings, Reissue History & Events
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Prepares database schema for Batch B1 of the Dynamic Certificate Management System:
--   1. certificate_templates (with MariaDB virtual singleton key for 1 active default)
--   2. certificate_template_versions (with composite UNIQUE (id, template_id) ownership)
--   3. course_certificate_mappings (composite FK prevents cross-template version binding)
--   4. certificate_reissue_history (ON DELETE RESTRICT preserves immutable audit history)
--   5. Additive columns/constraints on course_certificates & default 'Vidyarthiwala'
--   6. notification_settings seeds for 'certificate_issued' and 'certificate_revoked'
--
-- Safety Guarantees:
--   1. Strictly additive and idempotent using IF NOT EXISTS + information_schema guards.
--   2. Preserves all existing course_certificates rows, PKs, UNIQUE(enrollment_id), and
--      legacy GDX-* certificate numbers without modifying historical records.
--   3. Avoids cyclic FK DDL failures by deferring certificate_templates.active_version_id FK.
--   4. Protects referenced templates, versions, and reissue history via ON DELETE RESTRICT.
--   5. Limitation note (MariaDB 10.4): Immutability of published template version payloads
--      during future 'published' -> 'superseded' transitions is enforced at application level.
--
-- Rollback Reference (Manual emergency revert only if zero dependent rows exist):
--   ALTER TABLE course_certificates DROP FOREIGN KEY fk_cc_version_template;
--   ALTER TABLE course_certificates DROP FOREIGN KEY fk_cc_template;
--   ALTER TABLE course_certificates DROP FOREIGN KEY fk_cc_last_reissued_by;
--   ALTER TABLE course_certificates DROP CHECK chk_cc_template_version_pair;
--   ALTER TABLE course_certificates
--     DROP COLUMN last_reissued_by, DROP COLUMN last_reissued_at, DROP COLUMN reissue_count,
--     DROP COLUMN issuance_mode, DROP COLUMN render_snapshot_json, DROP COLUMN pdf_sha256,
--     DROP COLUMN pdf_storage_path, DROP COLUMN template_version_id, DROP COLUMN template_id;
--   DROP TABLE IF EXISTS certificate_reissue_history;
--   DROP TABLE IF EXISTS course_certificate_mappings;
--   ALTER TABLE certificate_templates DROP FOREIGN KEY fk_ct_active_version;
--   DROP TABLE IF EXISTS certificate_template_versions;
--   DROP TABLE IF EXISTS certificate_templates;
--   DELETE FROM notification_settings WHERE event_type IN ('certificate_issued', 'certificate_revoked');
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. certificate_templates
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certificate_templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(160) NOT NULL,
  description TEXT NULL DEFAULT NULL,
  status ENUM('draft', 'active', 'archived') NOT NULL DEFAULT 'draft',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  default_singleton_key TINYINT UNSIGNED AS (
    IF(is_default = 1 AND status = 'active' AND deleted_at IS NULL, 1, NULL)
  ) VIRTUAL,
  active_version_id BIGINT UNSIGNED NULL DEFAULT NULL,
  created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  updated_by BIGINT UNSIGNED NULL DEFAULT NULL,
  deleted_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ct_slug (slug),
  UNIQUE KEY uq_ct_single_active_default (default_singleton_key),
  INDEX idx_ct_status_default (status, is_default),
  INDEX idx_ct_active_version (active_version_id),
  INDEX idx_ct_deleted (deleted_at),
  CONSTRAINT fk_ct_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_ct_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------------------
-- 2. certificate_template_versions
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certificate_template_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  template_id BIGINT UNSIGNED NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  publication_status ENUM('draft', 'published', 'superseded') NOT NULL DEFAULT 'draft',
  schema_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  page_size ENUM('A4') NOT NULL DEFAULT 'A4',
  orientation ENUM('landscape', 'portrait') NOT NULL DEFAULT 'landscape',
  page_width_pt SMALLINT UNSIGNED NOT NULL DEFAULT 842,
  page_height_pt SMALLINT UNSIGNED NOT NULL DEFAULT 595,
  background_asset_path VARCHAR(500) NULL DEFAULT NULL,
  font_config_json JSON NULL,
  placeholder_config_json JSON NULL,
  qr_config_json JSON NULL,
  layout_config_json JSON NOT NULL,
  published_at DATETIME NULL DEFAULT NULL,
  published_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ctv_id_template (id, template_id),
  UNIQUE KEY uq_ctv_template_version (template_id, version_number),
  INDEX idx_ctv_status (template_id, publication_status),
  CONSTRAINT chk_ctv_page_dimensions CHECK (page_width_pt > 0 AND page_height_pt > 0),
  CONSTRAINT fk_ctv_template FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ctv_published_by FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_ctv_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Deferred composite FK: guarantees certificate_templates.active_version_id belongs to the same template
SET @has_fk_ct_active_version = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'certificate_templates'
    AND constraint_name = 'fk_ct_active_version'
);
SET @sql_stmt = IF(
  @has_fk_ct_active_version = 0,
  'ALTER TABLE certificate_templates ADD CONSTRAINT fk_ct_active_version FOREIGN KEY (active_version_id, id) REFERENCES certificate_template_versions(id, template_id) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- -------------------------------------------------------------------------------------
-- 3. course_certificate_mappings
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS course_certificate_mappings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NOT NULL,
  template_id BIGINT UNSIGNED NOT NULL,
  active_template_version_id BIGINT UNSIGNED NULL DEFAULT NULL,
  issuance_policy ENUM('auto', 'manual') NOT NULL DEFAULT 'auto',
  mapping_status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  updated_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ccm_course (course_id),
  INDEX idx_ccm_template (template_id),
  INDEX idx_ccm_version_tpl (active_template_version_id, template_id),
  INDEX idx_ccm_status (mapping_status),
  CONSTRAINT fk_ccm_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_ccm_template FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ccm_version_template FOREIGN KEY (active_template_version_id, template_id) REFERENCES certificate_template_versions(id, template_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ccm_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_ccm_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------------------
-- 4. certificate_reissue_history
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certificate_reissue_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  certificate_id BIGINT UNSIGNED NOT NULL,
  previous_certificate_number VARCHAR(64) NOT NULL,
  previous_verification_token VARCHAR(64) NOT NULL,
  previous_template_version_id BIGINT UNSIGNED NULL DEFAULT NULL,
  new_template_version_id BIGINT UNSIGNED NULL DEFAULT NULL,
  previous_pdf_storage_path VARCHAR(500) NULL DEFAULT NULL,
  previous_pdf_sha256 CHAR(64) NULL DEFAULT NULL,
  previous_snapshot_json JSON NULL,
  reissue_reason VARCHAR(500) NOT NULL,
  reissued_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_crh_cert (certificate_id),
  INDEX idx_crh_prev_token (previous_verification_token),
  INDEX idx_crh_prev_version (previous_template_version_id),
  INDEX idx_crh_new_version (new_template_version_id),
  CONSTRAINT fk_crh_certificate FOREIGN KEY (certificate_id) REFERENCES course_certificates(id) ON DELETE RESTRICT,
  CONSTRAINT fk_crh_prev_version FOREIGN KEY (previous_template_version_id) REFERENCES certificate_template_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_crh_new_version FOREIGN KEY (new_template_version_id) REFERENCES certificate_template_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_crh_reissued_by FOREIGN KEY (reissued_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------------------
-- 5. Additive extensions to course_certificates (preserving UNIQUE(enrollment_id) & legacy rows)
-- -------------------------------------------------------------------------------------

-- 5a. Update organization_snapshot column default from legacy 'Guidexa — Softmaxs LLP' to 'Vidyarthiwala'
SET @needs_org_default_update = (
  SELECT IF(
    COALESCE(COLUMN_DEFAULT, '') LIKE '%Vidyarthiwala%',
    0,
    1
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'organization_snapshot'
  LIMIT 1
);
SET @sql_stmt = IF(
  @needs_org_default_update = 1,
  'ALTER TABLE course_certificates MODIFY COLUMN organization_snapshot VARCHAR(255) NOT NULL DEFAULT ''Vidyarthiwala''',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5b. Add template_id
SET @has_cc_template_id = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'template_id'
);
SET @sql_stmt = IF(
  @has_cc_template_id = 0,
  'ALTER TABLE course_certificates ADD COLUMN template_id BIGINT UNSIGNED NULL DEFAULT NULL AFTER course_id',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5c. Add template_version_id
SET @has_cc_template_version_id = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'template_version_id'
);
SET @sql_stmt = IF(
  @has_cc_template_version_id = 0,
  'ALTER TABLE course_certificates ADD COLUMN template_version_id BIGINT UNSIGNED NULL DEFAULT NULL AFTER template_id',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5d. Add pdf_storage_path
SET @has_cc_pdf_storage_path = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'pdf_storage_path'
);
SET @sql_stmt = IF(
  @has_cc_pdf_storage_path = 0,
  'ALTER TABLE course_certificates ADD COLUMN pdf_storage_path VARCHAR(500) NULL DEFAULT NULL AFTER verification_token',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5e. Add pdf_sha256
SET @has_cc_pdf_sha256 = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'pdf_sha256'
);
SET @sql_stmt = IF(
  @has_cc_pdf_sha256 = 0,
  'ALTER TABLE course_certificates ADD COLUMN pdf_sha256 CHAR(64) NULL DEFAULT NULL AFTER pdf_storage_path',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5f. Add render_snapshot_json
SET @has_cc_render_snapshot_json = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'render_snapshot_json'
);
SET @sql_stmt = IF(
  @has_cc_render_snapshot_json = 0,
  'ALTER TABLE course_certificates ADD COLUMN render_snapshot_json JSON NULL AFTER pdf_sha256',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5g. Add issuance_mode
SET @has_cc_issuance_mode = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'issuance_mode'
);
SET @sql_stmt = IF(
  @has_cc_issuance_mode = 0,
  'ALTER TABLE course_certificates ADD COLUMN issuance_mode ENUM(''auto'', ''manual'', ''admin'', ''reissue'') NOT NULL DEFAULT ''auto'' AFTER status',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5h. Add reissue_count
SET @has_cc_reissue_count = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'reissue_count'
);
SET @sql_stmt = IF(
  @has_cc_reissue_count = 0,
  'ALTER TABLE course_certificates ADD COLUMN reissue_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER issuance_mode',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5i. Add last_reissued_at
SET @has_cc_last_reissued_at = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'last_reissued_at'
);
SET @sql_stmt = IF(
  @has_cc_last_reissued_at = 0,
  'ALTER TABLE course_certificates ADD COLUMN last_reissued_at DATETIME NULL DEFAULT NULL AFTER reissue_count',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5j. Add last_reissued_by
SET @has_cc_last_reissued_by = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'last_reissued_by'
);
SET @sql_stmt = IF(
  @has_cc_last_reissued_by = 0,
  'ALTER TABLE course_certificates ADD COLUMN last_reissued_by BIGINT UNSIGNED NULL DEFAULT NULL AFTER last_reissued_at',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5k. Add indexes on course_certificates
SET @has_idx_cc_tpl_ver = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND index_name = 'idx_cc_template_version'
);
SET @sql_stmt = IF(
  @has_idx_cc_tpl_ver = 0,
  'CREATE INDEX idx_cc_template_version ON course_certificates (template_version_id, template_id)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_idx_cc_reissued_by = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND index_name = 'idx_cc_last_reissued_by'
);
SET @sql_stmt = IF(
  @has_idx_cc_reissued_by = 0,
  'CREATE INDEX idx_cc_last_reissued_by ON course_certificates (last_reissued_by)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5l. Add CHECK & Foreign Key constraints on course_certificates
-- CHECK prevents orphan template_version_id without template_id bypassing composite FK MATCH SIMPLE
SET @has_chk_cc_pair = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND constraint_name = 'chk_cc_template_version_pair'
);
SET @sql_stmt = IF(
  @has_chk_cc_pair = 0,
  'ALTER TABLE course_certificates ADD CONSTRAINT chk_cc_template_version_pair CHECK (template_version_id IS NULL OR template_id IS NOT NULL)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_fk_cc_template = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND constraint_name = 'fk_cc_template'
);
SET @sql_stmt = IF(
  @has_fk_cc_template = 0,
  'ALTER TABLE course_certificates ADD CONSTRAINT fk_cc_template FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_fk_cc_version_template = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND constraint_name = 'fk_cc_version_template'
);
SET @sql_stmt = IF(
  @has_fk_cc_version_template = 0,
  'ALTER TABLE course_certificates ADD CONSTRAINT fk_cc_version_template FOREIGN KEY (template_version_id, template_id) REFERENCES certificate_template_versions(id, template_id) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_fk_cc_last_reissued_by = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND constraint_name = 'fk_cc_last_reissued_by'
);
SET @sql_stmt = IF(
  @has_fk_cc_last_reissued_by = 0,
  'ALTER TABLE course_certificates ADD CONSTRAINT fk_cc_last_reissued_by FOREIGN KEY (last_reissued_by) REFERENCES users(id) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- -------------------------------------------------------------------------------------
-- 6. Seed notification_settings for Certificate Events
-- -------------------------------------------------------------------------------------
INSERT IGNORE INTO notification_settings
  (event_type, email_enabled, sms_enabled, whatsapp_enabled, inapp_enabled, notify_super_admin, notify_counsellor, notify_instructor, notify_student)
VALUES
  ('certificate_issued', 1, 0, 0, 1, 0, 0, 0, 1),
  ('certificate_revoked', 0, 0, 0, 1, 1, 0, 0, 0);
