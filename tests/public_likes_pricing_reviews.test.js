import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { setMockPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import { normalizeCoursePricing } from '../src/modules/courses/course.pricing.js';

function createStatefulMockPool() {
  const state = {
    users: [
      { id: 101, name: 'Aarav Sharma', email: 'aarav@example.com', role: 'student', status: 'active', avatar_url: null, deleted_at: null },
      { id: 102, name: 'Priya Verma', email: 'priya@example.com', role: 'student', status: 'active', avatar_url: 'https://cdn.example.com/priya.jpg', deleted_at: null },
      { id: 103, name: 'Rohan Nair', email: 'rohan@example.com', role: 'student', status: 'active', avatar_url: null, deleted_at: null },
      { id: 900, name: 'Super Admin', email: 'admin@example.com', role: 'super_admin', status: 'active', avatar_url: null, deleted_at: null },
    ],
    categories: [
      { id: 10, name: 'Engineering', slug: 'engineering', status: 'active', deleted_at: null },
    ],
    subcategories: [
      { id: 20, category_id: 10, name: 'Backend', slug: 'backend', status: 'active', deleted_at: null },
      { id: 21, category_id: 10, name: 'Frontend', slug: 'frontend', status: 'active', deleted_at: null },
    ],
    courses: [
      {
        id: 1,
        course_code: 'CRS-PAID-1',
        course_name: 'Backend Architecture Mastery',
        slug: 'backend-architecture-mastery',
        short_description: 'Deep dive into distributed systems.',
        description: 'Full description',
        price: 19999,
        offer_price: null,
        is_free: 0,
        currency: 'INR',
        tax_inclusive: 1,
        gst_percentage: 18,
        status: 'published',
        course_level: 'advanced',
        language: 'English',
        mode: 'online',
        duration_hours: 40,
        total_modules: 6,
        total_lessons: 24,
        thumbnail_url: 'https://cdn.example.com/c1.jpg',
        alt_text: null,
        banner_url: null,
        gallery_images: null,
        intro_video_url: null,
        demo_video_url: null,
        tags: JSON.stringify(['Node.js', 'MySQL']),
        what_you_will_learn: JSON.stringify(['Architecture']),
        tools_covered: JSON.stringify(['Docker']),
        prerequisites: JSON.stringify(['JavaScript']),
        is_featured: 1,
        is_new: 0,
        is_trending: 1,
        demo_enabled: 1,
        demo_request_enabled: 1,
        demo_type: 'live',
        demo_duration_minutes: 45,
        eligibility_enabled: 0,
        certificate_enabled: 1,
        career_support_enabled: 0,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 15,
        total_views: 100,
        unique_visitors: 80,
        enquiry_count: 0,
        demo_request_count: 0,
        share_count: 0,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Backend',
        subcategory_slug: 'backend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: null,
        published_at: new Date('2026-01-01T00:00:00Z'),
        created_at: new Date('2026-01-01T00:00:00Z'),
        updated_at: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: 2,
        course_code: 'CRS-FREE-2',
        course_name: 'JavaScript Foundations',
        slug: 'javascript-foundations',
        short_description: 'Start coding cleanly.',
        description: 'Free foundational course',
        price: 0,
        offer_price: null,
        is_free: 1,
        currency: 'INR',
        tax_inclusive: 1,
        gst_percentage: 0,
        status: 'published',
        course_level: 'beginner',
        language: 'English',
        mode: 'self_paced',
        duration_hours: 12,
        total_modules: 3,
        total_lessons: 10,
        thumbnail_url: null,
        alt_text: null,
        banner_url: null,
        gallery_images: null,
        intro_video_url: null,
        demo_video_url: null,
        tags: JSON.stringify(['JavaScript']),
        what_you_will_learn: JSON.stringify(['Basics']),
        tools_covered: JSON.stringify(['VS Code']),
        prerequisites: JSON.stringify([]),
        is_featured: 0,
        is_new: 1,
        is_trending: 0,
        demo_enabled: 0,
        demo_request_enabled: 0,
        demo_type: 'recorded',
        demo_duration_minutes: 30,
        eligibility_enabled: 0,
        certificate_enabled: 1,
        career_support_enabled: 0,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 120,
        total_views: 500,
        unique_visitors: 400,
        enquiry_count: 0,
        demo_request_count: 0,
        share_count: 0,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 21,
        subcategory_name: 'Frontend',
        subcategory_slug: 'frontend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: null,
        published_at: new Date('2026-01-05T00:00:00Z'),
        created_at: new Date('2026-01-05T00:00:00Z'),
        updated_at: new Date('2026-01-05T00:00:00Z'),
      },
      {
        id: 3,
        course_code: 'CRS-DISC-3',
        course_name: 'Full Stack System Design Cohort',
        slug: 'full-stack-system-design-cohort',
        short_description: 'Production scale frontend + backend.',
        description: 'Discounted course',
        price: 29999,
        offer_price: 14999,
        is_free: 0,
        currency: 'INR',
        tax_inclusive: 1,
        gst_percentage: 18,
        status: 'published',
        course_level: 'intermediate',
        language: 'English',
        mode: 'online',
        duration_hours: 60,
        total_modules: 8,
        total_lessons: 36,
        thumbnail_url: null,
        alt_text: null,
        banner_url: null,
        gallery_images: null,
        intro_video_url: null,
        demo_video_url: null,
        tags: JSON.stringify(['System Design']),
        what_you_will_learn: JSON.stringify(['Scaling']),
        tools_covered: JSON.stringify(['Redis']),
        prerequisites: JSON.stringify(['React']),
        is_featured: 1,
        is_new: 0,
        is_trending: 1,
        demo_enabled: 1,
        demo_request_enabled: 1,
        demo_type: 'live',
        demo_duration_minutes: 60,
        eligibility_enabled: 0,
        certificate_enabled: 1,
        career_support_enabled: 1,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 45,
        total_views: 250,
        unique_visitors: 200,
        enquiry_count: 0,
        demo_request_count: 0,
        share_count: 0,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Backend',
        subcategory_slug: 'backend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: null,
        published_at: new Date('2026-01-10T00:00:00Z'),
        created_at: new Date('2026-01-10T00:00:00Z'),
        updated_at: new Date('2026-01-10T00:00:00Z'),
      },
      {
        id: 4,
        course_code: 'CRS-INV-4',
        course_name: 'Enterprise Cloud Architect',
        slug: 'enterprise-cloud-architect',
        short_description: 'Paid course with missing DB price.',
        description: 'Invalid price safeguard test',
        price: null,
        offer_price: null,
        is_free: 0,
        currency: 'INR',
        tax_inclusive: 1,
        gst_percentage: 18,
        status: 'published',
        course_level: 'advanced',
        language: 'English',
        mode: 'online',
        duration_hours: 30,
        total_modules: 4,
        total_lessons: 18,
        thumbnail_url: null,
        alt_text: null,
        banner_url: null,
        gallery_images: null,
        intro_video_url: null,
        demo_video_url: null,
        tags: JSON.stringify(['Cloud']),
        what_you_will_learn: JSON.stringify([]),
        tools_covered: JSON.stringify([]),
        prerequisites: JSON.stringify([]),
        is_featured: 0,
        is_new: 0,
        is_trending: 0,
        demo_enabled: 1,
        demo_request_enabled: 1,
        demo_type: 'live',
        demo_duration_minutes: 45,
        eligibility_enabled: 0,
        certificate_enabled: 1,
        career_support_enabled: 0,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 5,
        total_views: 50,
        unique_visitors: 40,
        enquiry_count: 0,
        demo_request_count: 0,
        share_count: 0,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Backend',
        subcategory_slug: 'backend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: null,
        published_at: new Date('2026-01-12T00:00:00Z'),
        created_at: new Date('2026-01-12T00:00:00Z'),
        updated_at: new Date('2026-01-12T00:00:00Z'),
      },
      {
        id: 5,
        course_code: 'CRS-DRAFT-5',
        course_name: 'Draft Unpublished Course',
        slug: 'draft-unpublished-course',
        short_description: 'Should not be exposed or wishlisted',
        description: 'Draft',
        price: 9999,
        offer_price: null,
        is_free: 0,
        currency: 'INR',
        status: 'draft',
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 10,
        total_modules: 1,
        total_lessons: 2,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 0,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Backend',
        subcategory_slug: 'backend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: null,
        created_at: new Date('2026-01-15T00:00:00Z'),
        updated_at: new Date('2026-01-15T00:00:00Z'),
      },
      {
        id: 6,
        course_code: 'CRS-OFFER-6',
        course_name: 'Promotional Offer Course',
        slug: 'promotional-offer-course',
        short_description: 'Uses active course_offers discount.',
        description: 'Has active offer row',
        price: 10000,
        offer_price: null,
        is_free: 0,
        currency: 'INR',
        tax_inclusive: 1,
        gst_percentage: 18,
        status: 'published',
        course_level: 'intermediate',
        language: 'English',
        mode: 'online',
        duration_hours: 20,
        total_modules: 3,
        total_lessons: 12,
        thumbnail_url: null,
        alt_text: null,
        banner_url: null,
        gallery_images: null,
        intro_video_url: null,
        demo_video_url: null,
        tags: JSON.stringify(['Offers']),
        what_you_will_learn: JSON.stringify([]),
        tools_covered: JSON.stringify([]),
        prerequisites: JSON.stringify([]),
        is_featured: 1,
        is_new: 0,
        is_trending: 0,
        demo_enabled: 0,
        demo_request_enabled: 0,
        demo_type: 'live',
        demo_duration_minutes: 45,
        eligibility_enabled: 0,
        certificate_enabled: 1,
        career_support_enabled: 0,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 25,
        total_views: 180,
        unique_visitors: 120,
        enquiry_count: 0,
        demo_request_count: 0,
        share_count: 0,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Backend',
        subcategory_slug: 'backend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: null,
        published_at: new Date('2026-01-16T00:00:00Z'),
        created_at: new Date('2026-01-16T00:00:00Z'),
        updated_at: new Date('2026-01-16T00:00:00Z'),
      },
      {
        id: 7,
        course_code: 'CRS-DEL-7',
        course_name: 'Soft Deleted Published Course',
        slug: 'soft-deleted-published-course',
        short_description: 'Must not appear anywhere publicly.',
        description: 'Soft deleted',
        price: 4999,
        offer_price: null,
        is_free: 0,
        currency: 'INR',
        status: 'published',
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 15,
        total_modules: 2,
        total_lessons: 6,
        rating_avg: 0,
        rating_count: 0,
        wishlist_count: 0,
        enrollment_count: 999,
        total_views: 9999,
        category_id: 10,
        category_name: 'Engineering',
        category_slug: 'engineering',
        subcategory_id: 20,
        subcategory_name: 'Backend',
        subcategory_slug: 'backend',
        instructor_id: 50,
        instructor_name: 'Vikram Rao',
        instructor_photo_url: null,
        deleted_at: new Date('2026-02-01T00:00:00Z'),
        published_at: new Date('2026-01-18T00:00:00Z'),
        created_at: new Date('2026-01-18T00:00:00Z'),
        updated_at: new Date('2026-02-01T00:00:00Z'),
      },
    ],
    course_offers: [
      {
        id: 1,
        course_id: 6,
        offer_name: 'Launch Discount',
        discount_type: 'percentage',
        discount_value: 20,
        coupon_code: 'LAUNCH20',
        starts_at: new Date('2025-01-01T00:00:00Z'),
        ends_at: new Date('2030-01-01T00:00:00Z'),
        is_active: 1,
      },
    ],
    wishlists: [],
    course_enrollments: [
      { id: 1, user_id: 101, course_id: 1, enrollment_status: 'active' },
      { id: 2, user_id: 102, course_id: 1, enrollment_status: 'completed' },
      { id: 3, user_id: 101, course_id: 2, enrollment_status: 'active' },
    ],
    course_reviews: [],
    nextWishlistId: 1,
    nextReviewId: 1,
  };

  function recomputeCourseRating(courseId) {
    const course = state.courses.find((c) => c.id === Number(courseId));
    if (!course) return;
    const validApproved = state.course_reviews.filter((r) => {
      if (r.course_id !== Number(courseId) || r.moderation_status !== 'approved') return false;
      const u = state.users.find((usr) => usr.id === r.user_id);
      return Boolean(u && !u.deleted_at);
    });
    const total = validApproved.length;
    const sum = validApproved.reduce((acc, r) => acc + Number(r.rating), 0);
    course.rating_count = total;
    course.rating_avg = total > 0 ? Number((sum / total).toFixed(2)) : 0;
  }

  function formatCourseSqlRow(c, userId = null) {
    const isWishlisted = userId
      ? state.wishlists.some((w) => w.user_id === Number(userId) && w.course_id === c.id)
      : false;
    const isEnrolled = userId
      ? state.course_enrollments.some(
          (e) =>
            e.user_id === Number(userId) &&
            e.course_id === c.id &&
            ['active', 'completed'].includes(e.enrollment_status)
        )
      : false;
    return {
      ...c,
      cat_id: c.category_id,
      cat_name: c.category_name,
      cat_slug: c.category_slug,
      cat_status: 'active',
      sub_id: c.subcategory_id,
      sub_name: c.subcategory_name,
      sub_slug: c.subcategory_slug,
      sub_status: 'active',
      ins_id: c.instructor_id,
      ins_name: c.instructor_name,
      ins_photo_url: c.instructor_photo_url,
      is_wishlisted: isWishlisted ? 1 : 0,
      is_enrolled: isEnrolled ? 1 : 0,
      has_demo_request: 0,
      next_batch_start: null,
      total_seats_available: null,
    };
  }

  async function executeQuery(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized.includes('information_schema.')) {
      return [[]];
    }

    // Auth lookups
    if (normalized.startsWith('SELECT id, role, status FROM users WHERE id = ?')) {
      const u = state.users.find((usr) => usr.id === Number(params[0]) && !usr.deleted_at);
      return [u ? [u] : []];
    }

    // Subcategory & instructor lookups for course validation
    if (normalized.includes('FROM subcategories') && normalized.includes('WHERE')) {
      const sub = state.subcategories.find((s) => s.id === Number(params[0]) && !s.deleted_at);
      return [sub ? [sub] : []];
    }

    if (normalized.includes('FROM categories') && normalized.includes('WHERE')) {
      return [[]];
    }

    // Wishlist lookups & mutations
    if (normalized.includes('FROM courses WHERE id = ? AND deleted_at IS NULL')) {
      const c = state.courses.find((course) => course.id === Number(params[0]) && !course.deleted_at);
      return [c ? [c] : []];
    }

    if (normalized.startsWith('SELECT id FROM wishlists WHERE user_id = ? AND course_id = ?')) {
      const existing = state.wishlists.filter(
        (w) => w.user_id === Number(params[0]) && w.course_id === Number(params[1])
      );
      return [existing];
    }

    if (normalized.startsWith('INSERT INTO wishlists')) {
      const userId = Number(params[0]);
      const courseId = Number(params[1]);
      const row = {
        id: state.nextWishlistId++,
        user_id: userId,
        course_id: courseId,
        created_at: new Date(),
        updated_at: new Date(),
      };
      state.wishlists.push(row);
      return [{ insertId: row.id }];
    }

    if (normalized.startsWith('DELETE FROM wishlists WHERE user_id = ? AND course_id = ?')) {
      const before = state.wishlists.length;
      state.wishlists = state.wishlists.filter(
        (w) => !(w.user_id === Number(params[0]) && w.course_id === Number(params[1]))
      );
      return [{ affectedRows: before - state.wishlists.length }];
    }

    if (normalized.startsWith('UPDATE courses SET wishlist_count = wishlist_count + 1')) {
      const c = state.courses.find((course) => course.id === Number(params[0]));
      if (c) c.wishlist_count = Number(c.wishlist_count || 0) + 1;
      return [{ affectedRows: c ? 1 : 0 }];
    }

    if (normalized.startsWith('UPDATE courses SET wishlist_count = GREATEST(wishlist_count - 1, 0)')) {
      const c = state.courses.find((course) => course.id === Number(params[0]));
      if (c) c.wishlist_count = Math.max(0, Number(c.wishlist_count || 0) - 1);
      return [{ affectedRows: c ? 1 : 0 }];
    }

    if (normalized.includes('SELECT course_id FROM wishlists WHERE user_id = ? AND course_id IN')) {
      const userId = Number(params[0]);
      const courseIds = params.slice(1).map(Number);
      const matches = state.wishlists
        .filter((w) => w.user_id === userId && courseIds.includes(w.course_id))
        .map((w) => ({ course_id: w.course_id }));
      return [matches];
    }

    if (normalized.startsWith('SELECT COUNT(*) AS total FROM wishlists w JOIN courses co ON co.id = w.course_id')) {
      const userId = Number(params[0]);
      const total = state.wishlists.filter((w) => {
        const c = state.courses.find((course) => course.id === w.course_id);
        return w.user_id === userId && c && !c.deleted_at;
      }).length;
      return [[{ total }]];
    }

    if (normalized.includes('FROM wishlists w JOIN courses co ON co.id = w.course_id')) {
      const userId = Number(params[0]);
      const limit = Number(params[1] || 12);
      const offset = Number(params[2] || 0);
      const items = state.wishlists
        .filter((w) => w.user_id === userId)
        .map((w) => {
          const c = state.courses.find((course) => course.id === w.course_id);
          if (!c || c.deleted_at) return null;
          return {
            ...c,
            instructor_photo: c.instructor_photo_url,
            wishlisted_at: w.created_at,
          };
        })
        .filter(Boolean)
        .slice(offset, offset + limit);
      return [items];
    }

    // Batch / single active offers
    if (normalized.includes('FROM course_offers')) {
      if (normalized.includes('course_id IN')) {
        const ids = params.map(Number);
        const rows = state.course_offers.filter((o) => o.is_active === 1 && ids.includes(o.course_id));
        return [rows];
      }
      const courseId = Number(params[0]);
      const rows = state.course_offers.filter((o) => o.course_id === courseId && o.is_active === 1);
      return [rows];
    }

    // Search catalog
    if (normalized.includes('FROM courses co') && normalized.includes('relevance_score')) {
      const hasUserParam = normalized.includes('w.user_id = ?');
      const userId = hasUserParam ? Number(params[0]) : null;
      const searchStr = String(
        params.find((p) => typeof p === 'string' && p.includes('%')) || ''
      )
        .replace(/%/g, '')
        .toLowerCase();
      const matches = state.courses
        .filter(
          (c) =>
            c.status === 'published' &&
            !c.deleted_at &&
            (!searchStr ||
              c.course_name.toLowerCase().includes(searchStr) ||
              c.short_description.toLowerCase().includes(searchStr))
        )
        .map((c) => formatCourseSqlRow(c, userId));
      return [matches];
    }

    // Course slug history & detail
    if (normalized.includes('FROM course_slug_history')) {
      return [[]];
    }

    if (normalized.includes('FROM courses co') && normalized.includes('WHERE co.slug = ?')) {
      const hasUserParam = normalized.includes('w.user_id = ?');
      const userId = hasUserParam ? Number(params[0]) : null;
      const slug = params[params.length - 1];
      const c = state.courses.find((course) => course.slug === slug && course.status === 'published' && !course.deleted_at);
      return [c ? [formatCourseSqlRow(c, userId)] : []];
    }

    // Discovery / courses count
    if (normalized.startsWith('SELECT COUNT(*) AS total FROM courses co')) {
      const published = state.courses.filter((c) => c.status === 'published' && !c.deleted_at);
      return [[{ total: published.length }]];
    }

    // Published courses list & discovery courses
    if (normalized.includes('FROM courses co') && normalized.includes("co.status = 'published'")) {
      const hasUserParam = normalized.includes('w.user_id = ?');
      const userId = hasUserParam ? Number(params[0]) : null;
      const published = state.courses
        .filter((c) => c.status === 'published' && !c.deleted_at)
        .map((c) => formatCourseSqlRow(c, userId));
      return [published];
    }

    // Admin course queries & updates
    if (normalized.includes('FROM courses co') && normalized.includes('WHERE co.id = ? AND co.deleted_at IS NULL')) {
      const c = state.courses.find((course) => course.id === Number(params[0]) && !course.deleted_at);
      return [c ? [c] : []];
    }

    if (normalized.includes('FROM courses WHERE course_code = ?')) {
      return [[]];
    }
    if (normalized.includes('FROM courses WHERE slug = ?')) {
      return [[]];
    }

    if (normalized.startsWith('INSERT INTO courses ')) {
      const nextId = Math.max(100, ...state.courses.map((c) => c.id)) + 1;
      const newCourse = {
        id: nextId,
        course_code: params[0],
        course_name: params[1],
        slug: params[2],
        short_description: params[3],
        description: params[4],
        category_id: Number(params[5]),
        subcategory_id: Number(params[6]),
        instructor_id: params[7],
        course_level: params[8],
        language: params[9],
        mode: params[10],
        duration_hours: Number(params[11]),
        price: Number(params[21]),
        offer_price: params[22] !== null ? Number(params[22]) : null,
        currency: params[23],
        is_free: Number(params[26]),
        status: 'draft',
        whatsapp_contact_id: params[33],
        whatsapp_enabled: Number(params[34]),
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      state.courses.push(newCourse);
      return [{ insertId: nextId }];
    }

    if (normalized.startsWith('UPDATE courses SET ') && normalized.includes('WHERE id = ?')) {
      const courseId = Number(params[params.length - 1]);
      const c = state.courses.find((course) => course.id === courseId);
      if (c) {
        const setMatch = normalized.match(/^UPDATE courses SET (.+?) WHERE id = \?/);
        if (setMatch) {
          const cols = setMatch[1].split(',').map((s) => s.split('=')[0].trim());
          cols.forEach((col, idx) => {
            if (col === 'is_free') c[col] = params[idx] ? 1 : 0;
            else c[col] = params[idx];
          });
        }
      }
      return [{ affectedRows: c ? 1 : 0 }];
    }

    // Course detail secondary tables
    if (
      normalized.includes('FROM course_tags') ||
      normalized.includes('FROM course_points') ||
      normalized.includes('FROM course_faqs') ||
      normalized.includes('FROM course_testimonials') ||
      normalized.includes('FROM course_modules') ||
      normalized.includes('FROM course_lessons') ||
      normalized.includes('FROM course_batches') ||
      normalized.includes('FROM course_installment_plans') ||
      normalized.includes('FROM whatsapp_contacts')
    ) {
      return [[]];
    }

    // Enrollment check for review eligibility
    if (normalized.includes('FROM course_enrollments') && normalized.includes('WHERE user_id = ? AND course_id = ?')) {
      const userId = Number(params[0]);
      const courseId = Number(params[1]);
      const match = state.course_enrollments.find(
        (e) =>
          e.user_id === userId &&
          e.course_id === courseId &&
          ['active', 'completed'].includes(e.enrollment_status)
      );
      return [match ? [match] : []];
    }

    // course_reviews queries
    if (normalized.startsWith('SELECT id, user_id, course_id, rating, title, text, moderation_status, is_verified_enrollment, created_at FROM course_reviews WHERE user_id = ? AND course_id = ?')) {
      const existing = state.course_reviews.filter(
        (r) => r.user_id === Number(params[0]) && r.course_id === Number(params[1])
      );
      return [existing];
    }

    if (normalized.startsWith('SELECT id, user_id, course_id, rating, title, text, moderation_status, is_verified_enrollment, created_at, updated_at FROM course_reviews WHERE id = ?')) {
      const r = state.course_reviews.find((rev) => rev.id === Number(params[0]));
      return [r ? [r] : []];
    }

    if (normalized.startsWith('INSERT INTO course_reviews')) {
      const [userId, courseId, rating, title, text, isVerified] = params;
      const dup = state.course_reviews.find((r) => r.user_id === Number(userId) && r.course_id === Number(courseId));
      if (dup) {
        const err = new Error('Duplicate entry');
        err.code = 'ER_DUP_ENTRY';
        err.errno = 1062;
        throw err;
      }
      const row = {
        id: state.nextReviewId++,
        user_id: Number(userId),
        course_id: Number(courseId),
        rating: Number(rating),
        title,
        text,
        is_verified_enrollment: isVerified ? 1 : 0,
        moderation_status: 'pending',
        created_at: new Date(),
        updated_at: new Date(),
      };
      state.course_reviews.push(row);
      return [{ insertId: row.id }];
    }

    if (normalized.startsWith('UPDATE course_reviews SET moderation_status = ?, updated_at = NOW() WHERE id = ?')) {
      const [status, reviewId] = params;
      const r = state.course_reviews.find((rev) => rev.id === Number(reviewId));
      if (!r) return [{ affectedRows: 0 }];
      r.moderation_status = status;
      r.updated_at = new Date();
      return [{ affectedRows: 1 }];
    }

    if (normalized.startsWith("UPDATE course_reviews SET moderation_status = 'pending'")) {
      const reviewId = Number(params[params.length - 1]);
      const r = state.course_reviews.find((rev) => rev.id === reviewId);
      if (r) {
        r.moderation_status = 'pending';
        r.updated_at = new Date();
      }
      return [{ affectedRows: r ? 1 : 0 }];
    }

    if (normalized.startsWith('SELECT id FROM courses WHERE id = ? FOR UPDATE')) {
      const c = state.courses.find((course) => course.id === Number(params[0]));
      return [c ? [{ id: c.id }] : []];
    }

    if (normalized.includes('FROM course_reviews cr JOIN users u ON u.id = cr.user_id') && normalized.includes('AS avg_rating')) {
      const courseId = Number(params[0]);
      const approved = state.course_reviews.filter((r) => {
        if (r.course_id !== courseId || r.moderation_status !== 'approved') return false;
        const u = state.users.find((usr) => usr.id === r.user_id);
        return Boolean(u && !u.deleted_at);
      });
      const total = approved.length;
      const sum = approved.reduce((acc, r) => acc + r.rating, 0);
      const avg = total > 0 ? Number((sum / total).toFixed(2)) : 0;
      if (normalized.includes('star_5')) {
        return [[{
          total,
          avg_rating: avg,
          star_5: approved.filter((r) => r.rating === 5).length,
          star_4: approved.filter((r) => r.rating === 4).length,
          star_3: approved.filter((r) => r.rating === 3).length,
          star_2: approved.filter((r) => r.rating === 2).length,
          star_1: approved.filter((r) => r.rating === 1).length,
        }]];
      }
      return [[{ avg_rating: avg, total_count: total }]];
    }

    if (normalized.startsWith('UPDATE courses SET rating_avg = ?, rating_count = ? WHERE id = ?')) {
      const [avg, total, courseId] = params;
      const c = state.courses.find((course) => course.id === Number(courseId));
      if (c) {
        c.rating_avg = Number(avg);
        c.rating_count = Number(total);
      }
      return [{ affectedRows: c ? 1 : 0 }];
    }

    if (normalized.includes('FROM course_reviews cr JOIN users u ON u.id = cr.user_id') && normalized.includes('LIMIT ? OFFSET ?')) {
      const courseId = Number(params[0]);
      const limit = Number(params[1] || 10);
      const offset = Number(params[2] || 0);
      const rows = state.course_reviews
        .filter((r) => r.course_id === courseId && r.moderation_status === 'approved')
        .map((r) => {
          const u = state.users.find((usr) => usr.id === r.user_id);
          if (!u || u.deleted_at) return null;
          return {
            ...r,
            user_name: u.name,
            avatar_url: u.avatar_url,
          };
        })
        .filter(Boolean);

      if (normalized.includes('ORDER BY cr.rating DESC')) {
        rows.sort((a, b) => b.rating - a.rating || b.id - a.id);
      } else if (normalized.includes('ORDER BY cr.rating ASC')) {
        rows.sort((a, b) => a.rating - b.rating || b.id - a.id);
      } else {
        rows.sort((a, b) => b.id - a.id);
      }

      return [rows.slice(offset, offset + limit)];
    }

    if (normalized.includes('FROM course_reviews cr JOIN courses co ON co.id = cr.course_id WHERE cr.user_id = ?')) {
      const userId = Number(params[0]);
      const rows = state.course_reviews
        .filter((r) => r.user_id === userId)
        .map((r) => {
          const c = state.courses.find((course) => course.id === r.course_id);
          if (!c || c.deleted_at) return null;
          return {
            ...r,
            course_name: c.course_name,
            course_slug: c.slug,
            course_thumbnail_url: c.thumbnail_url,
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.id - a.id);
      return [rows];
    }

    return [[]];
  }

  const mockConnection = {
    query: executeQuery,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };

  return {
    state,
    recomputeCourseRating,
    pool: {
      query: executeQuery,
      getConnection: async () => mockConnection,
    },
  };
}

describe('Public Course Likes, Pricing & Ratings/Reviews Integration Suite', () => {
  let mockContext;
  let studentToken;
  let completedStudentToken;
  let unenrolledStudentToken;
  let adminToken;

  beforeEach(() => {
    mockContext = createStatefulMockPool();
    setMockPool(mockContext.pool);
    studentToken = generateAccessToken({ id: 101, role: 'student' });
    completedStudentToken = generateAccessToken({ id: 102, role: 'student' });
    unenrolledStudentToken = generateAccessToken({ id: 103, role: 'student' });
    adminToken = generateAccessToken({ id: 900, role: 'super_admin' });
  });

  after(() => {
    setMockPool(null);
  });

  it('WISHLIST: enforces auth, rejects draft courses, supports idempotent like/unlike, isolates accounts, and persists across catalog, detail, search & popular APIs', async () => {
    const guestRes = await request(app).post('/api/courses/1/wishlist');
    assert.equal(guestRes.status, 401);

    const draftRes = await request(app)
      .post('/api/courses/5/wishlist')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(draftRes.status, 400);

    const addRes1 = await request(app)
      .post('/api/courses/1/wishlist')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(addRes1.status, 201);
    assert.equal(addRes1.body.data.wishlisted, true);
    assert.equal(addRes1.body.data.already_wishlisted, false);
    assert.equal(mockContext.state.courses[0].wishlist_count, 1);

    const addRes2 = await request(app)
      .post('/api/courses/1/wishlist')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(addRes2.status, 200);
    assert.equal(addRes2.body.data.already_wishlisted, true);
    assert.equal(mockContext.state.courses[0].wishlist_count, 1);

    const myWishlist = await request(app)
      .get('/api/me/wishlist?page=1&limit=12')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(myWishlist.status, 200);
    assert.ok(Array.isArray(myWishlist.body.data));
    assert.equal(myWishlist.body.data.length, 1);
    assert.equal(myWishlist.body.data[0].id, 1);
    assert.equal(myWishlist.body.data[0].is_wishlisted, true);
    assert.equal(myWishlist.body.pagination.total, 1);

    const listRes = await request(app)
      .get('/api/courses')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(listRes.status, 200);
    const listedCourse1 = listRes.body.data.find((c) => c.id === 1);
    assert.equal(listedCourse1.is_wishlisted, true);
    assert.equal(listedCourse1.user_state.wishlisted, true);

    const detailRes = await request(app)
      .get('/api/courses/backend-architecture-mastery')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.user_state.wishlisted, true);
    assert.equal(detailRes.body.data.user_state.is_wishlisted, true);

    const searchRes = await request(app)
      .get('/api/search?q=Architecture')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.courses[0].is_wishlisted, true);

    const popularRes = await request(app)
      .get('/api/courses/popular')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(popularRes.status, 200);
    assert.equal(popularRes.body.data.find((c) => c.id === 1).is_wishlisted, true);

    // Account isolation check
    const otherListRes = await request(app)
      .get('/api/courses')
      .set('Authorization', `Bearer ${completedStudentToken}`);
    assert.equal(otherListRes.body.data.find((c) => c.id === 1).is_wishlisted, false);

    const otherWishlist = await request(app)
      .get('/api/me/wishlist')
      .set('Authorization', `Bearer ${completedStudentToken}`);
    assert.equal(otherWishlist.body.data.length, 0);

    // Unlike clears wishlist count & state
    const removeRes = await request(app)
      .delete('/api/courses/1/wishlist')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(removeRes.status, 200);
    assert.equal(removeRes.body.data.wishlisted, false);
    assert.equal(mockContext.state.courses[0].wishlist_count, 0);

    const afterRemoveList = await request(app)
      .get('/api/courses')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(afterRemoveList.body.data.find((c) => c.id === 1).is_wishlisted, false);
  });

  it('PRICING & SOFT-DELETE: distinguishes Free, Paid, Discounted, Active Offer, and Invalid pricing across catalog/search/discovery, rejects paid 0-price create, and excludes soft-deleted courses', async () => {
    const invalidUnit = normalizeCoursePricing({ price: null, offer_price: null, is_free: false, courseId: 99 });
    assert.equal(invalidUnit.pricing_status, 'invalid');
    assert.equal(invalidUnit.is_free, false);
    assert.equal(invalidUnit.price, null);

    const listRes = await request(app).get('/api/courses');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.some((c) => c.id === 7), false);

    const paid = listRes.body.data.find((c) => c.id === 1);
    const free = listRes.body.data.find((c) => c.id === 2);
    const discounted = listRes.body.data.find((c) => c.id === 3);
    const invalid = listRes.body.data.find((c) => c.id === 4);
    const activeOfferCourse = listRes.body.data.find((c) => c.id === 6);

    assert.equal(paid.is_free, false);
    assert.equal(paid.price, 19999);
    assert.equal(paid.offer_price, null);
    assert.equal(paid.pricing_status, 'paid');

    assert.equal(free.is_free, true);
    assert.equal(free.price, 0);
    assert.equal(free.pricing_status, 'free');

    assert.equal(discounted.is_free, false);
    assert.equal(discounted.price, 29999);
    assert.equal(discounted.offer_price, 14999);
    assert.equal(discounted.has_offer, true);
    assert.equal(discounted.discount_percentage, 50);
    assert.equal(discounted.pricing_status, 'discounted');

    assert.equal(invalid.is_free, false);
    assert.equal(invalid.price, null);
    assert.equal(invalid.pricing_status, 'invalid');

    // Active course_offers parity between listing, discovery, and detail
    assert.equal(activeOfferCourse.price, 10000);
    assert.equal(activeOfferCourse.offer_price, 8000);
    assert.equal(activeOfferCourse.discount_percentage, 20);

    const popularRes = await request(app).get('/api/courses/popular');
    assert.equal(popularRes.status, 200);
    assert.equal(popularRes.body.data.some((c) => c.id === 7), false);
    const popOffer = popularRes.body.data.find((c) => c.id === 6);
    assert.equal(popOffer.offer_price, 8000);

    const searchRes = await request(app).get('/api/search?q=Mastery');
    assert.equal(searchRes.status, 200);
    const searchedPaid = searchRes.body.data.courses.find((c) => c.id === 1);
    assert.equal(searchedPaid.price, 19999);
    assert.equal(searchedPaid.is_free, false);
    assert.equal(searchedPaid.pricing_status, 'paid');

    // Admin validation blocks creating paid course with price: 0 and blocks update with offer_price > price
    const badPaidCreate = await request(app)
      .post('/api/admin/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        course_code: 'CRS-BAD-0',
        course_name: 'Bad Zero Paid Course',
        short_description: 'Should fail validation',
        description: 'Paid course cannot have zero price',
        subcategory_id: 20,
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 5,
        price: 0,
        is_free: false,
      });
    assert.equal(badPaidCreate.status, 400);

    const badOfferUpdate = await request(app)
      .patch('/api/admin/courses/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ offer_price: 25000 });
    assert.equal(badOfferUpdate.status, 400);
  });

  it('REVIEWS & RATINGS: recognizes active & completed students, rejects unenrolled/invalid/duplicate, excludes pending until approved, returns /api/me/reviews with thumbnails, sorts/paginates, and prevents PII leaks', async () => {
    const guestReview = await request(app)
      .post('/api/courses/1/reviews')
      .send({ rating: 5, title: 'Great', text: 'Loved it' });
    assert.equal(guestReview.status, 401);

    const unenrolledRes = await request(app)
      .post('/api/courses/1/reviews')
      .set('Authorization', `Bearer ${unenrolledStudentToken}`)
      .send({ rating: 5, title: 'Unauthorized', text: 'Not enrolled' });
    assert.equal(unenrolledRes.status, 403);

    const badRating = await request(app)
      .post('/api/courses/1/reviews')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rating: 6, title: 'Bad rating' });
    assert.equal(badRating.status, 400);

    // Completed student recognized as enrolled on course detail too
    const completedDetail = await request(app)
      .get('/api/courses/backend-architecture-mastery')
      .set('Authorization', `Bearer ${completedStudentToken}`);
    assert.equal(completedDetail.status, 200);
    assert.equal(completedDetail.body.data.user_state.is_enrolled, true);
    assert.equal(completedDetail.body.data.user_state.enrolled, true);

    const sub1 = await request(app)
      .post('/api/courses/1/reviews')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rating: 5, title: 'Outstanding depth', text: 'Worth every module.' });
    assert.equal(sub1.status, 201);
    assert.equal(sub1.body.data.moderation_status, 'pending');

    const dupRes = await request(app)
      .post('/api/courses/1/reviews')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rating: 4, title: 'Duplicate' });
    assert.equal(dupRes.status, 409);

    const pubBefore = await request(app).get('/api/courses/1/reviews');
    assert.equal(pubBefore.status, 200);
    assert.equal(pubBefore.body.data.length, 0);
    assert.equal(pubBefore.body.summary.total_reviews, 0);
    assert.equal(pubBefore.body.summary.average_rating, 0);

    const myRevBefore = await request(app)
      .get('/api/me/reviews')
      .set('Authorization', `Bearer ${studentToken}`);
    assert.equal(myRevBefore.status, 200);
    assert.equal(myRevBefore.body.data.reviews.length, 1);
    assert.equal(myRevBefore.body.data.reviews[0].moderation_status, 'pending');
    assert.equal(myRevBefore.body.data.reviews[0].thumbnail_url, 'https://cdn.example.com/c1.jpg');

    const sub2 = await request(app)
      .post('/api/courses/1/reviews')
      .set('Authorization', `Bearer ${completedStudentToken}`)
      .send({ rating: 4, title: 'Very good', text: 'Clear examples.' });
    assert.equal(sub2.status, 201);

    const mod1 = await request(app)
      .patch(`/api/admin/reviews/${sub1.body.data.id}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ moderation_status: 'approved' });
    assert.equal(mod1.status, 200);

    const mod2 = await request(app)
      .patch(`/api/admin/reviews/${sub2.body.data.id}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ moderation_status: 'approved' });
    assert.equal(mod2.status, 200);

    const pubHigh = await request(app).get('/api/courses/1/reviews?sort=rating_high&page=1&limit=1');
    assert.equal(pubHigh.status, 200);
    assert.equal(pubHigh.body.data.length, 1);
    assert.equal(pubHigh.body.data[0].rating, 5);
    assert.equal(pubHigh.body.data[0].is_verified_enrollment, true);
    assert.equal(pubHigh.body.data[0].email, undefined);
    assert.equal(pubHigh.body.data[0].phone, undefined);
    assert.equal(pubHigh.body.summary.average_rating, 4.5);
    assert.equal(pubHigh.body.summary.total_reviews, 2);
    assert.equal(pubHigh.body.summary.breakdown[5], 1);
    assert.equal(pubHigh.body.summary.breakdown[4], 1);
    assert.equal(pubHigh.body.pagination.total_pages, 2);

    const pubLowPage1 = await request(app).get('/api/courses/1/reviews?sort=rating_low&page=1&limit=1');
    assert.equal(pubLowPage1.status, 200);
    assert.equal(pubLowPage1.body.data[0].rating, 4);

    // Editing approved review resets status to pending and recalculates rating
    const editRes = await request(app)
      .patch(`/api/me/reviews/${sub2.body.data.id}`)
      .set('Authorization', `Bearer ${completedStudentToken}`)
      .send({ rating: 5, text: 'Updated after completing capstone' });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.data.moderation_status, 'pending');

    const listAfterEdit = await request(app).get('/api/courses');
    const c1AfterEdit = listAfterEdit.body.data.find((c) => c.id === 1);
    assert.equal(c1AfterEdit.rating_avg, 5);
    assert.equal(c1AfterEdit.rating_count, 1);
  });

  it('ADMIN VALIDATION: partial PATCH updates succeed without price while preserving strict create & invalid-price guards', async () => {
    // 1. Create free course (price: 0, is_free: true) -> 201
    const freeCreate = await request(app)
      .post('/api/admin/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        course_code: 'CRS-FREE-CREATE',
        course_name: 'Free Workshop Course',
        short_description: 'Free course test',
        description: 'Valid free course creation payload.',
        subcategory_id: 20,
        course_level: 'beginner',
        language: 'English',
        mode: 'online',
        duration_hours: 4,
        price: 0,
        is_free: true,
      });
    assert.equal(freeCreate.status, 201);
    assert.equal(Number(freeCreate.body.data.price), 0);
    assert.equal(Boolean(freeCreate.body.data.is_free), true);

    // 2. Create paid course with valid positive price -> 201
    const paidCreate = await request(app)
      .post('/api/admin/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        course_code: 'CRS-PAID-CREATE',
        course_name: 'Paid Workshop Course',
        short_description: 'Paid course test',
        description: 'Valid paid course creation payload.',
        subcategory_id: 20,
        course_level: 'intermediate',
        language: 'English',
        mode: 'online',
        duration_hours: 10,
        price: 4999,
        is_free: false,
      });
    assert.equal(paidCreate.status, 201);
    assert.equal(Number(paidCreate.body.data.price), 4999);
    assert.equal(Boolean(paidCreate.body.data.is_free), false);

    // 3. PATCH containing only slug -> 200
    const slugPatch = await request(app)
      .patch('/api/admin/courses/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ slug: 'backend-architecture-mastery-v2' });
    assert.equal(slugPatch.status, 200);
    assert.equal(slugPatch.body.data.slug, 'backend-architecture-mastery-v2');

    // 4. PATCH containing only WhatsApp-related fields -> 200
    const waPatch = await request(app)
      .patch('/api/admin/courses/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ whatsapp_enabled: false, whatsapp_contact_id: null });
    assert.equal(waPatch.status, 200);

    // 5. PATCH containing valid positive price -> 200
    const validPricePatch = await request(app)
      .patch('/api/admin/courses/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 21999 });
    assert.equal(validPricePatch.status, 200);
    assert.equal(Number(validPricePatch.body.data.price), 21999);

    // 6. PATCH containing price: 0 (without is_free: true) -> 400
    const zeroPricePatch = await request(app)
      .patch('/api/admin/courses/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 0 });
    assert.equal(zeroPricePatch.status, 400);

    // 7. PATCH containing negative price -> 400
    const negPricePatch = await request(app)
      .patch('/api/admin/courses/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: -100 });
    assert.equal(negPricePatch.status, 400);

    // 8. PATCH changing is_free=false without supplying price on a free course (price=0) -> 400
    const freeToPaidWithoutPrice = await request(app)
      .patch('/api/admin/courses/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_free: false });
    assert.equal(freeToPaidWithoutPrice.status, 400);

    // 9. PATCH changing both is_free=false and valid price -> 200
    const freeToPaidWithPrice = await request(app)
      .patch('/api/admin/courses/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_free: false, price: 2999 });
    assert.equal(freeToPaidWithPrice.status, 200);
    assert.equal(Number(freeToPaidWithPrice.body.data.price), 2999);
    assert.equal(Boolean(freeToPaidWithPrice.body.data.is_free), false);

    // 10. PATCH changing is_free=true without price on a paid course -> 200 (zeros price)
    const paidToFree = await request(app)
      .patch('/api/admin/courses/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_free: true });
    assert.equal(paidToFree.status, 200);
    assert.equal(Number(paidToFree.body.data.price), 0);
    assert.equal(Boolean(paidToFree.body.data.is_free), true);
  });
});
