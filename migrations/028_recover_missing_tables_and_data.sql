-- =====================================================================================
-- Migration: 028_recover_missing_tables_and_data.sql
-- Module: Recovery of Missing Tables & Seed Data from Local Snapshot vs Production Dump
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0.46 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Tables Covered (6 tables absent in uploaded g9expert_course_plateform_db dump):
--   1. admin_invitations (0 rows)
--   2. homepage_settings (0 rows)
--   3. homepage_sections (11 rows)
--   4. homepage_testimonials (0 rows)
--   5. homepage_success_stories (0 rows)
--   6. homepage_faqs (6 rows)
--
-- Safety Guarantees:
--   - Additive and strictly idempotent (CREATE TABLE IF NOT EXISTS + INSERT IGNORE).
--   - Preserves existing IDs, NULLs, JSON payloads, timestamps, and AUTO_INCREMENT values.
--   - Never drops, truncates, or overwrites existing tables or records.
-- =====================================================================================

-- --------------------------------------------------------
-- Table structure for missing table `admin_invitations`
-- Source row count: 0 | Engine: InnoDB | Collation: utf8mb4_unicode_ci | AUTO_INCREMENT: 1
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS `admin_invitations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `token_hash` char(64) NOT NULL,
  `purpose` enum('invitation','password_reset') NOT NULL DEFAULT 'invitation',
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `invited_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admin_invitations_token_hash` (`token_hash`),
  KEY `idx_admin_invitations_user_expires` (`user_id`,`expires_at`),
  KEY `idx_admin_invitations_expires_used` (`expires_at`,`used_at`),
  KEY `fk_admin_invitations_actor` (`invited_by`),
  CONSTRAINT `fk_admin_invitations_actor` FOREIGN KEY (`invited_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_admin_invitations_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- No records in local table `admin_invitations` (0 rows exported).

-- --------------------------------------------------------
-- Table structure for missing table `homepage_settings`
-- Source row count: 0 | Engine: InnoDB | Collation: utf8mb4_unicode_ci
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS `homepage_settings` (
  `id` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `hero_json` json DEFAULT NULL,
  `banners_json` json DEFAULT NULL,
  `benefits_json` json DEFAULT NULL,
  `why_choose_json` json DEFAULT NULL,
  `app_promo_json` json DEFAULT NULL,
  `footer_json` json DEFAULT NULL,
  `seo_json` json DEFAULT NULL,
  `updated_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_homepage_settings_updated_by` (`updated_by`),
  CONSTRAINT `fk_homepage_settings_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_homepage_settings_singleton` CHECK (`id` = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- No records in local table `homepage_settings` (0 rows exported).

-- --------------------------------------------------------
-- Table structure for missing table `homepage_sections`
-- Source row count: 11 | Engine: InnoDB | Collation: utf8mb4_unicode_ci | AUTO_INCREMENT: 12
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS `homepage_sections` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `section_key` varchar(64) NOT NULL,
  `title` varchar(180) NOT NULL,
  `subtitle` varchar(400) DEFAULT NULL,
  `badge_text` varchar(80) DEFAULT NULL,
  `is_visible` tinyint(1) NOT NULL DEFAULT 1,
  `display_order` int(11) NOT NULL DEFAULT 0,
  `config_json` json DEFAULT NULL,
  `updated_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_homepage_sections_key` (`section_key`),
  KEY `idx_homepage_sections_order` (`is_visible`,`display_order`),
  KEY `fk_homepage_sections_updated_by` (`updated_by`),
  CONSTRAINT `fk_homepage_sections_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=12 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `homepage_sections` (11 records, non-destructive INSERT IGNORE)
--

INSERT IGNORE INTO `homepage_sections` (`id`, `section_key`, `title`, `subtitle`, `badge_text`, `is_visible`, `display_order`, `config_json`, `updated_by`, `created_at`, `updated_at`) VALUES
(1, 'banners', 'Announcements & Cohort Highlights', NULL, 'New Batches', 1, 1, NULL, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(2, 'hero', 'Hero Banner', NULL, NULL, 1, 2, NULL, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(3, 'learning_benefits', 'Everything You Need to Master Modern Skills', 'Structured lessons, live mentorship, downloadable notes, and evaluated assessments in one cohesive platform.', 'Learning Ecosystem', 1, 3, '{"max_items": 6}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(4, 'categories', 'Explore Course Categories', 'Pick a domain aligned with your goals and inspect every structured curriculum track.', 'Focused Tracks', 1, 4, '{"max_items": 8}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(5, 'popular_courses', 'Popular & Featured Courses', 'Real-world, project-driven programs led by experienced engineers and industry practitioners.', 'Top Catalog Picks', 1, 5, '{"max_items": 6, "featured_course_ids": []}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(6, 'why_choose_us', 'A Better Way to Learn Technology', 'Practical engineering methodology built around deep concept clarity, hands-on projects, and transparent guidance.', 'Why Choose Vidyarthiwala', 1, 6, '{"max_items": 6}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(7, 'expert_faculty', 'Learn From Industry Practitioners', 'Dedicated instructors who bring real production engineering experience to every lesson and code review.', 'Expert Faculty', 1, 7, '{"max_items": 6}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(8, 'success_stories', 'Verified Milestones & Learner Outcomes', 'Published platform metrics and real learner milestones achieved through structured project-based cohorts.', 'Verified Outcomes', 1, 8, '{"max_items": 4}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(9, 'testimonials', 'Hear From Our Learners', 'Authentic feedback shared by students enrolled across our technical tracks.', 'Student Reviews', 1, 9, '{"max_items": 8}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(10, 'app_promo', 'Learn Anytime, Anywhere on Mobile & Desktop', 'Take structured lessons, study notes, and live class reminders wherever you go.', 'Mobile Companion', 1, 10, NULL, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(11, 'faq', 'Frequently Asked Questions', 'Clear answers about course prerequisites, schedules, projects, assessments, and certificates.', 'Transparent Answers', 1, 11, '{"max_items": 7}', NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55');

-- --------------------------------------------------------
-- Table structure for missing table `homepage_testimonials`
-- Source row count: 0 | Engine: InnoDB | Collation: utf8mb4_unicode_ci | AUTO_INCREMENT: 1
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS `homepage_testimonials` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `student_name` varchar(120) NOT NULL,
  `student_role` varchar(160) DEFAULT NULL,
  `course_name` varchar(180) NOT NULL,
  `profile_image_url` varchar(500) DEFAULT NULL,
  `rating` tinyint(3) unsigned NOT NULL DEFAULT 5,
  `review_text` text NOT NULL,
  `video_url` varchar(500) DEFAULT NULL,
  `is_published` tinyint(1) NOT NULL DEFAULT 1,
  `display_order` int(11) NOT NULL DEFAULT 0,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_homepage_testimonials_pub_order` (`is_published`,`display_order`,`id`),
  KEY `fk_homepage_testimonials_created_by` (`created_by`),
  CONSTRAINT `fk_homepage_testimonials_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_homepage_testimonials_rating` CHECK (`rating` between 1 and 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- No records in local table `homepage_testimonials` (0 rows exported).

-- --------------------------------------------------------
-- Table structure for missing table `homepage_success_stories`
-- Source row count: 0 | Engine: InnoDB | Collation: utf8mb4_unicode_ci | AUTO_INCREMENT: 1
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS `homepage_success_stories` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `student_name` varchar(120) NOT NULL,
  `achievement_title` varchar(180) NOT NULL,
  `course_name` varchar(180) DEFAULT NULL,
  `score_or_outcome` varchar(120) DEFAULT NULL,
  `story_text` text NOT NULL,
  `avatar_url` varchar(500) DEFAULT NULL,
  `is_published` tinyint(1) NOT NULL DEFAULT 1,
  `display_order` int(11) NOT NULL DEFAULT 0,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_homepage_stories_pub_order` (`is_published`,`display_order`,`id`),
  KEY `fk_homepage_stories_created_by` (`created_by`),
  CONSTRAINT `fk_homepage_stories_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- No records in local table `homepage_success_stories` (0 rows exported).

-- --------------------------------------------------------
-- Table structure for missing table `homepage_faqs`
-- Source row count: 6 | Engine: InnoDB | Collation: utf8mb4_unicode_ci | AUTO_INCREMENT: 8
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS `homepage_faqs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `question` varchar(300) NOT NULL,
  `answer` text NOT NULL,
  `category` varchar(100) DEFAULT 'General',
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `display_order` int(11) NOT NULL DEFAULT 0,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_homepage_faqs_active_order` (`is_active`,`display_order`,`id`),
  KEY `fk_homepage_faqs_created_by` (`created_by`),
  CONSTRAINT `fk_homepage_faqs_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `homepage_faqs` (6 records, non-destructive INSERT IGNORE)
--

INSERT IGNORE INTO `homepage_faqs` (`id`, `question`, `answer`, `category`, `is_active`, `display_order`, `created_by`, `created_at`, `updated_at`) VALUES
(1, 'Do I need programming experience to join?', 'No prior programming experience is required for our beginner-focused programs, such as Python Fundamentals and Web Development Basics. For intermediate or advanced tracks, clear prerequisites are listed on the course page.', 'Getting Started', 1, 1, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(2, 'Which course should I start with?', 'If you are completely new to programming, start with Python & Problem Solving or Web Development Fundamentals. If you already know coding basics and want production skills, our Full Stack Web Development (MERN) or Data Structures & Algorithms programs are ideal.', 'Course Selection', 1, 2, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(3, 'Will I work on real projects?', 'Yes. Practical, project-based learning is the cornerstone of Vidyarthiwala. You will complete hands-on coding exercises, mini-projects, full-stack web applications, API integrations, and capstone projects.', 'Hands-on Learning', 1, 3, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(4, 'Will I get course materials?', 'Yes. Enrolled students receive full access to comprehensive learning resources, including structured module notes, code repositories, cheatsheets, and downloadable references directly within the student portal.', 'Resources', 1, 4, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(5, 'Can I track my learning progress?', 'Yes. Vidyarthiwala features an integrated student dashboard where you can monitor lesson completions, quiz evaluations, assignment submissions, and overall milestones in real time.', 'Progress Tracking', 1, 5, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55'),
(6, 'Are verifiable certificates available?', 'Yes. Upon completing all required modules, assessments, and capstone projects in a program, you receive an official Vidyarthiwala completion certificate with a verifiable credential ID.', 'Certification', 1, 6, NULL, '2026-12-24 16:06:55', '2026-12-24 16:06:55');

