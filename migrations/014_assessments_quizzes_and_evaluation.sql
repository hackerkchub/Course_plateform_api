-- =====================================================================================
-- Migration: 014_assessments_quizzes_and_evaluation.sql
-- Module: Assessments, Quizzes, Tests & Learning Evaluation System (Phase 7)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Establishes a complete assessment, question bank, test configuration, attempt lifecycle,
-- student answer tracking, and automated/manual evaluation system for Guidexa Course Platform.
--
-- Safety Guarantees:
-- 1. Additive Only: Creates new tables with IF NOT EXISTS without altering existing structures.
-- 2. Non-blocking & Non-destructive: Existing production tables (courses, enrollments, etc.) remain intact.
-- 3. Referential Integrity: Clean foreign keys cascading appropriately with ON DELETE CASCADE / SET NULL.
-- 4. High-Performance Indexing: Indexed on course_id, user_id, assessment_id, and status fields.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS assessments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NULL,
  lesson_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  assessment_type ENUM('quiz', 'practice_test', 'module_test', 'final_assessment') NOT NULL DEFAULT 'quiz',
  time_limit_minutes INT UNSIGNED NULL DEFAULT NULL COMMENT 'NULL or 0 indicates untimed assessment',
  passing_percentage DECIMAL(5, 2) NOT NULL DEFAULT 50.00,
  max_attempts INT UNSIGNED NULL DEFAULT NULL COMMENT 'NULL indicates unlimited attempts',
  is_randomized BOOLEAN NOT NULL DEFAULT FALSE,
  questions_count INT UNSIGNED NOT NULL DEFAULT 0,
  total_marks DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  show_results_immediately BOOLEAN NOT NULL DEFAULT TRUE,
  show_correct_answers BOOLEAN NOT NULL DEFAULT TRUE,
  show_explanations BOOLEAN NOT NULL DEFAULT TRUE,
  status ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_assessments_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_assessments_module FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE SET NULL,
  CONSTRAINT fk_assessments_lesson FOREIGN KEY (lesson_id) REFERENCES course_lessons(id) ON DELETE SET NULL,
  CONSTRAINT fk_assessments_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_assessments_course (course_id),
  INDEX idx_assessments_module (module_id),
  INDEX idx_assessments_lesson (lesson_id),
  INDEX idx_assessments_status (status),
  INDEX idx_assessments_type (assessment_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NULL COMMENT 'NULL indicates a global reusable question',
  module_id BIGINT UNSIGNED NULL,
  question_text TEXT NOT NULL,
  question_type ENUM('single_choice', 'multiple_select', 'true_false', 'short_answer') NOT NULL,
  options JSON NULL COMMENT 'Array of option objects [{ id: "opt_1", text: "..." }]',
  correct_answer JSON NOT NULL COMMENT 'Option ID, boolean, array of IDs, or expected text',
  marks DECIMAL(5, 2) NOT NULL DEFAULT 1.00,
  explanation TEXT NULL COMMENT 'Educational rationale displayed in review mode',
  difficulty ENUM('easy', 'medium', 'hard') NOT NULL DEFAULT 'medium',
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_questions_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  CONSTRAINT fk_questions_module FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE SET NULL,
  CONSTRAINT fk_questions_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_questions_course (course_id),
  INDEX idx_questions_module (module_id),
  INDEX idx_questions_type (question_type),
  INDEX idx_questions_difficulty (difficulty),
  INDEX idx_questions_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessment_questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assessment_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 1,
  marks DECIMAL(5, 2) NULL DEFAULT NULL COMMENT 'Override default question marks if provided',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_aq_assessment FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  CONSTRAINT fk_aq_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  UNIQUE KEY uq_assessment_question (assessment_id, question_id),
  INDEX idx_aq_assessment (assessment_id),
  INDEX idx_aq_question (question_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessment_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assessment_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  attempt_number INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('in_progress', 'submitted', 'evaluated', 'expired', 'abandoned') NOT NULL DEFAULT 'in_progress',
  started_at DATETIME NOT NULL,
  expires_at DATETIME NULL,
  submitted_at DATETIME NULL,
  total_marks DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  passing_marks DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  score_obtained DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  is_passed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_attempts_assessment FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  CONSTRAINT fk_attempts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_attempts_user_assessment (user_id, assessment_id),
  INDEX idx_attempts_assessment (assessment_id),
  INDEX idx_attempts_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_answers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  attempt_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  student_answer JSON NULL COMMENT 'Option ID, boolean, array of IDs, or submitted text',
  is_evaluated BOOLEAN NOT NULL DEFAULT FALSE,
  is_correct BOOLEAN NULL DEFAULT NULL COMMENT 'NULL indicates pending evaluation or unattempted',
  marks_awarded DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  instructor_feedback TEXT NULL,
  evaluated_by BIGINT UNSIGNED NULL,
  evaluated_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_answers_attempt FOREIGN KEY (attempt_id) REFERENCES assessment_attempts(id) ON DELETE CASCADE,
  CONSTRAINT fk_student_answers_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  CONSTRAINT fk_student_answers_evaluator FOREIGN KEY (evaluated_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uq_attempt_question_answer (attempt_id, question_id),
  INDEX idx_student_answers_attempt (attempt_id),
  INDEX idx_student_answers_question (question_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
