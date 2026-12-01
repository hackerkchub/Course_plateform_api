import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import app from '../src/app.js';
import { setMockPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';

describe('Admin Blog APIs Regression & Root-Cause Fix Tests', () => {
  let adminToken;
  let userToken;
  let queryLog = [];
  let customMockHandler = null;

  const sampleBlogRow = {
    id: 101,
    title: 'Production Debugging Guide',
    slug: 'production-debugging-guide',
    excerpt: 'How to isolate SQL 500 errors safely.',
    content: '<p>Full article body content for testing.</p>',
    featured_image: '/files/sample.png',
    featured_image_alt: 'Sample alt',
    category_id: 5,
    category_name: 'Engineering',
    category_slug: 'engineering',
    author_id: 1,
    author_type: 'admin',
    author_name_snapshot: 'Super Admin',
    instructor_id: null,
    author_name: 'Super Admin',
    author_email: 'admin@guidexa.in',
    author_avatar: null,
    instructor_name: null,
    instructor_designation: null,
    instructor_photo: null,
    status: 'published',
    is_featured: 1,
    reading_time_minutes: 4,
    view_count: 12,
    share_count: 2,
    published_at: '2026-11-01T10:00:00.000Z',
    scheduled_publish_at: null,
    reviewed_by: 1,
    reviewer_name: 'Super Admin',
    reviewed_at: '2026-11-01T09:55:00.000Z',
    rejection_reason: null,
    seo_title: 'Production Debugging Guide',
    seo_description: 'How to isolate SQL 500 errors safely.',
    seo_keywords: 'sql,debugging',
    canonical_url: null,
    og_image_url: null,
    created_at: '2026-11-01T09:00:00.000Z',
    updated_at: '2026-11-01T10:00:00.000Z',
    deleted_at: null,
  };

  before(() => {
    adminToken = generateAccessToken({ id: 1, email: 'admin@guidexa.in', role: 'admin' });
    userToken = generateAccessToken({ id: 2, email: 'student@guidexa.in', role: 'user' });

    const mockPool = {
      async query(sql, params = []) {
        queryLog.push({ sql, params });

        if (sql.includes('FROM users WHERE id = ? AND deleted_at IS NULL')) {
          const userId = Number(params[0]);
          if (userId === 1) {
            return [[{ id: 1, role: 'admin', status: 'active' }]];
          }
          if (userId === 2) {
            return [[{ id: 2, role: 'user', status: 'active' }]];
          }
          return [[]];
        }

        if (customMockHandler) {
          return customMockHandler(sql, params);
        }

        if (sql.includes('FROM blog_categories bc')) {
          return [[
            {
              id: 5,
              name: 'Engineering',
              slug: 'engineering',
              description: 'Tech guides',
              icon_url: null,
              display_order: 1,
              is_active: 1,
              blog_count: 3,
            },
          ]];
        }

        if (sql.includes('SELECT DISTINCT u.id, u.name, u.email, u.avatar_url AS avatar')) {
          return [[
            {
              id: 1,
              name: 'Super Admin',
              email: 'admin@guidexa.in',
              avatar: null,
            },
          ]];
        }

        if (sql.includes('SELECT COUNT(*) AS total FROM blogs b')) {
          return [[{ total: 1 }]];
        }

        if (sql.includes('FROM blogs b') && sql.includes('LIMIT ? OFFSET ?')) {
          return [[sampleBlogRow]];
        }

        return [[]];
      },
    };

    setMockPool(mockPool);
  });

  after(() => {
    setMockPool(null);
  });

  beforeEach(() => {
    queryLog = [];
    customMockHandler = null;
  });

  it('1. GET /api/admin/blogs/categories returns 200 with MariaDB-safe subquery (no GROUP BY bc.id)', async () => {
    const res = await request(app)
      .get('/api/admin/blogs/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.success, true);
    assert.ok(Array.isArray(res.body.data));
    assert.strictEqual(res.body.data.length, 1);
    assert.strictEqual(res.body.data[0].name, 'Engineering');
    assert.strictEqual(res.body.data[0].blog_count, 3);
    assert.strictEqual(res.body.data[0].is_active, true);

    const catQuery = queryLog.find((q) => q.sql.includes('FROM blog_categories bc'));
    assert.ok(catQuery, 'Categories query must execute');
    assert.ok(!catQuery.sql.includes('GROUP BY bc.id'), 'Must not rely on GROUP BY bc.id over bc.*');
  });

  it('2. GET /api/admin/blogs?page=1&limit=15 returns 200 with pagination and no OR instructor join', async () => {
    const res = await request(app)
      .get('/api/admin/blogs?page=1&limit=15')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.success, true);
    assert.ok(Array.isArray(res.body.data));
    assert.strictEqual(res.body.data.length, 1);
    assert.strictEqual(res.body.pagination.page, 1);
    assert.strictEqual(res.body.pagination.limit, 15);
    assert.strictEqual(res.body.pagination.total, 1);

    const listQuery = queryLog.find((q) => q.sql.includes('LIMIT ? OFFSET ?'));
    assert.ok(listQuery, 'Admin blog listing query must execute');
    assert.deepStrictEqual(listQuery.params.slice(-2), [15, 0]);
    assert.ok(!listQuery.sql.includes('ins.id = b.instructor_id OR'), 'Must avoid OR join on instructors');
  });

  it('3. GET /api/admin/blogs/authors returns 200 with distinct active authors', async () => {
    const res = await request(app)
      .get('/api/admin/blogs/authors')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.success, true);
    assert.ok(Array.isArray(res.body.data));
    assert.strictEqual(res.body.data.length, 1);
    assert.strictEqual(res.body.data[0].id, 1);
    assert.strictEqual(res.body.data[0].name, 'Super Admin');

    const authorQuery = queryLog.find((q) => q.sql.includes('FROM users u'));
    assert.ok(authorQuery, 'Authors query must execute');
    assert.ok(authorQuery.sql.includes('u.deleted_at IS NULL'), 'Authors query must exclude deleted users');
  });

  it('4. GET /api/admin/blogs?limit=100 returns 200 for metrics overview query', async () => {
    const res = await request(app)
      .get('/api/admin/blogs?limit=100')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.pagination.page, 1);
    assert.strictEqual(res.body.pagination.limit, 100);

    const listQuery = queryLog.find((q) => q.sql.includes('LIMIT ? OFFSET ?'));
    assert.deepStrictEqual(listQuery.params.slice(-2), [100, 0]);
  });

  it('5. Handles invalid/zero MySQL dates safely without throwing RangeError 500', async () => {
    customMockHandler = (sql) => {
      if (sql.includes('SELECT COUNT(*) AS total FROM blogs b')) {
        return [[{ total: 1 }]];
      }
      if (sql.includes('FROM blogs b') && sql.includes('LIMIT ? OFFSET ?')) {
        return [[{
          ...sampleBlogRow,
          published_at: '0000-00-00 00:00:00',
          scheduled_publish_at: 'invalid-date',
          reviewed_at: null,
        }]];
      }
      return [[]];
    };

    const res = await request(app)
      .get('/api/admin/blogs?page=1&limit=15')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.data[0].published_at, null);
    assert.strictEqual(res.body.data[0].scheduled_publish_at, null);
  });

  it('6. Enforces admin authentication & RBAC (401 unauthenticated, 403 non-admin)', async () => {
    await request(app).get('/api/admin/blogs/categories').expect(401);
    await request(app)
      .get('/api/admin/blogs/categories')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });

  it('7. Never leaks internal SQL errors or credentials on 500 failure', async () => {
    customMockHandler = () => {
      const err = new Error("Table 'softmaxs_course_platform_db.blogs' doesn't exist");
      err.code = 'ER_NO_SUCH_TABLE';
      throw err;
    };

    const res = await request(app)
      .get('/api/admin/blogs/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(500);

    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.message, 'Internal server error');
    assert.ok(!JSON.stringify(res.body).includes('ER_NO_SUCH_TABLE'));
    assert.ok(!JSON.stringify(res.body).includes('softmaxs_course_platform_db'));
  });

  it('8. Supports pagination and filters (status, category_id, author_id, search, date range)', async () => {
    const res = await request(app)
      .get('/api/admin/blogs?page=2&limit=15&status=published&category_id=5&author_id=1&search=Debugging&from_date=2026-11-01&to_date=2026-11-30')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.pagination.page, 2);
    assert.strictEqual(res.body.pagination.limit, 15);

    const listQuery = queryLog.find((q) => q.sql.includes('LIMIT ? OFFSET ?'));
    assert.ok(listQuery, 'Filtered listing query must execute');
    assert.ok(listQuery.sql.includes('b.status = ?'));
    assert.ok(listQuery.sql.includes('b.author_id = ?'));
    assert.ok(listQuery.sql.includes('b.category_id = ?'));
    assert.ok(listQuery.sql.includes('b.created_at >= ?'));
    assert.ok(listQuery.sql.includes('DATE_ADD(?, INTERVAL 1 DAY)'));
    assert.deepStrictEqual(listQuery.params.slice(-2), [15, 15]);
  });

  it('9. Handles empty blog database gracefully across all 4 admin endpoints', async () => {
    customMockHandler = (sql) => {
      if (sql.includes('SELECT COUNT(*) AS total FROM blogs b')) {
        return [[{ total: 0 }]];
      }
      return [[]];
    };

    const [catRes, listRes, authorRes, metricsRes] = await Promise.all([
      request(app).get('/api/admin/blogs/categories').set('Authorization', `Bearer ${adminToken}`).expect(200),
      request(app).get('/api/admin/blogs?page=1&limit=15').set('Authorization', `Bearer ${adminToken}`).expect(200),
      request(app).get('/api/admin/blogs/authors').set('Authorization', `Bearer ${adminToken}`).expect(200),
      request(app).get('/api/admin/blogs?limit=100').set('Authorization', `Bearer ${adminToken}`).expect(200),
    ]);

    assert.deepStrictEqual(catRes.body.data, []);
    assert.deepStrictEqual(authorRes.body.data, []);
    assert.deepStrictEqual(listRes.body.data, []);
    assert.strictEqual(listRes.body.pagination.total, 0);
    assert.strictEqual(listRes.body.pagination.total_pages, 1);
    assert.deepStrictEqual(metricsRes.body.data, []);
    assert.strictEqual(metricsRes.body.pagination.total, 0);
  });
});
