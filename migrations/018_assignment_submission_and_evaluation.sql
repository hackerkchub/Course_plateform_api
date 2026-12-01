-- =====================================================================================
-- Migration: 018_assignment_submission_and_evaluation.sql
-- Module: Assignment Submission & Project Evaluation System (Phase 11)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Establishes a complete, multi-deliverable Assignment Management, Project Submission,
-- Rubric Grading, and Revision Tracking system for Guidexa Course Platform.
--
-- Safety Guarantees:
-- 1. Strictly Additive: Uses IF NOT EXISTS for all new tables.
-- 2. Non-blocking & Non-destructive: Existing production tables remain intact.
-- 3. Referential Integrity: Clean foreign keys cascading appropriately.
-- 4. High-Performance Indexing: Indexed on course_id, user_id, assignment_id, and status fields.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

-- 1. Course Assignments Table
CREATE TABLE IF NOT EXISTS course_assignments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NULL,
  lesson_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  instructions LONGTEXT NOT NULL,
  assignment_type ENUM('file_upload', 'text_response', 'github_repository', 'live_url', 'mixed') NOT NULL DEFAULT 'file_upload',
  allowed_submission_types JSON NULL COMMENT 'Array of allowed deliverable types ["file", "text", "github", "live_url"]',
  max_files INT UNSIGNED NOT NULL DEFAULT 1,
  allowed_file_extensions JSON NULL COMMENT 'Array of extensions [".pdf", ".zip", ".docx", ".png", ".jpg"]',
  max_file_size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 10485760 COMMENT 'Default 10 MB per file',
  total_marks DECIMAL(6, 2) NOT NULL DEFAULT 100.00,
  passing_marks DECIMAL(6, 2) NOT NULL DEFAULT 50.00,
  due_date DATETIME NULL,
  allow_late_submissions BOOLEAN NOT NULL DEFAULT FALSE,
  late_penalty_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00 COMMENT 'Percentage deducted from score if submitted late',
  max_attempts INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Maximum submission attempts (1 = single attempt, >1 = resubmissions permitted)',
  allow_resubmissions BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Can student resubmit when revision is requested by instructor',
  status ENUM('draft', 'published', 'closed', 'archived') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  published_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_assignments_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_assignments_module FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE SET NULL,
  CONSTRAINT fk_assignments_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE SET NULL,
  CONSTRAINT fk_assignments_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_assignments_course_status (course_id, status),
  INDEX idx_assignments_due_date (due_date),
  INDEX idx_assignments_creator (created_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Assignment Rubric Criteria Table
CREATE TABLE IF NOT EXISTS assignment_rubrics (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL,
  criterion_name VARCHAR(255) NOT NULL,
  description TEXT NULL,
  max_score DECIMAL(6, 2) NOT NULL DEFAULT 10.00,
  weight_percentage DECIMAL(5, 2) NULL DEFAULT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_rubrics_assignment FOREIGN KEY (assignment_id) REFERENCES course_assignments(id) ON DELETE CASCADE,
  INDEX idx_rubric_assignment (assignment_id, display_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Assignment Submissions Table
CREATE TABLE IF NOT EXISTS assignment_submissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  attempt_number INT UNSIGNED NOT NULL DEFAULT 1,
  text_response LONGTEXT NULL,
  github_repo_url VARCHAR(500) NULL,
  live_project_url VARCHAR(500) NULL,
  submitted_at DATETIME NOT NULL,
  is_late BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('submitted', 'late_submitted', 'under_review', 'revision_requested', 'resubmitted', 'evaluated') NOT NULL DEFAULT 'submitted',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_submissions_assignment FOREIGN KEY (assignment_id) REFERENCES course_assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_submissions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_assignment_user_attempt (assignment_id, user_id, attempt_number),
  INDEX idx_submissions_assignment_user (assignment_id, user_id),
  INDEX idx_submissions_status (status),
  INDEX idx_submissions_submitted_at (submitted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Assignment Submission Files Table (Private Storage Metadata)
CREATE TABLE IF NOT EXISTS assignment_submission_files (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  submission_id BIGINT UNSIGNED NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_path VARCHAR(500) NOT NULL COMMENT 'Private storage path on disk (e.g., private/assignments/)',
  file_size_bytes BIGINT UNSIGNED NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sub_files_submission FOREIGN KEY (submission_id) REFERENCES assignment_submissions(id) ON DELETE CASCADE,
  INDEX idx_sub_files_submission (submission_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Assignment Evaluations Table
CREATE TABLE IF NOT EXISTS assignment_evaluations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  submission_id BIGINT UNSIGNED NOT NULL,
  evaluator_id BIGINT UNSIGNED NOT NULL,
  marks_obtained DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  late_penalty_deducted DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  final_score DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  is_passed BOOLEAN NOT NULL DEFAULT FALSE,
  overall_feedback LONGTEXT NULL,
  revision_requested BOOLEAN NOT NULL DEFAULT FALSE,
  revision_instructions TEXT NULL,
  evaluation_status ENUM('draft', 'published') NOT NULL DEFAULT 'published',
  evaluated_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_evaluations_submission FOREIGN KEY (submission_id) REFERENCES assignment_submissions(id) ON DELETE CASCADE,
  CONSTRAINT fk_evaluations_evaluator FOREIGN KEY (evaluator_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_submission_evaluation (submission_id),
  INDEX idx_evaluations_evaluator (evaluator_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Assignment Evaluation Rubric Scores Table
CREATE TABLE IF NOT EXISTS assignment_evaluation_rubric_scores (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  evaluation_id BIGINT UNSIGNED NOT NULL,
  rubric_id BIGINT UNSIGNED NOT NULL,
  score_awarded DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  feedback TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ers_evaluation FOREIGN KEY (evaluation_id) REFERENCES assignment_evaluations(id) ON DELETE CASCADE,
  CONSTRAINT fk_ers_rubric FOREIGN KEY (rubric_id) REFERENCES assignment_rubrics(id) ON DELETE CASCADE,
  UNIQUE KEY uq_eval_rubric (evaluation_id, rubric_id),
  INDEX idx_ers_evaluation (evaluation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
