import crypto from 'node:crypto';
import * as repo from './search-telemetry.repository.js';
import { sanitizeQueryForTelemetry, isValidSearchId } from '../../utils/privacySanitizer.js';
import { normalizeSearchQuery } from '../../utils/searchNormalizer.js';

let activeRepo = repo;

export function _setActiveRepo(customRepo) {
  activeRepo = customRepo || repo;
}

/**
 * Generates a cryptographically strong UUID v4 for search tracking.
 * @returns {string}
 */
export function generateSearchId() {
  return crypto.randomUUID();
}

/**
 * Resolves and validates date ranges for analytics queries, applying sensible defaults.
 * Supports options object ({ days, startDate, endDate }) or separate arguments (startDate, endDate).
 * Default: past 30 days.
 */
export function resolveDateRange(arg1, arg2) {
  let startDate = null;
  let endDate = null;
  let days = 30;

  if (arg1 && typeof arg1 === 'object') {
    startDate = arg1.startDate || arg1.start_date || null;
    endDate = arg1.endDate || arg1.end_date || null;
    if (arg1.days) days = Number(arg1.days);
  } else {
    startDate = arg1;
    endDate = arg2;
  }

  const now = new Date();
  const defaultEnd = now.toISOString().split('T')[0];
  const defaultStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const resolvedStart = startDate
    ? (startDate.includes('T') ? startDate.split('T')[0] : startDate)
    : defaultStart;
  const resolvedEnd = endDate
    ? (endDate.includes('T') ? endDate.split('T')[0] : endDate)
    : defaultEnd;

  if (resolvedStart > resolvedEnd) {
    return { startDate: resolvedEnd, endDate: resolvedStart };
  }

  return { startDate: resolvedStart, endDate: resolvedEnd };
}

/**
 * Records a search event asynchronously in a fire-and-forget, non-blocking manner.
 * Search response must NEVER fail or delay if telemetry fails.
 */
export function recordSearchEventAsync({
  searchId,
  userId = null,
  query,
  normalizedQuery = null,
  source = 'global_search',
  resultsCount = 0,
  page = 1,
  filtersApplied = null,
  sortOption = 'relevance',
}) {
  setImmediate(async () => {
    try {
      const sanitizedOrig = sanitizeQueryForTelemetry(query);
      const norm = normalizedQuery || normalizeSearchQuery(query).normalizedQuery || '';

      // Skip telemetry for completely empty queries
      if (!sanitizedOrig && !norm) {
        return;
      }

      await activeRepo.insertSearchEvent({
        search_id: searchId || generateSearchId(),
        user_id: userId || null,
        normalized_query: norm,
        original_query: sanitizedOrig,
        search_source: source,
        results_count: resultsCount,
        page,
        filters_applied: filtersApplied,
        sort_option: sortOption,
      });
    } catch (err) {
      // Safe logging without crashing application or throwing unhandled rejection
      console.error('[SearchTelemetry] Error recording search event:', err.message);
    }
  });
}

/**
 * Records a search result click interaction with server-side validation.
 */
export async function recordSearchClick({
  searchId,
  userId = null,
  courseId,
  resultPosition,
  source = 'global_search',
  query = null,
}) {
  if (!isValidSearchId(searchId)) {
    const error = new Error('Invalid search_id format');
    error.statusCode = 400;
    throw error;
  }

  const sanitizedQuery = query ? sanitizeQueryForTelemetry(query) : null;
  const norm = sanitizedQuery ? normalizeSearchQuery(sanitizedQuery).normalizedQuery : null;

  const insertId = await activeRepo.insertSearchClick({
    search_id: searchId,
    user_id: userId || null,
    course_id: Number(courseId),
    result_position: Number(resultPosition),
    search_source: source,
    normalized_query: norm || sanitizedQuery,
  });

  return { recorded: true, id: insertId };
}

/**
 * Service methods for admin analytics retrieval
 */
export async function getSearchOverview(query = {}) {
  const dates = resolveDateRange(query);
  return await activeRepo.getSearchOverview(dates);
}

export async function getTopSearchQueries(query = {}) {
  const dates = resolveDateRange(query);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  return await activeRepo.getTopSearchQueries({ ...dates, limit });
}

export async function getZeroResultQueries(query = {}) {
  const dates = resolveDateRange(query);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  return await activeRepo.getZeroResultQueries({ ...dates, limit });
}

export async function getMostClickedCourses(query = {}) {
  const dates = resolveDateRange(query);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  return await activeRepo.getMostClickedCourses({ ...dates, limit });
}

export async function getResultPositionAnalysis(query = {}) {
  const dates = resolveDateRange(query);
  return await activeRepo.getResultPositionAnalysis(dates);
}

export async function getSearchTrends(query = {}) {
  const dates = resolveDateRange(query);
  return await activeRepo.getSearchTrends(dates);
}

export async function cleanupTelemetry(days = 90) {
  return await activeRepo.deleteTelemetryOlderThan(days);
}

export default {
  _setActiveRepo,
  generateSearchId,
  resolveDateRange,
  recordSearchEventAsync,
  recordSearchClick,
  getSearchOverview,
  getTopSearchQueries,
  getZeroResultQueries,
  getMostClickedCourses,
  getResultPositionAnalysis,
  getSearchTrends,
  cleanupTelemetry,
};
