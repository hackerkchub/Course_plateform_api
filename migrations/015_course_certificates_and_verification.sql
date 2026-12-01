-- =====================================================================================
-- Migration: 015_course_certificates_and_verification.sql
-- Module: Course Completion, Certification & Certificate Verification (Phase 8)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Establishes persistent storage for issued course completion certificates, cryptographic
-- verification tokens, student/course snapshots, and revocation audit trails.
--
-- Safety Guarantees:
-- 1. Additive Only: Creates course_certificates with IF NOT EXISTS without modifying existing tables.
-- 2. Non-blocking & Non-destructive: Existing production tables remain untouched.
-- 3. Duplicate Prevention: UNIQUE KEY on enrollment_id strictly guarantees at most 1 certificate per enrollment.
-- 4. Cryptographic Integrity: UNIQUE KEYs on certificate_number and verification_token.
-- 5. Snapshot Immutability: Stores historical student and course names at time of issuance.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS course_certificates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  certificate_number VARCHAR(64) NOT NULL UNIQUE,
  verification_token VARCHAR(64) NOT NULL UNIQUE,
  enrollment_id BIGINT UNSIGNED NOT NULL UNIQUE,
  user_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  student_name_snapshot VARCHAR(255) NOT NULL,
  course_name_snapshot VARCHAR(255) NOT NULL,
  organization_snapshot VARCHAR(255) NOT NULL DEFAULT 'Guidexa — Softmaxs LLP',
  instructor_name_snapshot VARCHAR(255) NULL,
  course_completed_at DATETIME NOT NULL,
  issued_at DATETIME NOT NULL,
  status ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
  revoked_at DATETIME NULL,
  revoked_by BIGINT UNSIGNED NULL,
  revocation_reason TEXT NULL,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_certificates_enrollment FOREIGN KEY (enrollment_id) REFERENCES course_enrollments(id) ON DELETE RESTRICT,
  CONSTRAINT fk_certificates_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_certificates_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_certificates_revoker FOREIGN KEY (revoked_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_certificates_user (user_id),
  INDEX idx_certificates_course (course_id),
  INDEX idx_certificates_status (status),
  INDEX idx_certificates_number (certificate_number),
  INDEX idx_certificates_token (verification_token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
