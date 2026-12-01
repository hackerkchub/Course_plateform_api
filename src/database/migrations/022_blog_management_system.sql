-- =============================================================================
-- Migration: 022_blog_management_system.sql
-- Module: Guidexa Blog Management System
-- Tables Created:
--   1. blog_categories
--   2. blogs
--   3. blog_tags
--   4. blog_tag_relations
--   5. blog_review_history
-- Target Database: course_platform_db (MySQL / MariaDB)
-- Character Set: utf8mb4 / Collation: utf8mb4_unicode_ci
-- =============================================================================

-- 1. Blog Categories Table
CREATE TABLE IF NOT EXISTS `blog_categories` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `slug` VARCHAR(120) NOT NULL,
  `description` TEXT NULL,
  `icon_url` VARCHAR(500) NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_blog_category_slug` (`slug`),
  INDEX `idx_blog_cat_active_order` (`is_active`, `display_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Blog Articles Table
CREATE TABLE IF NOT EXISTS `blogs` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `title` VARCHAR(255) NOT NULL,
  `slug` VARCHAR(255) NOT NULL,
  `excerpt` TEXT NULL,
  `content` LONGTEXT NOT NULL,
  `featured_image` VARCHAR(500) NULL,
  `featured_image_alt` VARCHAR(255) NULL,
  `category_id` BIGINT UNSIGNED NULL,
  `author_id` BIGINT UNSIGNED NULL,
  `author_type` ENUM('admin', 'instructor') NOT NULL DEFAULT 'admin',
  `author_name_snapshot` VARCHAR(150) NULL,
  `instructor_id` BIGINT UNSIGNED NULL,
  `status` ENUM('draft', 'pending_review', 'approved', 'published', 'rejected', 'archived', 'scheduled') NOT NULL DEFAULT 'draft',
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `reading_time_minutes` INT UNSIGNED NOT NULL DEFAULT 5,
  `view_count` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `share_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `published_at` DATETIME NULL,
  `scheduled_publish_at` DATETIME NULL,
  `reviewed_by` BIGINT UNSIGNED NULL,
  `reviewed_at` DATETIME NULL,
  `rejection_reason` TEXT NULL,
  `seo_title` VARCHAR(255) NULL,
  `seo_description` TEXT NULL,
  `seo_keywords` VARCHAR(500) NULL,
  `canonical_url` VARCHAR(500) NULL,
  `og_image_url` VARCHAR(500) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,

  UNIQUE KEY `uq_blog_slug` (`slug`),
  CONSTRAINT `fk_blog_category` FOREIGN KEY (`category_id`) REFERENCES `blog_categories` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_blog_author` FOREIGN KEY (`author_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_blog_instructor` FOREIGN KEY (`instructor_id`) REFERENCES `instructors` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_blog_reviewer` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,

  INDEX `idx_blog_status_published` (`status`, `published_at`),
  INDEX `idx_blog_author` (`author_id`, `status`),
  INDEX `idx_blog_instructor` (`instructor_id`, `status`),
  INDEX `idx_blog_category` (`category_id`, `status`),
  INDEX `idx_blog_featured` (`is_featured`, `status`),
  INDEX `idx_blog_scheduled` (`status`, `scheduled_publish_at`),
  INDEX `idx_blog_deleted` (`deleted_at`),
  FULLTEXT KEY `ft_blog_search` (`title`, `excerpt`, `content`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Blog Tags Table
CREATE TABLE IF NOT EXISTS `blog_tags` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(50) NOT NULL,
  `slug` VARCHAR(60) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_blog_tag_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Blog Tag Relations (Many-to-Many Map)
CREATE TABLE IF NOT EXISTS `blog_tag_relations` (
  `blog_id` BIGINT UNSIGNED NOT NULL,
  `tag_id` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`blog_id`, `tag_id`),
  CONSTRAINT `fk_btr_blog` FOREIGN KEY (`blog_id`) REFERENCES `blogs` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_btr_tag` FOREIGN KEY (`tag_id`) REFERENCES `blog_tags` (`id`) ON DELETE CASCADE,
  INDEX `idx_tag_blogs` (`tag_id`, `blog_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Blog Editorial Review History Table
CREATE TABLE IF NOT EXISTS `blog_review_history` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `blog_id` BIGINT UNSIGNED NOT NULL,
  `actor_id` BIGINT UNSIGNED NULL,
  `action` ENUM('created', 'submitted', 'approved', 'rejected', 'published', 'unpublished', 'scheduled', 'resubmitted', 'archived') NOT NULL,
  `previous_status` VARCHAR(50) NOT NULL,
  `new_status` VARCHAR(50) NOT NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_brh_blog` FOREIGN KEY (`blog_id`) REFERENCES `blogs` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_brh_actor` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  INDEX `idx_review_history_blog` (`blog_id`, `created_at`),
  INDEX `idx_review_history_actor` (`actor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
