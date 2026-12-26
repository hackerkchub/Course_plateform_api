import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { getPool, closePool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';

describe('Course Duration (Hours & Days) Persistence & Public API Regression Suite', () => {
  let pool;
  let adminCookie;
  let adminUserId;
  let categoryId;
  let subcategoryId;
  const createdCourseIds = [];
  const ts = Date.now();

  before(async () => {
    pool = getPool();
    const [dbRows] = await pool.query('SELECT DATABASE() AS db');
    assert.equal(dbRows[0]?.db, 'course_platform_db');

    const [admRes] = await pool.query(
      `INSERT INTO users (google_id, email, name, role, status)
       VALUES (?, ?, 'Duration QA Admin', 'super_admin', 'active')`,
      [`g_dur_adm_${ts}`, `dur_adm_${ts}@example.com`]
    );
    adminUserId = Number(admRes.insertId);
    adminCookie = `access_token=${generateAccessToken({
      id: adminUserId,
      role: 'super_admin',
      permissions: null,
    })}`;

    const [catRes] = await pool.query(
      `INSERT INTO categories (name, slug, description, status) VALUES (?, ?, 'Dur Cat', 'active')`,
      [`Duration Cat ${ts}`, `duration-cat-${ts}`]
    );
    categoryId = Number(catRes.insertId);

    const [subRes] = await pool.query(
      `INSERT INTO subcategories (category_id, name, slug, description, status) VALUES (?, ?, ?, 'Dur Sub', 'active')`,
      [categoryId, `Duration Sub ${ts}`, `duration-sub-${ts}`]
    );
    subcategoryId = Number(subRes.insertId);
  });

  after(async () => {
    try {
      if (createdCourseIds.length > 0) {
        const ph = createdCourseIds.map(() => '?').join(',');
        await pool.query(
          `DELETE FROM course_lessons WHERE module_id IN (SELECT id FROM course_modules WHERE course_id IN (${ph}))`,
          createdCourseIds
        );
        await pool.query(`DELETE FROM course_modules WHERE course_id IN (${ph})`, createdCourseIds);
        await pool.query(`DELETE FROM course_benefits WHERE course_id IN (${ph})`, createdCourseIds);
        await pool.query(`DELETE FROM course_slug_history WHERE course_id IN (${ph})`, createdCourseIds);
        await pool.query(`DELETE FROM courses WHERE id IN (${ph})`, createdCourseIds);
      }
      if (subcategoryId) await pool.query(`DELETE FROM subcategories WHERE id = ?`, [subcategoryId]);
      if (categoryId) await pool.query(`DELETE FROM categories WHERE id = ?`, [categoryId]);
      if (adminUserId) await pool.query(`DELETE FROM users WHERE id = ?`, [adminUserId]);
    } finally {
      await closePool();
    }
  });

  it('1. Preserves Admin-entered duration_hours and duration_days when adding syllabus lessons without video duration_seconds and across unrelated updates', async () => {
    const slug = `medical-coding-duration-${ts}`;
    const createRes = await request(app)
      .post('/api/admin/courses')
      .set('Cookie', adminCookie)
      .send({
        course_code: `MC-${String(ts).slice(-6)}`,
        course_name: `Professional Medical Coding Cohort ${ts}`,
        slug,
        short_description: 'Structured medical coding cohort with hours and days.',
        description: '<p>Full syllabus with ICD-10-CM and CPT live classes.</p>',
        subcategory_id: subcategoryId,
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 120,
        duration_days: 30,
        is_free: false,
        price: 15000,
        offer_price: 9999,
      });

    assert.equal(createRes.statusCode, 201, createRes.body?.message);
    const courseId = Number(createRes.body.data.id);
    createdCourseIds.push(courseId);
    assert.equal(Number(createRes.body.data.duration_hours), 120);
    assert.equal(Number(createRes.body.data.duration_days), 30);

    // Add curriculum module & live/reading lessons (duration_seconds = 0)
    const modRes = await request(app)
      .post(`/api/admin/courses/${courseId}/modules`)
      .set('Cookie', adminCookie)
      .send({ title: 'Module 1: ICD-10-CM Foundations', display_order: 1, is_published: true });
    assert.equal(modRes.statusCode, 201);
    const moduleId = Number(modRes.body.data.id);

    const lessonRes = await request(app)
      .post(`/api/admin/modules/${moduleId}/lessons`)
      .set('Cookie', adminCookie)
      .send({
        title: 'Lesson 1: Orientation Live Session',
        lesson_type: 'article',
        duration_seconds: 0,
        is_published: true,
        display_order: 1,
      });
    assert.equal(lessonRes.statusCode, 201);

    // Verify courses.duration_hours was NOT overwritten to 0 and duration_days remains 30
    const adminGetAfterCurriculum = await request(app)
      .get(`/api/admin/courses/${courseId}`)
      .set('Cookie', adminCookie);
    assert.equal(adminGetAfterCurriculum.statusCode, 200);
    assert.equal(adminGetAfterCurriculum.body.data.total_modules, 1);
    assert.equal(adminGetAfterCurriculum.body.data.total_lessons, 1);
    assert.equal(Number(adminGetAfterCurriculum.body.data.duration_hours), 120);
    assert.equal(Number(adminGetAfterCurriculum.body.data.duration_days), 30);

    // Update duration_hours -> 60 and duration_days -> 15, then perform unrelated Step 2 update
    const updRes = await request(app)
      .patch(`/api/admin/courses/${courseId}`)
      .set('Cookie', adminCookie)
      .send({ duration_hours: 60, duration_days: 15 });
    assert.equal(updRes.statusCode, 200);

    const unrelatedUpd = await request(app)
      .patch(`/api/admin/courses/${courseId}`)
      .set('Cookie', adminCookie)
      .send({ subcategory_id: subcategoryId, instructor_id: null });
    assert.equal(unrelatedUpd.statusCode, 200);
    assert.equal(Number(unrelatedUpd.body.data.duration_hours), 60);
    assert.equal(Number(unrelatedUpd.body.data.duration_days), 15);

    // Publish and verify public detail, catalog, search, discovery, and admin list return both values
    const pubRes = await request(app)
      .patch(`/api/admin/courses/${courseId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: 'published' });
    assert.equal(pubRes.statusCode, 200);

    const detailRes = await request(app).get(`/api/courses/${slug}`);
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.body.data.basic.duration_hours, 60);
    assert.equal(detailRes.body.data.basic.duration_days, 15);
    assert.equal(detailRes.body.data.basic.total_lessons, 1);

    const listRes = await request(app).get(`/api/courses?search=${encodeURIComponent(`Cohort ${ts}`)}`);
    assert.equal(listRes.statusCode, 200);
    const listed = listRes.body.data.find((c) => c.id === courseId);
    assert.ok(listed, 'Published course must appear in catalog list');
    assert.equal(listed.duration_hours, 60);
    assert.equal(listed.duration_days, 15);

    const searchRes = await request(app).get(`/api/search?q=${encodeURIComponent(`Coding Cohort ${ts}`)}`);
    assert.equal(searchRes.statusCode, 200);
    const searched = searchRes.body.data.courses.find((c) => c.id === courseId);
    assert.ok(searched, 'Published course must appear in search results');
    assert.equal(searched.duration_hours, 60);
    assert.equal(searched.duration_days, 15);

    const adminListRes = await request(app)
      .get(`/api/admin/courses?search=${encodeURIComponent(`Cohort ${ts}`)}`)
      .set('Cookie', adminCookie);
    assert.equal(adminListRes.statusCode, 200);
    const adminRow = adminListRes.body.data.find((c) => c.id === courseId);
    assert.ok(adminRow);
    assert.equal(adminRow.duration_hours, 60);
    assert.equal(adminRow.duration_days, 15);
  });

  it('2. Stores and returns Days-only and Hours-only courses independently without computing one from the other', async () => {
    const daysSlug = `days-only-${ts}`;
    const daysRes = await request(app)
      .post('/api/admin/courses')
      .set('Cookie', adminCookie)
      .send({
        course_code: `DY-${String(ts).slice(-6)}`,
        course_name: `Days Only Track ${ts}`,
        slug: daysSlug,
        short_description: '10-day focused workshop.',
        description: '<p>Intensive 10-day workshop schedule.</p>',
        subcategory_id: subcategoryId,
        course_level: 'intermediate',
        language: 'English',
        mode: 'hybrid',
        duration_hours: 0,
        duration_days: 10,
        is_free: true,
        price: 0,
      });
    assert.equal(daysRes.statusCode, 201);
    const daysCourseId = Number(daysRes.body.data.id);
    createdCourseIds.push(daysCourseId);

    await request(app)
      .patch(`/api/admin/courses/${daysCourseId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: 'published' });

    const daysDetail = await request(app).get(`/api/courses/${daysSlug}`);
    assert.equal(daysDetail.statusCode, 200);
    assert.equal(daysDetail.body.data.basic.duration_hours, 0);
    assert.equal(daysDetail.body.data.basic.duration_days, 10);

    const hoursSlug = `hours-only-${ts}`;
    const hoursRes = await request(app)
      .post('/api/admin/courses')
      .set('Cookie', adminCookie)
      .send({
        course_code: `HR-${String(ts).slice(-6)}`,
        course_name: `Hours Only Track ${ts}`,
        slug: hoursSlug,
        short_description: '40-hour self-paced mastery track.',
        description: '<p>Self-paced 40-hour course.</p>',
        subcategory_id: subcategoryId,
        course_level: 'advanced',
        language: 'English',
        mode: 'self_paced',
        duration_hours: 40,
        duration_days: null,
        is_free: true,
        price: 0,
      });
    assert.equal(hoursRes.statusCode, 201);
    const hoursCourseId = Number(hoursRes.body.data.id);
    createdCourseIds.push(hoursCourseId);

    await request(app)
      .patch(`/api/admin/courses/${hoursCourseId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: 'published' });

    const hoursDetail = await request(app).get(`/api/courses/${hoursSlug}`);
    assert.equal(hoursDetail.statusCode, 200);
    assert.equal(hoursDetail.body.data.basic.duration_hours, 40);
    assert.equal(hoursDetail.body.data.basic.duration_days, null);
  });
});
