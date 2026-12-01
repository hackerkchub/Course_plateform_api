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
-- 1. Strictly Additive: Only creates performance-tuning indexes using IF NOT EXISTS syntax.
-- 2. Non-blocking & Non-destructive: No tables, columns, or constraints are dropped or altered.
-- 3. Production Isolation: Stored as a versioned migration for controlled deployment.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

-- 1. Accelerates student enrollment lookups by user and status
ALTER TABLE course_enrollments
  ADD INDEX IF NOT EXISTS idx_enrollments_user_status (user_id, enrollment_status);

-- 2. Accelerates student completed lesson aggregation and progress calculations
ALTER TABLE lesson_progress
  ADD INDEX IF NOT EXISTS idx_lesson_progress_user_comp_date (user_id, completed, updated_at);

-- 3. Accelerates assessment performance summaries, pass rates, and attempt scoring
ALTER TABLE assessment_attempts
  ADD INDEX IF NOT EXISTS idx_attempts_user_eval_date (user_id, status, is_passed, submitted_at);

-- 4. Accelerates question-level weak topic and incorrect answer analysis
ALTER TABLE student_answers
  ADD INDEX IF NOT EXISTS idx_answers_attempt_eval_correct (attempt_id, is_evaluated, is_correct);

-- 5. Accelerates daily active learning days and activity streak calculations
ALTER TABLE audit_logs
  ADD INDEX IF NOT EXISTS idx_audit_logs_actor_created (actor_id, created_at);

-- 6. Accelerates student certificate status lookups
ALTER TABLE course_certificates
  ADD INDEX IF NOT EXISTS idx_certificates_user_course_status (user_id, course_id, status);
