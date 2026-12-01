-- =====================================================================================
-- Migration: 021_course_content_delivery_and_video_learning.sql
-- Module: Course Content Delivery & Video Learning System (Phase 14)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Establishes a comprehensive, secure Course Content Delivery, Multi-Provider Video
-- Metadata, High-Integrity Video Playback Progress, Learning Resources Storage,
-- Lesson Completion Rules, and Content Analytics system for Guidexa Course Platform.
--
-- Safety Guarantees:
-- 1. Strictly Additive: Uses IF NOT EXISTS for all new tables.
-- 2. Non-blocking & Non-destructive: Existing production tables remain intact.
-- 3. Referential Integrity: Clean foreign keys cascading appropriately.
-- 4. High-Performance Indexing: Indexed on lesson_id, user_id, display_order, and completion flags.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

-- 1. Lesson Content Blocks Table (Text, Rich Text, Transcripts, Content Items)
CREATE TABLE IF NOT EXISTS lesson_contents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lesson_id BIGINT UNSIGNED NOT NULL,
  content_type ENUM('video', 'article', 'document', 'resource', 'code', 'external_link') NOT NULL DEFAULT 'article',
  title VARCHAR(255) NOT NULL,
  body LONGTEXT NULL COMMENT 'Rich text / markdown / transcript / code body',
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INT UNSIGNED NOT NULL DEFAULT 1,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_contents_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE CASCADE,
  INDEX idx_contents_lesson_order (lesson_id, display_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Lesson Video Metadata Table (Multi-Provider Video Engine)
CREATE TABLE IF NOT EXISTS lesson_video_metadata (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lesson_id BIGINT UNSIGNED NOT NULL UNIQUE,
  provider ENUM('custom', 'youtube', 'vimeo', 'cloudflare_stream', 'aws_s3', 'external') NOT NULL DEFAULT 'custom',
  video_key VARCHAR(255) NULL COMMENT 'External video identifier or object key',
  playback_url VARCHAR(500) NOT NULL COMMENT 'Secure stream or authorized playback reference',
  thumbnail_url VARCHAR(500) NULL,
  duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  captions_url VARCHAR(500) NULL COMMENT 'VTT/SRT transcript or subtitle URL',
  captions_language VARCHAR(10) NULL DEFAULT 'en',
  resolution VARCHAR(50) NULL DEFAULT '1080p',
  completion_threshold_percentage DECIMAL(5, 2) NOT NULL DEFAULT 80.00 COMMENT 'Percentage of video required to mark lesson complete',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_video_meta_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE CASCADE,
  INDEX idx_video_meta_duration (duration_seconds)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Lesson Learning Resources Table (Private Downloadable Files & References)
CREATE TABLE IF NOT EXISTS lesson_resources (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lesson_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  resource_type ENUM('pdf', 'code', 'archive', 'document', 'link', 'other') NOT NULL DEFAULT 'pdf',
  file_name VARCHAR(255) NULL,
  file_path VARCHAR(500) NULL COMMENT 'Private server storage path e.g. uploads/private/lesson-resources/',
  file_size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  mime_type VARCHAR(100) NULL,
  external_url VARCHAR(500) NULL,
  is_downloadable BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_resources_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE CASCADE,
  INDEX idx_resources_lesson (lesson_id, display_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Lesson Video Playback Progress Table (High-Integrity Anti-Cheat Progress Tracking)
CREATE TABLE IF NOT EXISTS lesson_video_progress (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  lesson_id BIGINT UNSIGNED NOT NULL,
  last_position_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  max_watched_position_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  watched_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  watch_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at DATETIME NULL,
  last_heartbeat_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_vprogress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_vprogress_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE CASCADE,
  UNIQUE KEY uq_user_lesson_vprogress (user_id, lesson_id),
  INDEX idx_vprogress_lesson_user (lesson_id, user_id),
  INDEX idx_vprogress_completed (is_completed)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
