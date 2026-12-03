-- =====================================================================================
-- Migration: 017_student_analytics_indexes.sql
-- Module: Student Performance Analytics & Learning Insights System (Phase 10)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Adds non-destructive read-optimization composite indexes to support fast aggregation
-- for student personal dashboards, course analytics, assessment performance, and learning streaks.
--
-- Safety Guarantees:
-- 1. Strictly Additive & Idempotent: Uses information_schema.statistics + PREPARE/EXECUTE
--    so it works on BOTH MySQL 8.0 (where ADD INDEX IF NOT EXISTS is unsupported) and MariaDB 10.4+.
-- 2. Non-blocking & Retry-Safe: Partial failure retries skip already-created indexes cleanly.
-- 3. Production Isolation: Stored as a versioned migration for controlled deployment.
-- =====================================================================================

-- 1. Accelerates student enrollment lookups by user and status
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_enrollments'
    AND index_name = 'idx_enrollments_user_status'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_enrollments_user_status ON course_enrollments (user_id, enrollment_status)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Accelerates student completed lesson aggregation and progress calculations
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'lesson_progress'
    AND index_name = 'idx_lesson_progress_user_comp_date'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_lesson_progress_user_comp_date ON lesson_progress (user_id, completed, updated_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Accelerates assessment performance summaries, pass rates, and attempt scoring
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'assessment_attempts'
    AND index_name = 'idx_attempts_user_eval_date'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_attempts_user_eval_date ON assessment_attempts (user_id, status, is_passed, submitted_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Accelerates question-level weak topic and incorrect answer analysis
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'student_answers'
    AND index_name = 'idx_answers_attempt_eval_correct'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_answers_attempt_eval_correct ON student_answers (attempt_id, is_evaluated, is_correct)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5. Accelerates daily active learning days and activity streak calculations
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'audit_logs'
    AND index_name = 'idx_audit_logs_actor_created'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_audit_logs_actor_created ON audit_logs (actor_id, created_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 6. Accelerates student certificate status lookups
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_certificates'
    AND index_name = 'idx_certificates_user_course_status'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_certificates_user_course_status ON course_certificates (user_id, course_id, status)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
