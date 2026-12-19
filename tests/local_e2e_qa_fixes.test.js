import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { setMockPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import { normalizeToMysqlDatetime } from '../src/utils/dateUtils.js';
import { createOfferSchema, updateOfferSchema } from '../src/modules/course-content/course-content.validation.js';
import { buildPublishedCoursesQuery } from '../src/modules/courses/course.repository.js';
import { isAllowedCorsOrigin } from '../src/middleware/security.js';

function createOfferAndCatalogMockPool() {
  const insertedOffers = [];
  const state = {
    nextOfferId: 500,
    offers: [
      {
        id: 400,
        course_id: 1,
        offer_name: 'Existing Offer',
        discount_type: 'percentage',
        discount_value: 15,
        coupon_code: 'EXISTING15',
        starts_at: new Date('2026-12-01T06:30:00.000Z'), // 2026-12-01 12:00:00 IST
        ends_at: new Date('2026-12-31T06:30:00.000Z'),   // 2026-12-31 12:00:00 IST
        usage_limit: null,
        usage_count: 0,
        per_user_limit: 1,
        is_active: 1,
        created_at: new Date('2026-12-01T00:00:00Z'),
        updated_at: new Date('2026-12-01T00:00:00Z'),
      },
    ],
    courses: [
      {
        id: 1,
        course_code: 'PAID-101',
        course_name: 'Paid Systems',
        slug: 'paid-systems',
        short_description: 'Paid course',
        description: 'Paid full description',
        price: 8499,
        offer_price: null,
        is_free: 0,
        currency: 'INR',
        status: 'published',
        course_level: 'intermediate',
        language: 'English',
        mode: 'online',
        duration_hours: 30,
        total_lessons: 12,
        rating_avg: 5,
        rating_count: 1,
        total_views: 10,
        enrollment_count: 2,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Systems',
        subcategory_slug: 'systems',
        instructor_id: null,
        instructor_name: null,
        instructor_photo_url: null,
        demo_enabled: 0,
        deleted_at: null,
        published_at: new Date('2026-12-01T00:00:00Z'),
      },
      {
        id: 2,
        course_code: 'FREE-102',
        course_name: 'Free Foundations',
        slug: 'free-foundations',
        short_description: 'Free course',
        description: 'Free full description',
        price: 0,
        offer_price: null,
        is_free: 1,
        currency: 'INR',
        status: 'published',
        course_level: 'beginner',
        language: 'English',
        mode: 'self_paced',
        duration_hours: 10,
        total_lessons: 5,
        rating_avg: 5,
        rating_count: 1,
        total_views: 20,
        enrollment_count: 3,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Systems',
        subcategory_slug: 'systems',
        instructor_id: null,
        instructor_name: null,
        instructor_photo_url: null,
        demo_enabled: 0,
        deleted_at: null,
        published_at: new Date('2026-12-01T00:00:00Z'),
      },
    ],
  };

  const pool = {
    insertedOffers,
    async query(sql, params = []) {
      const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();

      if (normalizedSql.includes('FROM users u') && normalizedSql.includes('WHERE u.id = ?')) {
        return [[{ id: 1, role: 'super_admin', status: 'active', permissions: null, deleted_at: null }]];
      }
      if (normalizedSql.includes('SELECT id, role') && normalizedSql.includes('FROM users')) {
        return [[{ id: 1, role: 'super_admin', status: 'active', deleted_at: null }]];
      }

      if (normalizedSql.includes('FROM courses co') && normalizedSql.includes('WHERE co.id = ?')) {
        const course = state.courses.find((c) => c.id === Number(params[0]));
        return [course ? [course] : []];
      }
      if (normalizedSql.includes('FROM course_tags WHERE course_id = ?')) {
        return [[]];
      }

      if (normalizedSql.includes('SELECT id, coupon_code FROM course_offers')) {
        const code = String(params[0] || '').toUpperCase();
        const excludeId = params.length > 1 ? Number(params[1]) : null;
        const found = state.offers.find(
          (o) => o.coupon_code && o.coupon_code.toUpperCase() === code && (!excludeId || o.id !== excludeId)
        );
        return [found ? [found] : []];
      }

      if (normalizedSql.startsWith('INSERT INTO course_offers')) {
        const id = state.nextOfferId++;
        const row = {
          id,
          course_id: Number(params[0]),
          offer_name: params[1],
          discount_type: params[2],
          discount_value: params[3],
          coupon_code: params[4],
          starts_at: params[5],
          ends_at: params[6],
          usage_limit: params[7],
          usage_count: 0,
          per_user_limit: params[8],
          is_active: params[9],
          created_at: new Date(),
          updated_at: new Date(),
        };
        insertedOffers.push(row);
        state.offers.push(row);
        return [{ insertId: id, affectedRows: 1 }];
      }

      if (normalizedSql.includes('FROM course_offers WHERE id = ?')) {
        const found = state.offers.find((o) => o.id === Number(params[0]));
        return [found ? [found] : []];
      }

      if (normalizedSql.startsWith('UPDATE course_offers SET')) {
        const offerId = Number(params[params.length - 1]);
        const target = state.offers.find((o) => o.id === offerId);
        if (target && normalizedSql.includes('ends_at = ?')) {
          target.ends_at = params[0];
        }
        return [{ affectedRows: target ? 1 : 0 }];
      }

      if (normalizedSql.startsWith('INSERT INTO audit_logs')) {
        return [{ insertId: 1, affectedRows: 1 }];
      }

      if (normalizedSql.startsWith('SELECT COUNT(*) AS total FROM courses co')) {
        const freeOnly = normalizedSql.includes('(co.is_free = 1 OR COALESCE(co.offer_price, co.price) <= 0)');
        const paidOnly = normalizedSql.includes('co.is_free = 0 AND COALESCE(co.offer_price, co.price) > 0');
        const matched = state.courses.filter((c) => {
          if (freeOnly) return c.is_free === 1 || Number(c.price) <= 0;
          if (paidOnly) return c.is_free === 0 && Number(c.price) > 0;
          return true;
        });
        return [[{ total: matched.length }]];
      }

      if (normalizedSql.includes('FROM courses co JOIN categories c')) {
        const freeOnly = normalizedSql.includes('(co.is_free = 1 OR COALESCE(co.offer_price, co.price) <= 0)');
        const paidOnly = normalizedSql.includes('co.is_free = 0 AND COALESCE(co.offer_price, co.price) > 0');
        const matched = state.courses.filter((c) => {
          if (freeOnly) return c.is_free === 1 || Number(c.price) <= 0;
          if (paidOnly) return c.is_free === 0 && Number(c.price) > 0;
          return true;
        });
        return [matched];
      }

      if (normalizedSql.includes('FROM course_offers WHERE course_id IN')) {
        return [[]];
      }

      return [[]];
    },
  };

  return pool;
}

describe('Local E2E QA Defect Regressions (Offers Datetime, is_free Filter, CORS)', () => {
  let pool;
  let adminCookie;

  beforeEach(() => {
    pool = createOfferAndCatalogMockPool();
    setMockPool(pool);
    const token = generateAccessToken({ id: 1, role: 'super_admin' });
    adminCookie = `access_token=${token}`;
  });

  after(() => {
    setMockPool(null);
  });

  describe('1. Offer Timestamp Normalization & Validation', () => {
    it('normalizeToMysqlDatetime converts ISO-8601 UTC/offset and datetime-local into valid MySQL IST DATETIME', () => {
      assert.equal(normalizeToMysqlDatetime('2026-12-03T06:57:00.000Z'), '2026-12-03 12:27:00');
      assert.equal(normalizeToMysqlDatetime('2026-12-03T12:27:00+05:30'), '2026-12-03 12:27:00');
      assert.equal(normalizeToMysqlDatetime('2026-12-03T12:27'), '2026-12-03 12:27:00');
      assert.equal(normalizeToMysqlDatetime('2026-12-03 12:27:00'), '2026-12-03 12:27:00');
      assert.equal(normalizeToMysqlDatetime('not-a-date'), null);
      assert.equal(normalizeToMysqlDatetime('2026-02-31T00:00:00Z'), null);
      assert.equal(normalizeToMysqlDatetime(''), null);
    });

    it('createOfferSchema and updateOfferSchema reject malformed date strings and reversed windows', () => {
      const invalidDateRes = createOfferSchema.safeParse({
        offer_name: 'Bad Date',
        discount_type: 'percentage',
        discount_value: 20,
        starts_at: 'not-a-date',
        ends_at: '2026-12-31T00:00:00Z',
      });
      assert.equal(invalidDateRes.success, false);

      const reversedIsoRes = createOfferSchema.safeParse({
        offer_name: 'Reversed Dates',
        discount_type: 'percentage',
        discount_value: 20,
        starts_at: '2026-12-10T00:00:00.000Z',
        ends_at: '2026-12-05T00:00:00.000Z',
      });
      assert.equal(reversedIsoRes.success, false);

      const partialInvalidUpdate = updateOfferSchema.safeParse({
        starts_at: '2026-02-30T10:00:00Z',
      });
      assert.equal(partialInvalidUpdate.success, false);
    });

    it('POST /api/admin/courses/:id/offers accepts ISO-8601 strings and inserts normalized MySQL DATETIME', async () => {
      const res = await request(app)
        .post('/api/admin/courses/1/offers')
        .set('Cookie', adminCookie)
        .send({
          offer_name: 'ISO Format Offer',
          discount_type: 'percentage',
          discount_value: 20,
          coupon_code: 'ISO20',
          starts_at: '2026-12-03T06:57:00.000Z',
          ends_at: '2027-01-02T06:57:00.000Z',
          usage_limit: null,
          per_user_limit: 1,
          is_active: true,
        });

      assert.equal(res.status, 201);
      assert.equal(res.body.success, true);
      assert.equal(pool.insertedOffers.length, 1);
      assert.equal(pool.insertedOffers[0].starts_at, '2026-12-03 12:27:00');
      assert.equal(pool.insertedOffers[0].ends_at, '2027-01-02 12:27:00');
    });

    it('POST & PATCH /api/admin/courses/:id/offers reject invalid ISO dates and partial ends_at <= starts_at with 400', async () => {
      const invalidRes = await request(app)
        .post('/api/admin/courses/1/offers')
        .set('Cookie', adminCookie)
        .send({
          offer_name: 'Bad Rollover',
          discount_type: 'percentage',
          discount_value: 15,
          starts_at: '2026-02-31T00:00:00Z',
          ends_at: '2026-03-05T00:00:00Z',
        });
      assert.equal(invalidRes.status, 400);

      const partialRes = await request(app)
        .patch('/api/admin/courses/1/offers/400')
        .set('Cookie', adminCookie)
        .send({
          ends_at: '2026-11-30T00:00:00Z',
        });
      assert.equal(partialRes.status, 400);
    });
  });

  describe('2. Catalog is_free Query Filter', () => {
    it('buildPublishedCoursesQuery applies SQL conditions for is_free=true and is_free=false', () => {
      const freeQuery = buildPublishedCoursesQuery({ is_free: 'true' });
      assert.ok(freeQuery.countSql.includes('(co.is_free = 1 OR COALESCE(co.offer_price, co.price) <= 0)'));

      const paidQuery = buildPublishedCoursesQuery({ is_free: 'false' });
      assert.ok(paidQuery.countSql.includes('co.is_free = 0 AND COALESCE(co.offer_price, co.price) > 0'));
    });

    it('GET /api/courses?is_free=true excludes paid courses and returns only free courses', async () => {
      const res = await request(app).get('/api/courses?is_free=true');
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].id, 2);
      assert.equal(res.body.data[0].is_free, true);
    });
  });

  describe('3. Non-Production CORS Policy', () => {
    it('isAllowedCorsOrigin allows localhost/127.0.0.1 in non-prod and blocks external origins while keeping production strict', () => {
      assert.equal(isAllowedCorsOrigin(undefined, 'development', 'http://localhost:3000'), true);
      assert.equal(isAllowedCorsOrigin('http://localhost:3000', 'development', 'http://localhost:3000'), true);
      assert.equal(isAllowedCorsOrigin('http://127.0.0.1:3000', 'development', 'http://localhost:3000'), true);
      assert.equal(isAllowedCorsOrigin('https://evil.example.com', 'development', 'http://localhost:3000'), false);
      assert.equal(isAllowedCorsOrigin('http://localhost.evil.com', 'development', 'http://localhost:3000'), false);

      assert.equal(isAllowedCorsOrigin('https://guidexa.in', 'production', 'https://guidexa.in'), true);
      assert.equal(isAllowedCorsOrigin('https://vidyarthiwala.live', 'production', 'https://vidyarthiwala.live'), true);
      assert.equal(isAllowedCorsOrigin('https://www.vidyarthiwala.live', 'production', 'https://vidyarthiwala.live'), true);
      assert.equal(isAllowedCorsOrigin('http://localhost:3000', 'production', 'https://guidexa.in'), false);
      assert.equal(isAllowedCorsOrigin('https://evil.example.com', 'production', 'https://vidyarthiwala.live'), false);
    });

    it('rejects requests from https://evil.example.com without reflecting Access-Control-Allow-Origin', async () => {
      const blockedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil.example.com');
      assert.equal(blockedRes.headers['access-control-allow-origin'], undefined);
      assert.ok(blockedRes.status >= 400);

      const allowedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:3000');
      assert.equal(allowedRes.status, 200);
      assert.equal(allowedRes.headers['access-control-allow-origin'], 'http://localhost:3000');
    });
  });
});
