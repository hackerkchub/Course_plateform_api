-- =====================================================================================
-- Migration: 025_homepage_cms_management.sql
-- Module: Dynamic Homepage CMS (Settings, Section Ordering/Visibility, Testimonials,
--         Success Stories & FAQs)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Safety Guarantees:
--   1. Additive only; creates new homepage_* tables without altering existing catalog,
--      enrollment, payment, or authentication tables.
--   2. Safe neutral defaults; zero fabricated student statistics or fake reviews.
--   3. Compatible with MariaDB 10.4+ and MySQL 8.0+.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS homepage_settings (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  hero_json JSON NULL,
  banners_json JSON NULL,
  benefits_json JSON NULL,
  why_choose_json JSON NULL,
  app_promo_json JSON NULL,
  footer_json JSON NULL,
  seo_json JSON NULL,
  updated_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_homepage_settings_singleton CHECK (id = 1),
  CONSTRAINT fk_homepage_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homepage_sections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  section_key VARCHAR(64) NOT NULL,
  title VARCHAR(180) NOT NULL,
  subtitle VARCHAR(400) NULL DEFAULT NULL,
  badge_text VARCHAR(80) NULL DEFAULT NULL,
  is_visible TINYINT(1) NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  config_json JSON NULL,
  updated_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_homepage_sections_key (section_key),
  INDEX idx_homepage_sections_order (is_visible, display_order),
  CONSTRAINT fk_homepage_sections_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homepage_testimonials (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_name VARCHAR(120) NOT NULL,
  student_role VARCHAR(160) NULL DEFAULT NULL,
  course_name VARCHAR(180) NOT NULL,
  profile_image_url VARCHAR(500) NULL DEFAULT NULL,
  rating TINYINT UNSIGNED NOT NULL DEFAULT 5,
  review_text TEXT NOT NULL,
  video_url VARCHAR(500) NULL DEFAULT NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_homepage_testimonials_pub_order (is_published, display_order, id),
  CONSTRAINT chk_homepage_testimonials_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT fk_homepage_testimonials_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homepage_success_stories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_name VARCHAR(120) NOT NULL,
  achievement_title VARCHAR(180) NOT NULL,
  course_name VARCHAR(180) NULL DEFAULT NULL,
  score_or_outcome VARCHAR(120) NULL DEFAULT NULL,
  story_text TEXT NOT NULL,
  avatar_url VARCHAR(500) NULL DEFAULT NULL,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_homepage_stories_pub_order (is_published, display_order, id),
  CONSTRAINT fk_homepage_stories_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homepage_faqs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question VARCHAR(300) NOT NULL,
  answer TEXT NOT NULL,
  category VARCHAR(100) NULL DEFAULT 'General',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_homepage_faqs_active_order (is_active, display_order, id),
  CONSTRAINT fk_homepage_faqs_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed default ordered homepage sections (idempotent)
INSERT IGNORE INTO homepage_sections (section_key, title, subtitle, badge_text, is_visible, display_order, config_json) VALUES
  ('banners', 'Announcements & Cohort Highlights', NULL, 'New Batches', 1, 1, NULL),
  ('hero', 'Hero Banner', NULL, NULL, 1, 2, NULL),
  ('learning_benefits', 'Everything You Need to Master Modern Skills', 'Structured lessons, live mentorship, downloadable notes, and evaluated assessments in one cohesive platform.', 'Learning Ecosystem', 1, 3, '{"max_items": 6}'),
  ('categories', 'Explore Course Categories', 'Pick a domain aligned with your goals and inspect every structured curriculum track.', 'Focused Tracks', 1, 4, '{"max_items": 8}'),
  ('popular_courses', 'Popular & Featured Courses', 'Real-world, project-driven programs led by experienced engineers and industry practitioners.', 'Top Catalog Picks', 1, 5, '{"max_items": 6, "featured_course_ids": []}'),
  ('why_choose_us', 'A Better Way to Learn Technology', 'Practical engineering methodology built around deep concept clarity, hands-on projects, and transparent guidance.', 'Why Choose Vidyarthiwala', 1, 6, '{"max_items": 6}'),
  ('expert_faculty', 'Learn From Industry Practitioners', 'Dedicated instructors who bring real production engineering experience to every lesson and code review.', 'Expert Faculty', 1, 7, '{"max_items": 6}'),
  ('success_stories', 'Verified Milestones & Learner Outcomes', 'Published platform metrics and real learner milestones achieved through structured project-based cohorts.', 'Verified Outcomes', 1, 8, '{"max_items": 4}'),
  ('testimonials', 'Hear From Our Learners', 'Authentic feedback shared by students enrolled across our technical tracks.', 'Student Reviews', 1, 9, '{"max_items": 8}'),
  ('app_promo', 'Learn Anytime, Anywhere on Mobile & Desktop', 'Take structured lessons, study notes, and live class reminders wherever you go.', 'Mobile Companion', 1, 10, NULL),
  ('faq', 'Frequently Asked Questions', 'Clear answers about course prerequisites, schedules, projects, assessments, and certificates.', 'Transparent Answers', 1, 11, '{"max_items": 7}');

-- Seed honest default FAQs (idempotent only when empty table is first seeded)
INSERT INTO homepage_faqs (question, answer, category, is_active, display_order)
SELECT * FROM (
  SELECT 'Do I need programming experience to join?' AS question,
         'No prior programming experience is required for our beginner-focused programs, such as Python Fundamentals and Web Development Basics. For intermediate or advanced tracks, clear prerequisites are listed on the course page.' AS answer,
         'Getting Started' AS category, 1 AS is_active, 1 AS display_order
  UNION ALL
  SELECT 'Which course should I start with?',
         'If you are completely new to programming, start with Python & Problem Solving or Web Development Fundamentals. If you already know coding basics and want production skills, our Full Stack Web Development (MERN) or Data Structures & Algorithms programs are ideal.',
         'Course Selection', 1, 2
  UNION ALL
  SELECT 'Will I work on real projects?',
         'Yes. Practical, project-based learning is the cornerstone of Vidyarthiwala. You will complete hands-on coding exercises, mini-projects, full-stack web applications, API integrations, and capstone projects.',
         'Hands-on Learning', 1, 3
  UNION ALL
  SELECT 'Will I get course materials?',
         'Yes. Enrolled students receive full access to comprehensive learning resources, including structured module notes, code repositories, cheatsheets, and downloadable references directly within the student portal.',
         'Resources', 1, 4
  UNION ALL
  SELECT 'Can I track my learning progress?',
         'Yes. Vidyarthiwala features an integrated student dashboard where you can monitor lesson completions, quiz evaluations, assignment submissions, and overall milestones in real time.',
         'Progress Tracking', 1, 5
  UNION ALL
  SELECT 'Are verifiable certificates available?',
         'Yes. Upon completing all required modules, assessments, and capstone projects in a program, you receive an official Vidyarthiwala completion certificate with a verifiable credential ID.',
         'Certification', 1, 6
) AS seed_rows
WHERE NOT EXISTS (SELECT 1 FROM homepage_faqs LIMIT 1);
