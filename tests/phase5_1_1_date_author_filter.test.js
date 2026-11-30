/**
 * ============================================================================
 * GUIDEXA BLOG MODULE — PHASE 5.1.1 INTEGRATION TEST SUITE
 * Date Range Filter Correction, Validation & Author Filter Completeness
 * ============================================================================
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import app from '../src/app.js';
import { getPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import * as blogRepo from '../src/modules/blogs/blog.repository.js';
import * as blogService from '../src/modules/blogs/blog.service.js';

describe('Guidexa Blog Module — Phase 5.1.1 Date Range & Author Filter Verification', () => {
  let pool;
  let server;
  let baseUrl;

  let testAdminUser;
  let testInstructorUser1;
  let testInstructorUser2;
  let testStudentUser;

  let adminToken;
  let instructor1Token;
  let studentToken;

  let testCategoryId;
  const createdBlogIds = [];
  const createdCategoryIds = [];

  const TARGET_DATE = '2026-06-15';
  let blogBeginningToDate;
  let blogAfternoonToDate;
  let blogEndOfToDate;
  let blogBeginningNextDay;
  let blogPriorFromDate;

  before(async () => {
    pool = getPool();

    // 1. Fetch or synthesize admin and test users
    const [admins] = await pool.query("SELECT id, name, email, role FROM users WHERE role = 'admin' LIMIT 1");
    testAdminUser = admins[0] || { id: 1702, name: 'Guidexa Admin', email: 'admin@guidexa.in', role: 'admin' };

    testInstructorUser1 = { id: 9971, name: 'Faculty Alpha', email: 'faculty_alpha@guidexa.in', role: 'instructor' };
    testInstructorUser2 = { id: 9972, name: 'Faculty Beta', email: 'faculty_beta@guidexa.in', role: 'instructor' };
    testStudentUser = { id: 9973, name: 'Student Gamma', email: 'student_gamma@guidexa.in', role: 'user' };

    await pool.query(
      `INSERT INTO users (id, name, email, role, status) 
       VALUES (?, ?, ?, 'instructor', 'active')
       ON DUPLICATE KEY UPDATE role = 'instructor', status = 'active'`,
      [testInstructorUser1.id, testInstructorUser1.name, testInstructorUser1.email]
    );
    await pool.query(
      `INSERT INTO users (id, name, email, role, status) 
       VALUES (?, ?, ?, 'instructor', 'active')
       ON DUPLICATE KEY UPDATE role = 'instructor', status = 'active'`,
      [testInstructorUser2.id, testInstructorUser2.name, testInstructorUser2.email]
    );
    await pool.query(
      `INSERT INTO users (id, name, email, role, status) 
       VALUES (?, ?, ?, 'user', 'active')
       ON DUPLICATE KEY UPDATE role = 'user', status = 'active'`,
      [testStudentUser.id, testStudentUser.name, testStudentUser.email]
    );

    // 2. Auth tokens
    adminToken = generateAccessToken(testAdminUser);
    instructor1Token = generateAccessToken(testInstructorUser1);
    studentToken = generateAccessToken(testStudentUser);

    // 3. Test category
    const cat = await blogRepo.createCategory({
      name: `Phase 5.1.1 Category ${Date.now()}`,
      slug: `p511-cat-${Date.now()}`,
      description: 'Test category for Phase 5.1.1 verification',
      is_active: 1,
      display_order: 1,
    });
    testCategoryId = cat.id;
    createdCategoryIds.push(testCategoryId);

    // 4. Create 5 test blogs with explicit timestamps for boundary testing
    // Blog 1: Beginning of to_date (2026-06-15 00:00:00) by Faculty Alpha
    blogBeginningToDate = await blogService.createBlogService({
      data: {
        title: 'Blog Beginning Of To-Date 00:00:00',
        content: '<p>Created at 00:00:00 on target date for boundary verification.</p>',
        category_id: testCategoryId,
      },
      user: testInstructorUser1,
    });
    createdBlogIds.push(blogBeginningToDate.id);
    await pool.query('UPDATE blogs SET created_at = ? WHERE id = ?', [
      `${TARGET_DATE} 00:00:00`,
      blogBeginningToDate.id,
    ]);

    // Blog 2: Afternoon of to_date (2026-06-15 14:30:00) by Faculty Beta
    blogAfternoonToDate = await blogService.createBlogService({
      data: {
        title: 'Blog Afternoon Of To-Date 14:30:00',
        content: '<p>Created in the afternoon of target date for boundary verification.</p>',
        category_id: testCategoryId,
      },
      user: testInstructorUser2,
    });
    createdBlogIds.push(blogAfternoonToDate.id);
    await pool.query('UPDATE blogs SET created_at = ? WHERE id = ?', [
      `${TARGET_DATE} 14:30:00`,
      blogAfternoonToDate.id,
    ]);

    // Blog 3: Immediately before next day (2026-06-15 23:59:59) by Admin
    blogEndOfToDate = await blogService.createBlogService({
      data: {
        title: 'Blog End Of To-Date 23:59:59',
        content: '<p>Created at 23:59:59 on target date immediately before next calendar day.</p>',
        category_id: testCategoryId,
      },
      user: testAdminUser,
    });
    createdBlogIds.push(blogEndOfToDate.id);
    await pool.query('UPDATE blogs SET created_at = ? WHERE id = ?', [
      `${TARGET_DATE} 23:59:59`,
      blogEndOfToDate.id,
    ]);

    // Blog 4: Beginning of next day (2026-06-16 00:00:00) by Faculty Alpha
    blogBeginningNextDay = await blogService.createBlogService({
      data: {
        title: 'Blog Beginning Of Next Day 00:00:00',
        content: '<p>Created at 00:00:00 on the following day, must be excluded by to_date.</p>',
        category_id: testCategoryId,
      },
      user: testInstructorUser1,
    });
    createdBlogIds.push(blogBeginningNextDay.id);
    await pool.query('UPDATE blogs SET created_at = ? WHERE id = ?', [
      '2026-06-16 00:00:00',
      blogBeginningNextDay.id,
    ]);

    // Blog 5: Immediately prior to target date (2026-06-14 23:59:59) by Faculty Beta
    blogPriorFromDate = await blogService.createBlogService({
      data: {
        title: 'Blog Prior To Target Date 23:59:59',
        content: '<p>Created at 23:59:59 on previous day, must be excluded by from_date.</p>',
        category_id: testCategoryId,
      },
      user: testInstructorUser2,
    });
    createdBlogIds.push(blogPriorFromDate.id);
    await pool.query('UPDATE blogs SET created_at = ? WHERE id = ?', [
      '2026-06-14 23:59:59',
      blogPriorFromDate.id,
    ]);

    // 5. Start HTTP test server on an ephemeral port
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    if (pool) {
      if (createdBlogIds.length > 0) {
        await pool.query('DELETE FROM blog_review_history WHERE blog_id IN (?)', [createdBlogIds]);
        await pool.query('DELETE FROM blog_tag_relations WHERE blog_id IN (?)', [createdBlogIds]);
        await pool.query('DELETE FROM blogs WHERE id IN (?)', [createdBlogIds]);
      }
      if (createdCategoryIds.length > 0) {
        await pool.query('DELETE FROM blog_categories WHERE id IN (?)', [createdCategoryIds]);
      }
      await pool.query('DELETE FROM users WHERE id IN (?, ?, ?)', [
        testInstructorUser1.id,
        testInstructorUser2.id,
        testStudentUser.id,
      ]);
      await pool.end();
    }
  });

  // ============================================================================
  // SUITE 1: to_date INCLUSIVITY BOUNDARY TESTS
  // ============================================================================
  describe('1. to_date Inclusivity Boundary Tests', () => {
    test('1. Article created at the beginning of to_date (00:00:00) is included', async () => {
      const res = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&from_date=${TARGET_DATE}&to_date=${TARGET_DATE}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);

      const found = body.data.some((b) => b.id === blogBeginningToDate.id);
      assert.strictEqual(found, true, 'Article created at 00:00:00 of to_date must be included');
    });

    test('2. Article created during the afternoon of to_date (14:30:00) is included', async () => {
      const res = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&from_date=${TARGET_DATE}&to_date=${TARGET_DATE}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);

      const found = body.data.some((b) => b.id === blogAfternoonToDate.id);
      assert.strictEqual(found, true, 'Article created at 14:30:00 of to_date must be included');
    });

    test('3. Article created immediately before the next day (23:59:59) is included', async () => {
      const res = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&from_date=${TARGET_DATE}&to_date=${TARGET_DATE}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);

      const found = body.data.some((b) => b.id === blogEndOfToDate.id);
      assert.strictEqual(found, true, 'Article created at 23:59:59 of to_date must be included');
    });

    test('4. Article created at the beginning of the next day (00:00:00) is excluded', async () => {
      const res = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&from_date=${TARGET_DATE}&to_date=${TARGET_DATE}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);

      const found = body.data.some((b) => b.id === blogBeginningNextDay.id);
      assert.strictEqual(found, false, 'Article created at 00:00:00 of next day must be excluded');
    });
  });

  // ============================================================================
  // SUITE 2: from_date FILTERING TESTS
  // ============================================================================
  describe('2. from_date Filtering Tests', () => {
    test('5. from_date filtering includes articles on/after target date and excludes prior articles', async () => {
      const res = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&from_date=${TARGET_DATE}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);

      // Must include articles from 2026-06-15 00:00:00, 14:30:00, 23:59:59 and 2026-06-16
      const includedIds = body.data.map((b) => b.id);
      assert.ok(includedIds.includes(blogBeginningToDate.id), 'Beginning of from_date must be included');
      assert.ok(includedIds.includes(blogAfternoonToDate.id), 'Afternoon of from_date must be included');
      assert.ok(includedIds.includes(blogEndOfToDate.id), 'End of from_date must be included');
      assert.ok(includedIds.includes(blogBeginningNextDay.id), 'Next day must be included by from_date');

      // Must exclude article from 2026-06-14 23:59:59
      assert.strictEqual(
        includedIds.includes(blogPriorFromDate.id),
        false,
        'Article before from_date must be excluded'
      );
    });
  });

  // ============================================================================
  // SUITE 3: DATE VALIDATION & CALENDAR INTEGRITY
  // ============================================================================
  describe('3. Date Format & Calendar Validation', () => {
    test('6. Invalid calendar dates are rejected with 400 Bad Request', async () => {
      // 6a. Non-existent date (Feb 30)
      const resFeb30 = await fetch(
        `${baseUrl}/api/admin/blogs?from_date=2026-02-30`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.strictEqual(resFeb30.status, 400);
      const bodyFeb30 = await resFeb30.json();
      assert.strictEqual(bodyFeb30.success, false);
      assert.ok(
        bodyFeb30.message.includes('valid calendar date') || JSON.stringify(bodyFeb30.errors).includes('valid calendar date')
      );

      // 6b. Invalid month (month 13)
      const resMonth13 = await fetch(
        `${baseUrl}/api/admin/blogs?to_date=2026-13-01`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.strictEqual(resMonth13.status, 400);

      // 6c. Malformed date format
      const resMalformed = await fetch(
        `${baseUrl}/api/admin/blogs?from_date=invalid-date`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.strictEqual(resMalformed.status, 400);

      // 6d. Wrong date delimiter (slashes instead of hyphens)
      const resSlashes = await fetch(
        `${baseUrl}/api/admin/blogs?to_date=2026/06/15`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.strictEqual(resSlashes.status, 400);
    });

    test('7. from_date > to_date is rejected with 400 Bad Request and clear error', async () => {
      const res = await fetch(
        `${baseUrl}/api/admin/blogs?from_date=2026-06-20&to_date=2026-06-10`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );

      assert.strictEqual(res.status, 400);
      const body = await res.json();
      assert.strictEqual(body.success, false);
      assert.ok(
        body.message.includes('from_date cannot be later than to_date') ||
          JSON.stringify(body.errors).includes('from_date cannot be later than to_date'),
        'Must return clear validation error that from_date cannot be later than to_date'
      );
    });
  });

  // ============================================================================
  // SUITE 4: AUTHOR FILTER & MULTI-PAGE COMPLETENESS
  // ============================================================================
  describe('4. Author Filter & Multi-Page Completeness', () => {
    test('8. Author dropdown supports authors across multiple pages via GET /api/admin/blogs/authors', async () => {
      // 8a. Verify paginated blogs endpoint with limit=1 only returns 1 blog
      const resPage1 = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&limit=1&page=1`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.strictEqual(resPage1.status, 200);
      const bodyPage1 = await resPage1.json();
      assert.strictEqual(bodyPage1.data.length, 1);
      assert.ok(bodyPage1.pagination.total >= 5, 'Total blogs should be >= 5');
      assert.ok(bodyPage1.pagination.total_pages >= 5, 'Total pages should be >= 5 with limit=1');

      // 8b. Fetch dedicated /api/admin/blogs/authors endpoint
      const resAuthors = await fetch(`${baseUrl}/api/admin/blogs/authors`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(resAuthors.status, 200);
      const bodyAuthors = await resAuthors.json();
      assert.strictEqual(bodyAuthors.success, true);
      assert.ok(Array.isArray(bodyAuthors.data));

      // 8c. Confirm both Faculty Alpha and Faculty Beta are present in authors list
      const authorIds = bodyAuthors.data.map((a) => a.id);
      assert.ok(
        authorIds.includes(testInstructorUser1.id),
        'Faculty Alpha must be present in distinct authors list'
      );
      assert.ok(
        authorIds.includes(testInstructorUser2.id),
        'Faculty Beta must be present in distinct authors list'
      );

      // 8d. Verify student / unauthenticated access to /api/admin/blogs/authors is blocked
      const resStudent = await fetch(`${baseUrl}/api/admin/blogs/authors`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(resStudent.status, 403, 'Student cannot access admin authors endpoint');

      const resAnon = await fetch(`${baseUrl}/api/admin/blogs/authors`);
      assert.strictEqual(resAnon.status, 401, 'Unauthenticated user cannot access admin authors endpoint');

      // 8e. Filtering blogs by author_id works accurately
      const resFilterAlpha = await fetch(
        `${baseUrl}/api/admin/blogs?category_id=${testCategoryId}&author_id=${testInstructorUser1.id}`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      assert.strictEqual(resFilterAlpha.status, 200);
      const bodyFilterAlpha = await resFilterAlpha.json();
      assert.ok(bodyFilterAlpha.data.length > 0);
      assert.ok(bodyFilterAlpha.data.every((b) => b.author?.id === testInstructorUser1.id));
    });
  });
});
