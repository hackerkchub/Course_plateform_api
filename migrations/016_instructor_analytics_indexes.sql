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
-- 1. Additive Only: Adds performance-enhancing composite indexes without schema or table alterations.
-- 2. Non-blocking & Non-destructive: Existing production queries continue unaffected.
-- 3. High Scalability: Speeds up aggregations across audit_logs, lesson_progress, and enrollments.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

-- 1. Composite index for time-series activity trends on audit logs
-- Facilitates fast daily/weekly activity aggregation:
-- CREATE INDEX idx_audit_logs_action_created ON audit_logs (action, created_at);

-- 2. Composite index for student learning activity history
-- CREATE INDEX idx_audit_logs_actor_created ON audit_logs (actor_id, created_at);

-- 3. Composite index for course enrollment status lookups
-- CREATE INDEX idx_enrollments_course_status ON course_enrollments (course_id, enrollment_status);

-- 4. Composite index for lesson progress completion rate aggregations
-- CREATE INDEX idx_progress_lesson_completed ON lesson_progress (lesson_id, completed);
