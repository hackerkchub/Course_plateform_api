-- =====================================================================================
-- Migration: 024_admin_management_and_permissions.sql
-- Module: Administrator Registry, Granular Permissions & Single-Use Invitations
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Safety Guarantees:
-- 1. Additive Only: Reuses existing `users` table without duplicating user records.
--    Preserves all existing administrator accounts and default permissions (`NULL`).
-- 2. Stores ONLY SHA-256 hashes of invitation/reset tokens (`token_hash`), never plaintext.
-- 3. Idempotent execution using information_schema guards.
--
-- Rollback Instructions (if reverting before production dependency):
--   DROP TABLE IF EXISTS admin_invitations;
--   ALTER TABLE users DROP COLUMN permissions;
--   DELETE FROM notification_settings WHERE event_type IN ('admin_account_created', 'admin_invitation_sent');
-- =====================================================================================

-- 1. Add nullable JSON-serialized `permissions` column to `users`
SET @has_user_permissions = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND column_name = 'permissions'
);
SET @sql_stmt = IF(
  @has_user_permissions = 0,
  'ALTER TABLE users ADD COLUMN permissions TEXT NULL AFTER role',
  'SELECT 1'
);
PREPARE stmt FROM @sql_stmt;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Create `admin_invitations` table for short-lived, single-use token hashes
CREATE TABLE IF NOT EXISTS admin_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  purpose ENUM('invitation', 'password_reset') NOT NULL DEFAULT 'invitation',
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL DEFAULT NULL,
  invited_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_invitations_token_hash (token_hash),
  KEY idx_admin_invitations_user_expires (user_id, expires_at),
  KEY idx_admin_invitations_expires_used (expires_at, used_at),
  CONSTRAINT fk_admin_invitations_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_admin_invitations_actor FOREIGN KEY (invited_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Seed notification_settings for Administrator Provisioning & Invitations
INSERT IGNORE INTO notification_settings
  (event_type, email_enabled, sms_enabled, whatsapp_enabled, inapp_enabled, notify_super_admin, notify_counsellor, notify_instructor, notify_student)
VALUES
  ('admin_account_created', 0, 0, 0, 1, 1, 0, 0, 0),
  ('admin_invitation_sent', 1, 0, 0, 0, 0, 0, 0, 0);
