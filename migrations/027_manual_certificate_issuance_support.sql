-- =====================================================================================
-- Migration: 027_manual_certificate_issuance_support.sql
-- Module: Admin Manual Certificate Creation & Issuance
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Extends course_certificates to cleanly support admin manual certificate issuance
-- for both enrolled students (with optional incomplete progress) and non-enrolled
-- students without fabricating fake enrollment rows:
--   1. Relaxes enrollment_id to NULL DEFAULT NULL while preserving UNIQUE(enrollment_id)
--      so all enrollment-linked certificates remain strictly unique (MariaDB allows
--      multiple NULL rows in UNIQUE indexes).
--   2. Adds issued_by (FK -> users.id ON DELETE SET NULL) and manual_reason for
--      authorized admin provenance tracking.
--   3. Adds supporting composite indexes for (user_id, course_id, status),
--      issuance_mode filtering, and issued_by lookups.
--
-- Safety Guarantees:
--   - Additive and idempotent (guarded via information_schema).
--   - Preserves all existing certificates, enrollment links, verification tokens,
--     and legacy GDX-* / VW-* records.
-- =====================================================================================

-- 1. Make enrollment_id nullable while preserving UNIQUE(enrollment_id) & fk_certificates_enrollment
SET @is_cc_enrollment_not_null = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'enrollment_id'
    AND is_nullable = 'NO'
);
SET @sql_stmt = IF(
  @is_cc_enrollment_not_null > 0,
  'ALTER TABLE course_certificates MODIFY COLUMN enrollment_id BIGINT UNSIGNED NULL DEFAULT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Add issued_by column on course_certificates
SET @has_cc_issued_by = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'issued_by'
);
SET @sql_stmt = IF(
  @has_cc_issued_by = 0,
  'ALTER TABLE course_certificates ADD COLUMN issued_by BIGINT UNSIGNED NULL DEFAULT NULL AFTER issuance_mode',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Add manual_reason column on course_certificates
SET @has_cc_manual_reason = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND column_name = 'manual_reason'
);
SET @sql_stmt = IF(
  @has_cc_manual_reason = 0,
  'ALTER TABLE course_certificates ADD COLUMN manual_reason TEXT NULL DEFAULT NULL AFTER issued_by',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Add indexes for issued_by, issuance_mode, and (user_id, course_id, status)
SET @has_idx_cc_issued_by = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND index_name = 'idx_cc_issued_by'
);
SET @sql_stmt = IF(
  @has_idx_cc_issued_by = 0,
  'CREATE INDEX idx_cc_issued_by ON course_certificates (issued_by)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_idx_cc_issuance_mode = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND index_name = 'idx_cc_issuance_mode'
);
SET @sql_stmt = IF(
  @has_idx_cc_issuance_mode = 0,
  'CREATE INDEX idx_cc_issuance_mode ON course_certificates (issuance_mode)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_idx_cc_user_course_status = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND index_name = 'idx_cc_user_course_status'
);
SET @sql_stmt = IF(
  @has_idx_cc_user_course_status = 0,
  'CREATE INDEX idx_cc_user_course_status ON course_certificates (user_id, course_id, status)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5. Add FK constraint for issued_by -> users(id) ON DELETE SET NULL
SET @has_fk_cc_issued_by = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND constraint_name = 'fk_cc_issued_by'
);
SET @sql_stmt = IF(
  @has_fk_cc_issued_by = 0,
  'ALTER TABLE course_certificates ADD CONSTRAINT fk_cc_issued_by FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
