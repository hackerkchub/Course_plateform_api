-- =====================================================================================
-- Migration: 019_discussion_forum_and_doubt_management.sql
-- Module: Discussion Forum & Doubt Management System (Phase 12)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Establishes a comprehensive, multi-type Discussion Forum, Lesson & Assignment Doubt,
-- Instructor Response, Accepted Answer, Moderation, and Analytics system.
--
-- Safety Guarantees:
-- 1. Strictly Additive: Uses IF NOT EXISTS for all new tables.
-- 2. Non-blocking & Non-destructive: Existing production tables remain intact.
-- 3. Referential Integrity: Clean foreign keys cascading appropriately.
-- 4. High-Performance Indexing: Indexed on course_id, status, thread_type, user_id, and timestamps.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

-- 1. Discussion Threads Table
CREATE TABLE IF NOT EXISTS discussion_threads (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NULL,
  lesson_id BIGINT UNSIGNED NULL,
  assignment_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  thread_type ENUM('discussion', 'doubt', 'general', 'assignment') NOT NULL DEFAULT 'doubt',
  title VARCHAR(255) NOT NULL,
  body LONGTEXT NOT NULL,
  tags JSON NULL COMMENT 'Array of string tags e.g. ["javascript", "async"]',
  status ENUM('open', 'answered', 'resolved', 'reopened', 'closed') NOT NULL DEFAULT 'open',
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  view_count INT UNSIGNED NOT NULL DEFAULT 0,
  reply_count INT UNSIGNED NOT NULL DEFAULT 0,
  upvote_count INT UNSIGNED NOT NULL DEFAULT 0,
  accepted_reply_id BIGINT UNSIGNED NULL,
  moderation_status ENUM('approved', 'flagged', 'hidden') NOT NULL DEFAULT 'approved',
  moderated_by BIGINT UNSIGNED NULL,
  moderation_reason TEXT NULL,
  moderated_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  CONSTRAINT fk_threads_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_threads_module FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE SET NULL,
  CONSTRAINT fk_threads_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE SET NULL,
  CONSTRAINT fk_threads_assignment FOREIGN KEY (assignment_id) REFERENCES course_assignments(id) ON DELETE SET NULL,
  CONSTRAINT fk_threads_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_threads_moderator FOREIGN KEY (moderated_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_threads_course_status (course_id, status),
  INDEX idx_threads_course_type (course_id, thread_type),
  INDEX idx_threads_lesson (lesson_id),
  INDEX idx_threads_assignment (assignment_id),
  INDEX idx_threads_user (user_id),
  INDEX idx_threads_created_at (created_at),
  INDEX idx_threads_pinned_updated (is_pinned, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Discussion Replies Table
CREATE TABLE IF NOT EXISTS discussion_replies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  thread_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  body LONGTEXT NOT NULL,
  is_instructor_reply BOOLEAN NOT NULL DEFAULT FALSE,
  is_accepted_answer BOOLEAN NOT NULL DEFAULT FALSE,
  upvote_count INT UNSIGNED NOT NULL DEFAULT 0,
  moderation_status ENUM('approved', 'flagged', 'hidden') NOT NULL DEFAULT 'approved',
  moderated_by BIGINT UNSIGNED NULL,
  moderation_reason TEXT NULL,
  moderated_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  CONSTRAINT fk_replies_thread FOREIGN KEY (thread_id) REFERENCES discussion_threads(id) ON DELETE CASCADE,
  CONSTRAINT fk_replies_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_replies_moderator FOREIGN KEY (moderated_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_replies_thread_created (thread_id, created_at),
  INDEX idx_replies_user (user_id),
  INDEX idx_replies_accepted (is_accepted_answer)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Discussion Reports (Moderation Queue)
CREATE TABLE IF NOT EXISTS discussion_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reporter_id BIGINT UNSIGNED NOT NULL,
  thread_id BIGINT UNSIGNED NULL,
  reply_id BIGINT UNSIGNED NULL,
  reason ENUM('spam', 'harassment', 'inappropriate', 'misinformation', 'other') NOT NULL,
  details TEXT NULL,
  status ENUM('pending', 'reviewed', 'dismissed', 'action_taken') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  review_notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_thread FOREIGN KEY (thread_id) REFERENCES discussion_threads(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_reply FOREIGN KEY (reply_id) REFERENCES discussion_replies(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_reports_user_thread (reporter_id, thread_id),
  UNIQUE KEY uq_reports_user_reply (reporter_id, reply_id),
  INDEX idx_reports_status (status),
  INDEX idx_reports_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Discussion Helpful / Upvote Votes
CREATE TABLE IF NOT EXISTS discussion_upvotes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  thread_id BIGINT UNSIGNED NULL,
  reply_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_upvotes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_upvotes_thread FOREIGN KEY (thread_id) REFERENCES discussion_threads(id) ON DELETE CASCADE,
  CONSTRAINT fk_upvotes_reply FOREIGN KEY (reply_id) REFERENCES discussion_replies(id) ON DELETE CASCADE,
  UNIQUE KEY uq_upvotes_user_thread (user_id, thread_id),
  UNIQUE KEY uq_upvotes_user_reply (user_id, reply_id),
  INDEX idx_upvotes_thread (thread_id),
  INDEX idx_upvotes_reply (reply_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
