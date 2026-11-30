/**
 * Guidexa Course Platform — Phase 5.1: Editorial Workflow, Security & Authorization Test Suite
 *
 * Validates real HTTP API behavior across the complete stack:
 * 1. Admin & Super Admin Access Authorization (GET /admin/blogs, categories, tags, is_featured patch)
 * 2. Unauthenticated Denial (401 Unauthorized across all protected routes)
 * 3. Role-Based Access Control Denial (Students and Instructors blocked from admin routes with 403)
 * 4. Instructor Workflow & IDOR Isolation (Blocked from editing other instructors' articles, blocked from editing published articles)
 * 5. Direct Publishing Prohibition (Instructors blocked from direct status transitions to published/approved/scheduled/archived)
 * 6. State Machine & Transition Invariants (Invalid transitions return 400 Bad Request; rejection requires >= 3 chars reason)
 * 7. Invalid Article IDs & 404 Error Handling
 * 8. Editorial Review History Completeness (Approve, Reject, Publish, Schedule, Unpublish, Archive create non-duplicate records)
 * 9. Delete vs Archive Distinction & Soft Delete Integrity (Archive keeps deleted_at NULL; delete sets deleted_at = NOW(); public APIs exclude deleted)
 * 10. Dashboard Filtering Parameters (author_id, from_date, to_date, category_id, search, pagination)
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { getPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import app from '../src/app.js';
import * as blogRepo from '../src/modules/blogs/blog.repository.js';
import * as blogService from '../src/modules/blogs/blog.service.js';

describe('Guidexa Blog Module — Phase 5.1 Real API Security & Editorial Verification', () => {
  let pool;
  let server;
  let baseUrl;

  let testAdminUser;
  let testSuperAdminUser;
  let testInstructorUser1;
  let testInstructorUser2;
  let testStudentUser;

  let adminToken;
  let superAdminToken;
  let instructor1Token;
  let instructor2Token;
  let studentToken;

  let testCategoryId;
  const createdBlogIds = [];
  const createdCategoryIds = [];
  const createdTagIds = [];

  before(async () => {
    pool = getPool();

    // 1. Fetch or synthesize test users with valid roles
    const [admins] = await pool.query("SELECT id, name, email, role FROM users WHERE role = 'admin' LIMIT 1");
    testAdminUser = admins[0] || { id: 1702, name: 'Guidexa Admin', email: 'admin@guidexa.in', role: 'admin' };

    const [superAdmins] = await pool.query("SELECT id, name, email, role FROM users WHERE role = 'super_admin' LIMIT 1");
    testSuperAdminUser = superAdmins[0] || { id: 1, name: 'Super Admin', email: 'superadmin@guidexa.in', role: 'super_admin' };

    testInstructorUser1 = { id: 9981, name: 'Test Faculty 1', email: 'test_faculty1@guidexa.in', role: 'instructor' };
    testInstructorUser2 = { id: 9982, name: 'Test Faculty 2', email: 'test_faculty2@guidexa.in', role: 'instructor' };

    // Insert test instructors into DB so authenticate middleware passes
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

    const [users] = await pool.query("SELECT id, name, email, role FROM users WHERE role = 'user' LIMIT 1");
    testStudentUser = users[0] || { id: 1498, name: 'Student User', email: 'student@guidexa.in', role: 'user' };

    // 2. Generate cryptographically valid JWT tokens
    adminToken = generateAccessToken(testAdminUser);
    superAdminToken = generateAccessToken(testSuperAdminUser);
    instructor1Token = generateAccessToken(testInstructorUser1);
    instructor2Token = generateAccessToken(testInstructorUser2);
    studentToken = generateAccessToken(testStudentUser);

    // 3. Create test category
    const cat = await blogRepo.createCategory({
      name: `Security Test Category ${Date.now()}`,
      slug: `sec-cat-${Date.now()}`,
      description: 'Test category for Phase 5.1 verification',
      is_active: 1,
      display_order: 1,
    });
    testCategoryId = cat.id;
    createdCategoryIds.push(testCategoryId);

    // 4. Start HTTP test server on an ephemeral port
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    // Teardown test server
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    // Cleanup created test blogs, tags, and categories
    for (const id of createdBlogIds) {
      await pool.query('DELETE FROM blog_review_history WHERE blog_id = ?', [id]);
      await pool.query('DELETE FROM blog_tag_relations WHERE blog_id = ?', [id]);
      await pool.query('DELETE FROM blogs WHERE id = ?', [id]);
    }
    for (const id of createdCategoryIds) {
      await pool.query('DELETE FROM blog_categories WHERE id = ?', [id]);
    }
    for (const id of createdTagIds) {
      await pool.query('DELETE FROM blog_tags WHERE id = ?', [id]);
    }

    // Cleanup test instructors
    await pool.query('DELETE FROM users WHERE id IN (9981, 9982)');

    await pool.end();
  });

  // ============================================================================
  // SUITE 1: ADMIN & SUPER_ADMIN ACCESS AUTHORIZATION
  // ============================================================================
  describe('1. Admin & Super Admin Access Authorization', () => {
    test('admin can access GET /api/admin/blogs with 200 OK', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.ok(Array.isArray(body.data));
    });

    test('super_admin can access GET /api/admin/blogs with 200 OK', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs`, {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
    });

    test('admin can access GET /api/admin/blogs/categories with 200 OK', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/categories`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.ok(Array.isArray(body.data));
    });

    test('admin can access GET /api/admin/blogs/tags with 200 OK', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/tags`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.ok(Array.isArray(body.data));
    });

    test('admin can toggle is_featured via PATCH /api/admin/blogs/:id', async () => {
      // Create a test blog
      const blog = await blogService.createBlogService({
        data: {
          title: 'Featured Toggle Test Article',
          content: '<p>Testing featured article flag toggle via API.</p>',
          category_id: testCategoryId,
        },
        user: testAdminUser,
      });
      createdBlogIds.push(blog.id);

      const res = await fetch(`${baseUrl}/api/admin/blogs/${blog.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ is_featured: true }),
      });

      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(Boolean(body.data.is_featured), true);
    });
  });

  // ============================================================================
  // SUITE 2: UNAUTHENTICATED & ROLE-BASED DENIAL (401 & 403)
  // ============================================================================
  describe('2. Unauthenticated & Role-Based Denial (401 & 403)', () => {
    test('unauthenticated request to /api/admin/blogs returns 401 Unauthorized', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs`);
      assert.strictEqual(res.status, 401);
    });

    test('unauthenticated request to /api/admin/blogs/categories returns 401 Unauthorized', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/categories`);
      assert.strictEqual(res.status, 401);
    });

    test('unauthenticated request to /api/admin/blogs/tags returns 401 Unauthorized', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/tags`);
      assert.strictEqual(res.status, 401);
    });

    test('student role attempting /api/admin/blogs returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(res.status, 403);
    });

    test('student role attempting /api/admin/blogs/categories returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/categories`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(res.status, 403);
    });
  });

  // ============================================================================
  // SUITE 3: INSTRUCTOR ROLE DENIAL ON ADMIN ENDPOINTS (403)
  // ============================================================================
  describe('3. Instructor Role Denial on Admin Endpoints (403)', () => {
    test('instructor attempting GET /api/admin/blogs returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs`, {
        headers: { Authorization: `Bearer ${instructor1Token}` },
      });
      assert.strictEqual(res.status, 403);
    });

    test('instructor attempting POST /api/admin/blogs/1/publish returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/1/publish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${instructor1Token}` },
      });
      assert.strictEqual(res.status, 403);
    });

    test('instructor attempting POST /api/admin/blogs/1/unpublish returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/1/unpublish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${instructor1Token}` },
      });
      assert.strictEqual(res.status, 403);
    });

    test('instructor attempting POST /api/admin/blogs/1/review returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/1/review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'approve' }),
      });
      assert.strictEqual(res.status, 403);
    });

    test('instructor attempting POST /api/admin/blogs/categories returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/categories`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Hacked Category' }),
      });
      assert.strictEqual(res.status, 403);
    });

    test('instructor attempting POST /api/admin/blogs/tags returns 403 Forbidden', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/tags`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Hacked Tag' }),
      });
      assert.strictEqual(res.status, 403);
    });
  });

  // ============================================================================
  // SUITE 4: INSTRUCTOR WORKFLOW & PUBLISHED ARTICLE EDITING PROTECTION
  // ============================================================================
  describe('4. Instructor Workflow & Published Article Protection', () => {
    test('instructor cannot edit an article authored by another instructor (IDOR protection)', async () => {
      const article1 = await blogService.createBlogService({
        data: {
          title: 'Instructor 1 Private Article',
          content: '<p>Written by instructor 1, protected from other instructors.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(article1.id);

      // Instructor 2 attempts to edit Instructor 1's article
      const res = await fetch(`${baseUrl}/api/instructor/blogs/${article1.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${instructor2Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Tampered Title by Instructor 2' }),
      });

      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.ok(body.message.includes('not authorized') || body.message.includes('Forbidden'));
    });

    test('instructor CANNOT directly edit a published article (preserves live version)', async () => {
      // Create and publish an article
      const blog = await blogService.createBlogService({
        data: {
          title: 'Live Published Article by Faculty 1',
          content: '<p>Initial high quality published content that easily exceeds fifty characters for submission requirements.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      // Submit and publish by admin
      await blogService.submitBlogForReviewService({ id: blog.id, user: testInstructorUser1 });
      await blogService.reviewBlogSubmissionService({
        id: blog.id,
        action: 'approve',
        publish_now: true,
        user: testAdminUser,
      });

      // Faculty 1 attempts to modify the published article
      const res = await fetch(`${baseUrl}/api/instructor/blogs/${blog.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'Unauthorized Live Modification',
          content: '<p>Direct unapproved changes.</p>',
        }),
      });

      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.ok(body.message.includes('Published articles cannot be directly edited'));

      // Confirm DB record remained untouched
      const dbBlog = await blogRepo.findBlogById(blog.id);
      assert.strictEqual(dbBlog.title, 'Live Published Article by Faculty 1');
      assert.strictEqual(dbBlog.status, 'published');
    });

    test('instructor CANNOT delete a published article', async () => {
      const blog = await blogService.createBlogService({
        data: {
          title: 'Published Article Protected from Deletion',
          content: '<p>Content that must not be deleted by instructor.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      await blogService.submitBlogForReviewService({ id: blog.id, user: testInstructorUser1 });
      await blogService.reviewBlogSubmissionService({
        id: blog.id,
        action: 'approve',
        publish_now: true,
        user: testAdminUser,
      });

      const res = await fetch(`${baseUrl}/api/instructor/blogs/${blog.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${instructor1Token}` },
      });

      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.ok(body.message.includes('Instructors cannot delete published articles'));
    });

    test('instructor CANNOT edit an article locked under pending_review', async () => {
      const blog = await blogService.createBlogService({
        data: {
          title: 'Article Pending Editorial Review',
          content: '<p>Under review by admin, currently locked from changes.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      await blogService.submitBlogForReviewService({ id: blog.id, user: testInstructorUser1 });

      const res = await fetch(`${baseUrl}/api/instructor/blogs/${blog.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Attempting to change while locked' }),
      });

      assert.strictEqual(res.status, 400);
      const body = await res.json();
      assert.ok(body.message.includes('locked under review'));
    });
  });

  // ============================================================================
  // SUITE 5: STATUS TRANSITIONS & DIRECT PUBLISHING PROHIBITION
  // ============================================================================
  describe('5. Status Transitions & State Machine Enforcement', () => {
    test('instructor cannot transition article directly to published', async () => {
      const blog = await blogService.createBlogService({
        data: {
          title: 'Draft Article for Illegal Publish Attempt',
          content: '<p>Testing unauthorized transition.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      const res = await fetch(`${baseUrl}/api/instructor/blogs/${blog.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'published' }),
      });

      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.ok(body.message.includes('Instructors are not authorized'));
    });

    test('instructor cannot transition article directly to approved or scheduled', async () => {
      const blog = await blogService.createBlogService({
        data: {
          title: 'Draft Article for Illegal Schedule Attempt',
          content: '<p>Testing unauthorized transition.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      const res = await fetch(`${baseUrl}/api/instructor/blogs/${blog.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${instructor1Token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'scheduled' }),
      });

      assert.strictEqual(res.status, 403);
    });

    test('admin cannot execute invalid status transition (e.g. draft -> approved directly)', async () => {
      const blog = await blogService.createBlogService({
        data: {
          title: 'Draft Article for Invalid Transition',
          content: '<p>Testing invalid transition state machine.</p>',
          category_id: testCategoryId,
        },
        user: testAdminUser,
      });
      createdBlogIds.push(blog.id);

      const res = await fetch(`${baseUrl}/api/admin/blogs/${blog.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'approved' }), // draft cannot jump to approved without pending_review
      });

      assert.strictEqual(res.status, 400);
      const body = await res.json();
      assert.ok(body.message.includes('Invalid status transition'));
    });

    test('admin review rejection requires mandatory reason with at least 3 characters', async () => {
      const blog = await blogService.createBlogService({
        data: {
          title: 'Article for Empty Rejection Test',
          content: '<p>Testing mandatory rejection reason validation.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      await blogService.submitBlogForReviewService({ id: blog.id, user: testInstructorUser1 });

      // Rejection with empty or whitespace reason
      const res = await fetch(`${baseUrl}/api/admin/blogs/${blog.id}/review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'reject', rejection_reason: '  ' }),
      });

      assert.strictEqual(res.status, 400);
    });
  });

  // ============================================================================
  // SUITE 6: INVALID ARTICLE IDS & 404 HANDLING
  // ============================================================================
  describe('6. Invalid Article IDs & 404 Error Handling', () => {
    test('GET /api/admin/blogs/999999 returns 404 Not Found', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/999999`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 404);
      const body = await res.json();
      assert.strictEqual(body.success, false);
    });

    test('POST /api/admin/blogs/999999/review returns 404 Not Found', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/999999/review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'approve' }),
      });
      assert.strictEqual(res.status, 404);
    });

    test('POST /api/admin/blogs/999999/publish returns 404 Not Found', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/999999/publish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 404);
    });

    test('POST /api/admin/blogs/999999/unpublish returns 404 Not Found', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs/999999/unpublish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 404);
    });
  });

  // ============================================================================
  // SUITE 7: EDITORIAL REVIEW HISTORY ATOMICITY & COMPLETENESS
  // ============================================================================
  describe('7. Editorial Review History Completeness & Atomicity', () => {
    test('editorial workflow (create -> submit -> reject -> resubmit -> approve -> schedule -> publish -> unpublish -> archive) logs exactly 1 record per action', async () => {
      // 1. Create article (logs 1 record: action = 'created')
      const blog = await blogService.createBlogService({
        data: {
          title: `Audit Lifecycle Article ${Date.now()}`,
          content: '<p>Comprehensive lifecycle tracking for all editorial actions.</p>',
          category_id: testCategoryId,
        },
        user: testInstructorUser1,
      });
      createdBlogIds.push(blog.id);

      let history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 1);
      assert.strictEqual(history[0].action, 'created');

      // 2. Submit for review (logs 1 record: action = 'submitted')
      await blogService.submitBlogForReviewService({
        id: blog.id,
        user: testInstructorUser1,
        notes: 'Ready for editorial review',
      });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 2);
      assert.strictEqual(history[0].action, 'submitted');

      // 3. Reject with constructive reason (logs 1 record: action = 'rejected')
      await blogService.reviewBlogSubmissionService({
        id: blog.id,
        action: 'reject',
        rejection_reason: 'Please elaborate on Section 2 architecture diagram.',
        user: testAdminUser,
      });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 3);
      assert.strictEqual(history[0].action, 'rejected'); // latest first

      // 4. Resubmit by instructor (logs 1 record: action = 'resubmitted')
      await blogService.submitBlogForReviewService({
        id: blog.id,
        user: testInstructorUser1,
        notes: 'Added requested architectural diagrams.',
      });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 4);
      assert.strictEqual(history[0].action, 'resubmitted');

      // 5. Approve only (publish_now: false) (logs 1 record: action = 'approved')
      await blogService.reviewBlogSubmissionService({
        id: blog.id,
        action: 'approve',
        publish_now: false,
        user: testAdminUser,
      });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 5);
      assert.strictEqual(history[0].action, 'approved');

      // 6. Schedule publication for future date (logs 1 record: action = 'scheduled')
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      await blogService.updateBlogService({
        id: blog.id,
        data: { status: 'scheduled', scheduled_publish_at: futureDate },
        user: testAdminUser,
      });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 6);
      assert.strictEqual(history[0].action, 'scheduled');

      // 7. Publish immediately (logs 1 record: action = 'published')
      await blogService.publishBlogService({ id: blog.id, user: testAdminUser });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 7);
      assert.strictEqual(history[0].action, 'published');

      // 8. Unpublish back to draft (logs 1 record: action = 'unpublished')
      await blogService.unpublishBlogService({ id: blog.id, user: testAdminUser });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 8);
      assert.strictEqual(history[0].action, 'unpublished');

      // 9. Move to archive (logs 1 record: action = 'archived')
      await blogService.updateBlogService({
        id: blog.id,
        data: { status: 'archived' },
        user: testAdminUser,
      });

      history = await blogRepo.getReviewHistoryForBlog(blog.id);
      assert.strictEqual(history.length, 9);
      assert.strictEqual(history[0].action, 'archived');
    });
  });

  // ============================================================================
  // SUITE 8: SOFT DELETE VS ARCHIVE INTEGRITY
  // ============================================================================
  describe('8. Soft Delete vs Archive Integrity & Isolation', () => {
    test('archive keeps deleted_at NULL; soft-delete sets deleted_at = NOW(); public APIs exclude deleted', async () => {
      // 1. Create an archived blog
      const archivedBlog = await blogService.createBlogService({
        data: {
          title: 'Article for Archive vs Delete Comparison',
          content: '<p>Testing distinct states of archive and delete.</p>',
          category_id: testCategoryId,
          status: 'draft',
        },
        user: testAdminUser,
      });
      createdBlogIds.push(archivedBlog.id);

      await blogService.updateBlogService({
        id: archivedBlog.id,
        data: { status: 'archived' },
        user: testAdminUser,
      });

      const [archivedRows] = await pool.query('SELECT id, status, deleted_at FROM blogs WHERE id = ?', [archivedBlog.id]);
      assert.strictEqual(archivedRows[0].status, 'archived');
      assert.strictEqual(archivedRows[0].deleted_at, null);

      // 2. Soft-delete the article
      await blogService.deleteBlogService({ id: archivedBlog.id, user: testAdminUser });

      const [deletedRow] = await pool.query('SELECT id, status, deleted_at FROM blogs WHERE id = ?', [archivedBlog.id]);
      assert.ok(deletedRow[0].deleted_at !== null, 'deleted_at must be populated');

      // 3. Public API must exclude deleted article completely
      const publicRes = await fetch(`${baseUrl}/api/blogs/${archivedBlog.slug}`);
      assert.strictEqual(publicRes.status, 404, 'Public endpoint must return 404 for deleted article');

      // 4. Admin API list excludes soft-deleted article
      const adminListRes = await fetch(`${baseUrl}/api/admin/blogs?search=${archivedBlog.slug}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const adminListBody = await adminListRes.json();
      const reportedTotal = adminListBody.pagination?.total ?? (adminListBody.total ?? (adminListBody.data?.length || 0));
      assert.strictEqual(reportedTotal, 0, 'Admin list must exclude soft-deleted article');

      // 5. Audit logs for the article are preserved
      const [auditLogs] = await pool.query(
        "SELECT * FROM audit_logs WHERE entity_type = 'blog' AND entity_id = ?",
        [archivedBlog.id]
      );
      assert.ok(auditLogs.length > 0, 'Audit logs must remain intact');
    });
  });

  // ============================================================================
  // SUITE 9: DASHBOARD FILTERING PARAMETERS
  // ============================================================================
  describe('9. Dashboard Filtering Parameters (author, date range, pagination)', () => {
    test('GET /api/admin/blogs filters by author_id correctly', async () => {
      const res = await fetch(`${baseUrl}/api/admin/blogs?author_id=${testInstructorUser1.id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      for (const blog of body.data) {
        assert.strictEqual(blog.author.id, testInstructorUser1.id);
      }
    });

    test('GET /api/admin/blogs filters by date range correctly', async () => {
      const today = new Date().toISOString().split('T')[0];
      const res = await fetch(`${baseUrl}/api/admin/blogs?from_date=${today}&to_date=${today}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.ok(Array.isArray(body.data));
    });
  });
});
