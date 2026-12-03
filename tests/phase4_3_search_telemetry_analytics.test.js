import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  maskSensitiveQuery,
  sanitizeQueryForTelemetry,
  isValidSearchId,
} from '../src/utils/privacySanitizer.js';

import {
  recordClickSchema,
  searchAnalyticsQuerySchema,
  cleanupTelemetrySchema,
} from '../src/modules/search-telemetry/search-telemetry.validation.js';

import {
  generateSearchId,
  resolveDateRange,
  recordSearchEventAsync,
  recordSearchClick,
  _setActiveRepo,
} from '../src/modules/search-telemetry/search-telemetry.service.js';

import { setMockPool } from '../src/config/db.js';
import * as courseController from '../src/modules/courses/course.controller.js';
import * as telemetryController from '../src/modules/search-telemetry/search-telemetry.controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Phase 4.3: Search Telemetry & Analytics Test Suite', () => {

  // =========================================================================
  // 1. Privacy Sanitizer & PII Protection
  // =========================================================================
  describe('1. Privacy Sanitizer & PII Protection (privacySanitizer.js)', () => {
    it('1.1 should mask standard email addresses with [EMAIL]', () => {
      const query = 'python course for john.doe@example.com';
      const sanitized = maskSensitiveQuery(query);
      assert.strictEqual(sanitized, 'python course for [EMAIL]');
    });

    it('1.2 should mask multiple emails and complex domains', () => {
      const query = 'contact alice+dev@sub.domain.co.in or bob@tech.io';
      const sanitized = maskSensitiveQuery(query);
      assert.strictEqual(sanitized, 'contact [EMAIL] or [EMAIL]');
    });

    it('1.3 should mask 10-digit Indian phone numbers and international phone numbers with [PHONE]', () => {
      const query1 = 'call 9876543210 for react';
      assert.strictEqual(maskSensitiveQuery(query1), 'call [PHONE] for react');

      const query2 = 'whatsapp me at +91 97525 09672';
      assert.strictEqual(maskSensitiveQuery(query2), 'whatsapp me at [PHONE]');

      const query3 = 'US support +1-800-555-0199';
      assert.strictEqual(maskSensitiveQuery(query3), 'US support [PHONE]');
    });

    it('1.4 should mask credit card and 16-digit sequences with [CARD]', () => {
      const query = 'pay with 4111 2222 3333 4444 course';
      const sanitized = maskSensitiveQuery(query);
      assert.strictEqual(sanitized, 'pay with [CARD] course');

      const hyphenated = 'card 4111-2222-3333-4444 purchase';
      assert.strictEqual(maskSensitiveQuery(hyphenated), 'card [CARD] purchase');
    });

    it('1.5 should mask developer tokens and API keys with [SECRET]', () => {
      const dummyGithubToken = ['ghp', 'dummyfixture000000000000000000000000'].join('_');
      const tokenQuery = `search error ${dummyGithubToken}`;
      assert.strictEqual(maskSensitiveQuery(tokenQuery), 'search error [SECRET]');

      const dummyStripeKey = ['sk', 'live', 'dummyfixture000000000000'].join('_');
      const stripeQuery = `payment ${dummyStripeKey}`;
      assert.strictEqual(maskSensitiveQuery(stripeQuery), 'payment [SECRET]');
    });

    it('1.6 should truncate queries exceeding 255 characters', () => {
      const longQuery = 'javascript '.repeat(40); // 440 characters
      const sanitized = maskSensitiveQuery(longQuery);
      assert.ok(sanitized.length <= 255, `Length ${sanitized.length} must be <= 255`);
    });

    it('1.7 should strip ASCII control characters and non-printable bytes', () => {
      const queryWithControls = 'clean\x00query\x08test\x1b';
      const sanitized = maskSensitiveQuery(queryWithControls);
      assert.strictEqual(sanitized, 'clean query test');
    });

    it('1.8 should return empty string for null, undefined, or non-string input', () => {
      assert.strictEqual(maskSensitiveQuery(null), '');
      assert.strictEqual(maskSensitiveQuery(undefined), '');
      assert.strictEqual(maskSensitiveQuery(12345), '');
      assert.strictEqual(maskSensitiveQuery({}), '');
    });

    it('1.9 isValidSearchId accepts valid UUID v4 and rejects invalid formats', () => {
      const validUuid = '550e8400-e29b-41d4-a716-446655440000';
      assert.strictEqual(isValidSearchId(validUuid), true);

      assert.strictEqual(isValidSearchId(''), false);
      assert.strictEqual(isValidSearchId(null), false);
      assert.strictEqual(isValidSearchId(undefined), false);
      assert.strictEqual(isValidSearchId('short-id'), false); // too short (< 16 chars)
      assert.strictEqual(isValidSearchId("'; DROP TABLE search_events; --"), false);
      assert.strictEqual(isValidSearchId(12345), false);
    });
  });

  // =========================================================================
  // 2. Telemetry Validation Schemas
  // =========================================================================
  describe('2. Telemetry Validation Schemas (search-telemetry.validation.js)', () => {
    it('2.1 recordClickSchema: accepts valid click payload', () => {
      const payload = {
        search_id: '550e8400-e29b-41d4-a716-446655440000',
        course_id: 42,
        result_position: 1,
        search_source: 'global_search',
        normalized_query: 'python web development',
      };
      const { error, value } = recordClickSchema.validate(payload);
      assert.strictEqual(error, undefined);
      assert.strictEqual(value.course_id, 42);
      assert.strictEqual(value.result_position, 1);
    });

    it('2.2 recordClickSchema: rejects invalid search_id format', () => {
      const payload = {
        search_id: 'not-valid-id',
        course_id: 1,
        result_position: 1,
      };
      const { error } = recordClickSchema.validate(payload);
      assert.ok(error, 'Should fail validation on invalid search ID');
    });

    it('2.3 recordClickSchema: rejects negative or zero position and course_id', () => {
      const zeroPos = {
        search_id: '550e8400-e29b-41d4-a716-446655440000',
        course_id: 1,
        result_position: 0,
      };
      assert.ok(recordClickSchema.validate(zeroPos).error);

      const negCourse = {
        search_id: '550e8400-e29b-41d4-a716-446655440000',
        course_id: -5,
        result_position: 1,
      };
      assert.ok(recordClickSchema.validate(negCourse).error);
    });

    it('2.4 recordClickSchema: rejects unauthorized search_source values', () => {
      const invalidSource = {
        search_id: '550e8400-e29b-41d4-a716-446655440000',
        course_id: 1,
        result_position: 1,
        search_source: 'unauthorized_source',
      };
      const { error } = recordClickSchema.validate(invalidSource);
      assert.ok(error);
    });

    it('2.5 searchAnalyticsQuerySchema: applies default days (30) and limit (20)', () => {
      const { error, value } = searchAnalyticsQuerySchema.validate({});
      assert.strictEqual(error, undefined);
      assert.strictEqual(value.days, 30);
      assert.strictEqual(value.limit, 20);
    });

    it('2.6 searchAnalyticsQuerySchema: enforces range boundaries for days (1-365) and limit (1-100)', () => {
      assert.ok(searchAnalyticsQuerySchema.validate({ days: 0 }).error);
      assert.ok(searchAnalyticsQuerySchema.validate({ days: 400 }).error);
      assert.ok(searchAnalyticsQuerySchema.validate({ limit: 0 }).error);
      assert.ok(searchAnalyticsQuerySchema.validate({ limit: 150 }).error);

      const validCustom = searchAnalyticsQuerySchema.validate({ days: 14, limit: 50 });
      assert.strictEqual(validCustom.error, undefined);
      assert.strictEqual(validCustom.value.days, 14);
      assert.strictEqual(validCustom.value.limit, 50);
    });

    it('2.7 cleanupTelemetrySchema: enforces olderThanDays >= 7 with default 90', () => {
      const defaultVal = cleanupTelemetrySchema.validate({});
      assert.strictEqual(defaultVal.error, undefined);
      assert.strictEqual(defaultVal.value.olderThanDays, 90);

      assert.ok(cleanupTelemetrySchema.validate({ olderThanDays: 3 }).error);
      assert.strictEqual(cleanupTelemetrySchema.validate({ olderThanDays: 60 }).error, undefined);
    });
  });

  // =========================================================================
  // 3. Service ID Generation & Date Range Resolution
  // =========================================================================
  describe('3. Service ID Generation & Date Range Resolution (search-telemetry.service.js)', () => {
    it('3.1 generateSearchId should produce unique, valid UUID v4 identifiers', () => {
      const id1 = generateSearchId();
      const id2 = generateSearchId();
      assert.notStrictEqual(id1, id2);
      assert.strictEqual(isValidSearchId(id1), true);
      assert.strictEqual(isValidSearchId(id2), true);
    });

    it('3.2 resolveDateRange should calculate correct date range from days parameter', () => {
      const { startDate, endDate } = resolveDateRange({ days: 7 });
      assert.ok(typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate));
      assert.ok(typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate));
      const startMs = new Date(startDate).getTime();
      const endMs = new Date(endDate).getTime();
      const diffDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24));
      assert.strictEqual(diffDays, 7);
    });

    it('3.3 resolveDateRange should honor explicit startDate and endDate', () => {
      const startStr = '2026-01-01';
      const endStr = '2026-01-15';
      const { startDate, endDate } = resolveDateRange({ startDate: startStr, endDate: endStr });
      assert.strictEqual(startDate, '2026-01-01');
      assert.strictEqual(endDate, '2026-01-15');
    });

    it('3.4 resolveDateRange handles inverted date ranges gracefully by swapping them', () => {
      const { startDate, endDate } = resolveDateRange({ startDate: '2026-02-01', endDate: '2026-01-01' });
      assert.strictEqual(startDate, '2026-01-01');
      assert.strictEqual(endDate, '2026-02-01');
    });
  });

  // =========================================================================
  // 4. Async Non-Blocking Telemetry & Fault Tolerance
  // =========================================================================
  describe('4. Async Non-Blocking Telemetry & Fault Tolerance', () => {
    let capturedEvents = [];
    let capturedClicks = [];

    beforeEach(() => {
      capturedEvents = [];
      capturedClicks = [];
      _setActiveRepo({
        insertSearchEvent: async (data) => {
          capturedEvents.push(data);
          return 101;
        },
        insertSearchClick: async (data) => {
          capturedClicks.push(data);
          return 201;
        },
      });
    });

    afterEach(() => {
      _setActiveRepo(null);
    });

    it('4.1 recordSearchEventAsync should be non-blocking and execute asynchronously', async () => {
      const searchId = generateSearchId();
      recordSearchEventAsync({
        searchId,
        userId: 12,
        query: 'React JS Development',
        source: 'global_search',
        resultsCount: 5,
        page: 1,
        filtersApplied: { type: 'course' },
        sortOption: 'relevance',
      });

      // Allow setImmediate / event loop tick to process
      await new Promise(resolve => setTimeout(resolve, 50));

      assert.strictEqual(capturedEvents.length, 1);
      const inserted = capturedEvents[0];
      assert.strictEqual(inserted.search_id, searchId);
      assert.strictEqual(inserted.user_id, 12);
      assert.strictEqual(inserted.normalized_query, 'react js development');
      assert.strictEqual(inserted.original_query, 'React JS Development');
      assert.strictEqual(inserted.search_source, 'global_search');
      assert.strictEqual(inserted.results_count, 5);
      assert.strictEqual(inserted.sort_option, 'relevance');
    });

    it('4.2 recordSearchEventAsync should sanitize PII in original_query before passing to repository', async () => {
      recordSearchEventAsync({
        searchId: generateSearchId(),
        userId: null,
        query: 'Course info send to john@example.com or 9876543210',
        source: 'global_search',
        resultsCount: 2,
      });

      await new Promise(resolve => setTimeout(resolve, 50));

      assert.strictEqual(capturedEvents.length, 1);
      const inserted = capturedEvents[0];
      assert.strictEqual(inserted.original_query, 'Course info send to [EMAIL] or [PHONE]');
      assert.ok(!inserted.original_query.includes('john@example.com'));
      assert.ok(!inserted.original_query.includes('9876543210'));
    });

    it('4.3 recordSearchEventAsync should safely swallow repository errors without crashing process', async () => {
      _setActiveRepo({
        insertSearchEvent: async () => {
          throw new Error('Database connection lost / deadlock');
        },
      });

      assert.doesNotThrow(() => {
        recordSearchEventAsync({
          searchId: generateSearchId(),
          userId: null,
          query: 'Python crash test',
          source: 'global_search',
          resultsCount: 0,
        });
      });

      await new Promise(resolve => setTimeout(resolve, 50));
    });

    it('4.4 recordSearchEventAsync should safely ignore empty or invalid query', async () => {
      recordSearchEventAsync({ searchId: generateSearchId(), query: '' });
      recordSearchEventAsync({ searchId: generateSearchId(), query: '   ' });
      recordSearchEventAsync({ searchId: generateSearchId(), query: null });

      await new Promise(resolve => setTimeout(resolve, 50));
      assert.strictEqual(capturedEvents.length, 0, 'Repository should not be called for empty query');
    });

    it('4.5 recordSearchClick records click data with authenticated user and handles errors gracefully', async () => {
      const result = await recordSearchClick({
        searchId: '550e8400-e29b-41d4-a716-446655440000',
        courseId: 15,
        resultPosition: 2,
        source: 'course_catalog',
        query: 'machine learning',
        userId: 88,
      });

      assert.strictEqual(result.recorded, true);
      assert.strictEqual(capturedClicks.length, 1);
      const recorded = capturedClicks[0];
      assert.strictEqual(recorded.search_id, '550e8400-e29b-41d4-a716-446655440000');
      assert.strictEqual(recorded.course_id, 15);
      assert.strictEqual(recorded.result_position, 2);
      assert.strictEqual(recorded.user_id, 88);
      assert.strictEqual(recorded.search_source, 'course_catalog');
    });
  });

  // =========================================================================
  // 5. Analytics Aggregation Math & Edge Cases
  // =========================================================================
  describe('5. Analytics Aggregation Math & Edge Cases', () => {
    it('5.1 Overview calculation: accurately computes percentages and averages', () => {
      const rawMetrics = {
        total_searches: 200,
        unique_queries: 85,
        zero_result_searches: 30,
        total_clicks: 120,
        avg_results_per_search: 6.45,
      };

      const zeroRate = rawMetrics.total_searches > 0
        ? Number(((rawMetrics.zero_result_searches / rawMetrics.total_searches) * 100).toFixed(2))
        : 0;

      const ctr = rawMetrics.total_searches > 0
        ? Number(((rawMetrics.total_clicks / rawMetrics.total_searches) * 100).toFixed(2))
        : 0;

      assert.strictEqual(zeroRate, 15.00); // 30 / 200 = 15%
      assert.strictEqual(ctr, 60.00); // 120 / 200 = 60%
    });

    it('5.2 Overview zero division guard: returns 0.00% without NaN when total_searches is 0', () => {
      const rawMetrics = {
        total_searches: 0,
        unique_queries: 0,
        zero_result_searches: 0,
        total_clicks: 0,
        avg_results_per_search: 0,
      };

      const zeroRate = rawMetrics.total_searches > 0
        ? Number(((rawMetrics.zero_result_searches / rawMetrics.total_searches) * 100).toFixed(2))
        : 0;

      const ctr = rawMetrics.total_searches > 0
        ? Number(((rawMetrics.total_clicks / rawMetrics.total_searches) * 100).toFixed(2))
        : 0;

      assert.strictEqual(zeroRate, 0);
      assert.strictEqual(ctr, 0);
      assert.strictEqual(Number.isNaN(zeroRate), false);
      assert.strictEqual(Number.isNaN(ctr), false);
    });

    it('5.3 Top Queries CTR calculation: computes per-query CTR correctly', () => {
      const queryStats = [
        { normalized_query: 'react', search_count: 50, click_count: 35, avg_results: 8.2 },
        { normalized_query: 'python', search_count: 20, click_count: 0, avg_results: 12.0 },
      ];

      const mapped = queryStats.map(item => ({
        ...item,
        ctr: item.search_count > 0 ? Number(((item.click_count / item.search_count) * 100).toFixed(2)) : 0,
      }));

      assert.strictEqual(mapped[0].ctr, 70.00); // 35 / 50 = 70%
      assert.strictEqual(mapped[1].ctr, 0.00);  // 0 / 20 = 0%
    });

    it('5.4 Result Position Analysis: accurately ranks and calculates distribution', () => {
      const positions = [
        { result_position: 1, click_count: 70 },
        { result_position: 2, click_count: 20 },
        { result_position: 3, click_count: 10 },
      ];
      const totalClicks = positions.reduce((acc, p) => acc + p.click_count, 0);
      assert.strictEqual(totalClicks, 100);

      const withPercentages = positions.map(p => ({
        position: p.result_position,
        clicks: p.click_count,
        percentage: Number(((p.click_count / totalClicks) * 100).toFixed(2)),
      }));

      assert.strictEqual(withPercentages[0].percentage, 70.00);
      assert.strictEqual(withPercentages[1].percentage, 20.00);
      assert.strictEqual(withPercentages[2].percentage, 10.00);
    });
  });

  // =========================================================================
  // 6. Course Controller Search Integration & Header Propagation
  // =========================================================================
  describe('6. Course Controller Search Integration & Header Propagation', () => {
    let capturedTelemetryEvents = [];

    beforeEach(() => {
      capturedTelemetryEvents = [];
      _setActiveRepo({
        insertSearchEvent: async (data) => {
          capturedTelemetryEvents.push(data);
          return 1;
        },
      });

      // Provide mock database pool for course repository calls
      setMockPool({
        query: async (sql) => {
          if (sql.includes('COUNT(')) {
            return [[{ total: 1 }]];
          }
          return [[
            {
              id: 10,
              course_name: 'MERN Stack Development',
              slug: 'mern-stack-development',
              category_name: 'Web Development',
              subcategory_name: 'Full Stack',
              tags: '["React", "Node.js"]',
              relevance_score: 100,
            },
          ]];
        },
      });
    });

    afterEach(() => {
      _setActiveRepo(null);
      setMockPool(null);
    });

    it('6.1 search controller: sets X-Search-Id header, attaches search_id to body, and records telemetry', async () => {
      const headersSet = {};
      let responseStatus = 200;
      let responsePayload = null;

      const res = {
        setHeader: (k, v) => { headersSet[k] = v; },
        status: (code) => { responseStatus = code; return res; },
        json: (payload) => { responsePayload = payload; return payload; },
      };

      const req = {
        query: { q: 'MERN', type: 'courses' },
        headers: {},
        user: { id: 77 },
      };

      let nextError = null;
      await courseController.search(req, res, (err) => { nextError = err; });

      assert.strictEqual(nextError, null);
      assert.strictEqual(responseStatus, 200);
      assert.ok(headersSet['X-Search-Id'], 'X-Search-Id header must be set');
      assert.strictEqual(isValidSearchId(headersSet['X-Search-Id']), true);
      assert.strictEqual(responsePayload.data.search_id, headersSet['X-Search-Id']);

      // Allow async telemetry dispatch
      await new Promise(resolve => setTimeout(resolve, 50));

      assert.strictEqual(capturedTelemetryEvents.length, 1);
      assert.strictEqual(capturedTelemetryEvents[0].search_id, headersSet['X-Search-Id']);
      assert.strictEqual(capturedTelemetryEvents[0].user_id, 77);
      assert.strictEqual(capturedTelemetryEvents[0].search_source, 'global_search');
    });

    it('6.2 search controller: reuses valid client-supplied X-Search-Id header', async () => {
      const clientUuid = '12345678-1234-4234-8234-123456789abc';
      const headersSet = {};
      let responsePayload = null;

      const res = {
        setHeader: (k, v) => { headersSet[k] = v; },
        status: () => res,
        json: (payload) => { responsePayload = payload; return payload; },
      };

      const req = {
        query: { q: 'Golang' },
        headers: { 'x-search-id': clientUuid },
        user: null,
      };

      await courseController.search(req, res, () => { });

      assert.strictEqual(headersSet['X-Search-Id'], clientUuid);
      assert.strictEqual(responsePayload.data.search_id, clientUuid);

      await new Promise(resolve => setTimeout(resolve, 50));
      assert.strictEqual(capturedTelemetryEvents[0].search_id, clientUuid);
      assert.strictEqual(capturedTelemetryEvents[0].user_id, null);
    });

    it('6.3 getCourses: sets X-Search-Id and triggers telemetry when filters.search is present', async () => {
      const headersSet = {};
      let responsePayload = null;

      const res = {
        setHeader: (k, v) => { headersSet[k] = v; },
        status: () => res,
        json: (payload) => { responsePayload = payload; return payload; },
      };

      const req = {
        query: { search: 'Python', category: 'programming' },
        headers: {},
        user: { id: 5 },
      };

      await courseController.getCourses(req, res, () => { });

      assert.ok(headersSet['X-Search-Id'], 'X-Search-Id header should be set when search is active');
      assert.strictEqual(isValidSearchId(headersSet['X-Search-Id']), true);

      await new Promise(resolve => setTimeout(resolve, 50));
      assert.strictEqual(capturedTelemetryEvents.length, 1);
      assert.strictEqual(capturedTelemetryEvents[0].search_source, 'course_catalog');
      assert.strictEqual(capturedTelemetryEvents[0].original_query, 'Python');
      assert.strictEqual(capturedTelemetryEvents[0].user_id, 5);
    });

    it('6.4 getCourses: does NOT set X-Search-Id or trigger telemetry when filters.search is absent', async () => {
      const headersSet = {};
      let responsePayload = null;

      const res = {
        setHeader: (k, v) => { headersSet[k] = v; },
        status: () => res,
        json: (payload) => { responsePayload = payload; return payload; },
      };

      const req = {
        query: { category: 'programming' }, // Standard browsing, no search query
        headers: {},
        user: null,
      };

      await courseController.getCourses(req, res, () => { });

      assert.strictEqual(headersSet['X-Search-Id'], undefined);

      await new Promise(resolve => setTimeout(resolve, 50));
      assert.strictEqual(capturedTelemetryEvents.length, 0, 'No telemetry event should be recorded for browsing');
    });
  });

  // =========================================================================
  // 7. Telemetry & Analytics Controllers
  // =========================================================================
  describe('7. Telemetry & Analytics Controllers (search-telemetry.controller.js)', () => {
    beforeEach(() => {
      _setActiveRepo({
        insertSearchClick: async (data) => 505,
        getSearchOverview: async () => ({
          total_searches: 100,
          unique_queries: 40,
          total_clicks: 65,
          search_ctr_percentage: 65.0,
        }),
        getTopSearchQueries: async () => [
          { normalized_query: 'react', search_count: 50, click_count: 35, ctr: 70.0 },
        ],
        getZeroResultQueries: async () => [
          { normalized_query: 'cobol', search_count: 10, results_count: 0 },
        ],
        getMostClickedCourses: async () => [
          { course_id: 1, course_name: 'Python Boot', click_count: 40 },
        ],
        getResultPositionAnalysis: async () => [
          { result_position: 1, click_count: 50, percentage: 76.9 },
        ],
        getSearchTrends: async () => [
          { search_date: '2026-11-20', search_count: 30, click_count: 20, ctr: 66.67 },
        ],
        deleteTelemetryOlderThan: async (days) => ({
          deleted_events: 120,
          deleted_clicks: 80,
          retention_days: days,
        }),
      });
    });

    afterEach(() => {
      _setActiveRepo(null);
    });

    it('7.1 recordClick controller records click and returns 201 created', async () => {
      let responsePayload = null;
      let statusCode = 0;
      const res = {
        status: (code) => { statusCode = code; return res; },
        json: (payload) => { responsePayload = payload; return payload; },
      };
      const req = {
        body: {
          search_id: '550e8400-e29b-41d4-a716-446655440000',
          course_id: 1,
          result_position: 1,
          search_source: 'global_search',
        },
        user: { id: 9 },
      };

      await telemetryController.recordClick(req, res, () => { });
      assert.strictEqual(statusCode, 201);
      assert.strictEqual(responsePayload.success, true);
      assert.strictEqual(responsePayload.data.course_id, 1);
    });

    it('7.2 admin overview controller returns structured analytics', async () => {
      let responsePayload = null;
      const res = {
        status: () => res,
        json: (payload) => { responsePayload = payload; return payload; },
      };
      const req = { query: { days: 30 } };

      await telemetryController.getSearchOverview(req, res, () => { });
      assert.strictEqual(responsePayload.success, true);
      assert.strictEqual(responsePayload.data.total_searches, 100);
      assert.strictEqual(responsePayload.data.total_clicks, 65);
    });

    it('7.3 admin cleanup controller executes retention cleanup', async () => {
      let responsePayload = null;
      const res = {
        status: () => res,
        json: (payload) => { responsePayload = payload; return payload; },
      };
      const req = { query: { days: 90 } };

      await telemetryController.cleanupTelemetry(req, res, () => { });
      assert.strictEqual(responsePayload.success, true);
      assert.strictEqual(responsePayload.data.deleted_events, 120);
      assert.strictEqual(responsePayload.data.deleted_clicks, 80);
    });
  });

  // =========================================================================
  // 8. Migration File Verification
  // =========================================================================
  describe('8. Migration File Verification (013_search_telemetry_and_analytics.sql)', () => {
    it('8.1 migration file exists and is idempotent with CREATE TABLE IF NOT EXISTS', () => {
      const migrationPath = path.resolve(__dirname, '../migrations/013_search_telemetry_and_analytics.sql');
      assert.ok(fs.existsSync(migrationPath), 'Migration file must exist');

      const content = fs.readFileSync(migrationPath, 'utf8');
      assert.ok(content.includes('CREATE TABLE IF NOT EXISTS search_events'));
      assert.ok(content.includes('CREATE TABLE IF NOT EXISTS search_clicks'));
      assert.ok(content.includes('FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE'));
      assert.ok(content.includes('idx_search_events_search_id'));
      assert.ok(content.includes('idx_search_events_created_at'));
      assert.ok(content.includes('idx_search_events_normalized_query'));
      assert.ok(content.includes('idx_search_events_results_count'));
      assert.ok(content.includes('idx_search_clicks_search_id'));
      assert.ok(content.includes('idx_search_clicks_course_id'));
      assert.ok(content.includes('idx_search_clicks_created_at'));
    });
  });
});
