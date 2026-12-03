-- =====================================================================================
-- Migration: 016_instructor_analytics_indexes.sql
-- Module: Instructor Teaching Dashboard & Course Analytics (Phase 9)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Performance optimization indexes for high-volume instructor teaching analytics,
-- engagement trend time-series, at-risk student detection, and progress aggregations.
--
-- Safety Guarantees:
-- 1. Additive Only: Adds performance-enhancing composite indexes without schema alterations.
-- 2. Non-blocking & Idempotent: Checks information_schema.statistics before CREATE INDEX
--    so repeated runs or MySQL 8.0 / MariaDB 10.4 upgrades never fail on existing indexes
--    and never raise ER_EMPTY_QUERY.
-- =====================================================================================

-- 1. Composite index for time-series activity trends on audit logs
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'audit_logs'
    AND index_name = 'idx_audit_logs_action_created'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_audit_logs_action_created ON audit_logs (action, created_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Composite index for student learning activity history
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

-- 3. Composite index for course enrollment status lookups
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'course_enrollments'
    AND index_name = 'idx_enrollments_course_status'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_enrollments_course_status ON course_enrollments (course_id, enrollment_status)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Composite index for lesson progress completion rate aggregations
SET @idx_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'lesson_progress'
    AND index_name = 'idx_progress_lesson_completed'
);
SET @sql_stmt = IF(
  @idx_exists = 0,
  'CREATE INDEX idx_progress_lesson_completed ON lesson_progress (lesson_id, completed)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
