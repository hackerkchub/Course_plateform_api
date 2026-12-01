-- =====================================================================================
-- Migration: 020_live_classes_and_session_management.sql
-- Module: Live Class & Session Management System (Phase 13)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Establishes a complete Live Class, Batch Session Scheduling, Lifecycle Management,
-- Secure Join Mechanism, Reconnection-Resistant Attendance Tracking, Recording Management,
-- and Session Analytics system for Guidexa Course Platform.
--
-- Safety Guarantees:
-- 1. Strictly Additive: Uses IF NOT EXISTS for all new tables.
-- 2. Non-blocking & Non-destructive: Existing production tables remain intact.
-- 3. Referential Integrity: Clean foreign keys cascading appropriately.
-- 4. High-Performance Indexing: Indexed on course_id, batch_id, instructor_id, scheduled_start_at, and status fields.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

-- 1. Live Class Sessions Table
CREATE TABLE IF NOT EXISTS live_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NOT NULL,
  batch_id BIGINT UNSIGNED NULL,
  module_id BIGINT UNSIGNED NULL,
  lesson_id BIGINT UNSIGNED NULL,
  instructor_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  scheduled_start_at DATETIME NOT NULL,
  scheduled_end_at DATETIME NOT NULL,
  duration_minutes INT UNSIGNED NOT NULL,
  timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
  meeting_provider ENUM('zoom', 'google_meet', 'jitsi', 'teams', 'custom', 'external') NOT NULL DEFAULT 'custom',
  meeting_url VARCHAR(500) NOT NULL,
  meeting_id VARCHAR(100) NULL,
  meeting_passcode VARCHAR(100) NULL,
  recording_url VARCHAR(500) NULL,
  recording_duration_minutes INT UNSIGNED NULL,
  recording_available_at DATETIME NULL,
  status ENUM('scheduled', 'live', 'completed', 'cancelled') NOT NULL DEFAULT 'scheduled',
  cancellation_reason TEXT NULL,
  max_participants INT UNSIGNED NULL,
  actual_start_at DATETIME NULL,
  actual_end_at DATETIME NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_sessions_batch FOREIGN KEY (batch_id) REFERENCES course_batches(id) ON DELETE SET NULL,
  CONSTRAINT fk_sessions_module FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE SET NULL,
  CONSTRAINT fk_sessions_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE SET NULL,
  CONSTRAINT fk_sessions_instructor FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_sessions_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  INDEX idx_sessions_course_status (course_id, status),
  INDEX idx_sessions_batch (batch_id),
  INDEX idx_sessions_instructor (instructor_id),
  INDEX idx_sessions_scheduled_start (scheduled_start_at),
  INDEX idx_sessions_status_start (status, scheduled_start_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Live Session Aggregated Attendance Table
CREATE TABLE IF NOT EXISTS live_session_attendance (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  first_joined_at DATETIME NOT NULL,
  last_joined_at DATETIME NOT NULL,
  last_left_at DATETIME NULL,
  total_duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  attendance_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  status ENUM('present', 'partial', 'absent') NOT NULL DEFAULT 'partial',
  is_manually_corrected BOOLEAN NOT NULL DEFAULT FALSE,
  corrected_by BIGINT UNSIGNED NULL,
  correction_reason TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_attendance_session FOREIGN KEY (session_id) REFERENCES live_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_attendance_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_attendance_corrector FOREIGN KEY (corrected_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_attendance_session_user (session_id, user_id),
  INDEX idx_attendance_user (user_id),
  INDEX idx_attendance_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Live Session Attendance Detailed Event Log (Audit & Reconnection Trail)
CREATE TABLE IF NOT EXISTS live_session_attendance_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  event_type ENUM('join', 'leave') NOT NULL,
  event_timestamp DATETIME NOT NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_events_session FOREIGN KEY (session_id) REFERENCES live_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_events_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_events_session_user (session_id, user_id, event_timestamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
