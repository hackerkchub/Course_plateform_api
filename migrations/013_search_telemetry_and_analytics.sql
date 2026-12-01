-- =====================================================================================
-- Migration: 013_search_telemetry_and_analytics.sql
-- Module: Search Telemetry & Analytics (Phase 4.3)
-- Database Engine: MariaDB 10.4.32 / MySQL 8.0 Compatible
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =====================================================================================
-- Description:
-- Creates persistent storage for search telemetry events and course click interactions.
-- Supports privacy-safe query recording, zero-result analysis, CTR computation,
-- position analysis, and trend reporting without affecting the live search path.
--
-- Safety Guarantees:
-- 1. Additive Only: Creates new tables search_events and search_clicks with IF NOT EXISTS.
-- 2. Non-blocking & Non-destructive: Existing production tables and schemas are untouched.
-- 3. Referential Integrity: Foreign keys with ON DELETE CASCADE (courses) and ON DELETE SET NULL (users).
-- 4. High-Performance Indexing: Indexed on search_id, created_at, normalized_query, and results_count.
--
-- DO NOT EXECUTE AUTOMATICALLY. Database administrator executes manually when required.
-- =====================================================================================

CREATE TABLE IF NOT EXISTS search_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  search_id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  normalized_query VARCHAR(255) NOT NULL,
  original_query VARCHAR(255) NULL,
  search_source ENUM('global_search', 'course_catalog') NOT NULL DEFAULT 'global_search',
  results_count INT UNSIGNED NOT NULL DEFAULT 0,
  page INT UNSIGNED NOT NULL DEFAULT 1,
  filters_applied JSON NULL,
  sort_option VARCHAR(50) NOT NULL DEFAULT 'relevance',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_search_events_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_search_events_search_id (search_id),
  INDEX idx_search_events_created_at (created_at),
  INDEX idx_search_events_normalized_query (normalized_query),
  INDEX idx_search_events_results_count (results_count),
  INDEX idx_search_events_source_created (search_source, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS search_clicks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  search_id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  result_position INT UNSIGNED NOT NULL,
  search_source ENUM('global_search', 'course_catalog') NOT NULL DEFAULT 'global_search',
  normalized_query VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_search_clicks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_search_clicks_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  INDEX idx_search_clicks_search_id (search_id),
  INDEX idx_search_clicks_course_id (course_id),
  INDEX idx_search_clicks_created_at (created_at),
  INDEX idx_search_clicks_position (result_position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
