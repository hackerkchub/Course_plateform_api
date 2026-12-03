-- =====================================================================================
-- Migration: 023_centralized_notification_system.sql
-- Module: Centralized Notifications, SMS Transport & Extended Event Settings
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Safety Guarantees:
-- 1. Additive Only: Extends existing ENUMs without removing existing values, adds
--    nullable/defaulted columns, and inserts new notification_settings rows with
--    INSERT IGNORE so repeated runs are idempotent.
-- 2. Backward Compatible: Preserves all existing notification rows, channels, and keys.
-- =====================================================================================

-- 1. Extend notifications.channel ENUM to include 'sms'
SET @needs_sms_channel = (
  SELECT IF(
    LOWER(COLUMN_TYPE) LIKE '%''sms''%',
    0,
    1
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'notifications'
    AND column_name = 'channel'
  LIMIT 1
);
SET @sql_stmt = IF(
  @needs_sms_channel = 1,
  'ALTER TABLE notifications MODIFY COLUMN channel ENUM(''email'', ''sms'', ''whatsapp'', ''inapp'') NOT NULL DEFAULT ''inapp''',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Extend notifications.status ENUM to include 'skipped'
SET @needs_skipped_status = (
  SELECT IF(
    LOWER(COLUMN_TYPE) LIKE '%''skipped''%',
    0,
    1
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'notifications'
    AND column_name = 'status'
  LIMIT 1
);
SET @sql_stmt = IF(
  @needs_skipped_status = 1,
  'ALTER TABLE notifications MODIFY COLUMN status ENUM(''queued'', ''processing'', ''sent'', ''failed'', ''skipped'') NOT NULL DEFAULT ''queued''',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Add notifications.title column if missing
SET @has_title_col = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'notifications'
    AND column_name = 'title'
);
SET @sql_stmt = IF(
  @has_title_col = 0,
  'ALTER TABLE notifications ADD COLUMN title VARCHAR(255) NULL AFTER template_name',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Add notifications.recipient_role column if missing
SET @has_role_col = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'notifications'
    AND column_name = 'recipient_role'
);
SET @sql_stmt = IF(
  @has_role_col = 0,
  'ALTER TABLE notifications ADD COLUMN recipient_role VARCHAR(50) NULL AFTER recipient',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 5. Add notification_settings.sms_enabled column if missing
SET @has_sms_enabled_col = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'notification_settings'
    AND column_name = 'sms_enabled'
);
SET @sql_stmt = IF(
  @has_sms_enabled_col = 0,
  'ALTER TABLE notification_settings ADD COLUMN sms_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER email_enabled',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 6. Index recipient_role and channel+status for Notifications Hub filtering
SET @has_hub_idx = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'notifications'
    AND index_name = 'idx_notifications_channel_status_created'
);
SET @sql_stmt = IF(
  @has_hub_idx = 0,
  'CREATE INDEX idx_notifications_channel_status_created ON notifications (channel, status, created_at)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 7. Seed default notification_settings rows for newly tracked business events
INSERT IGNORE INTO notification_settings
  (event_type, email_enabled, sms_enabled, whatsapp_enabled, inapp_enabled, notify_super_admin, notify_counsellor, notify_instructor, notify_student)
VALUES
  ('student_registered', 1, 0, 0, 1, 1, 1, 0, 1),
  ('contact_inquiry_assigned', 1, 0, 0, 1, 1, 1, 0, 0),
  ('contact_status_changed', 1, 0, 0, 1, 1, 1, 0, 0),
  ('demo_request_assigned', 1, 0, 0, 1, 1, 1, 1, 0),
  ('demo_status_changed', 1, 0, 0, 1, 1, 1, 1, 0),
  ('enrollment_status_changed', 1, 0, 1, 1, 1, 1, 1, 1);
