-- =====================================================================================
-- Migration: 012_demo_notification_settings_seed.sql
-- Module: Notification Settings Registration for Demo Scheduled & Completed
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- Revision: Phase 3C.3 Reliability & Cleanup
-- =====================================================================================
-- Description:
-- Registers initial notification settings for demo_scheduled and demo_completed idempotently.
-- Preserves existing settings and channel configurations via INSERT IGNORE on UNIQUE(event_type).
--
-- Safety Guarantees:
-- 1. Idempotency: Uses INSERT IGNORE against UNIQUE KEY idx_ns_event_type (event_type).
-- 2. Non-destructive: Existing rows and user-customized toggles are never overwritten.
-- 3. Safe Defaults: Follows the established security baseline (email=0, whatsapp=0, inapp=1).
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

INSERT IGNORE INTO notification_settings 
  (event_type, email_enabled, whatsapp_enabled, inapp_enabled, notify_super_admin, notify_counsellor, notify_instructor, notify_student)
VALUES
  ('demo_scheduled', 0, 0, 1, 1, 1, 1, 1),
  ('demo_completed', 0, 0, 1, 1, 1, 1, 1);
