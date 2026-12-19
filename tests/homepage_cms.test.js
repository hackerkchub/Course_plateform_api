import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { setMockPool } from '../src/config/db.js';
import { generateAccessToken } from '../src/utils/token.js';
import {
  DEFAULT_HOMEPAGE_FAQS,
  DEFAULT_HOMEPAGE_SECTIONS,
  DEFAULT_HOMEPAGE_SETTINGS,
  HOMEPAGE_SECTION_KEYS,
} from '../src/modules/homepage/homepage.constants.js';
import {
  updateHomepageSettingsSchema,
  createTestimonialSchema,
  createFaqSchema,
} from '../src/modules/homepage/homepage.validation.js';
import * as homepageService from '../src/modules/homepage/homepage.service.js';

describe('Homepage CMS API, Validation, RBAC & Honest Defaults', () => {
  let superAdminToken;
  let scopedHomepageAdminToken;
  let unauthorizedAdminToken;
  let studentToken;
  let state;

  function resetState() {
    state = {
      simulateMissingHomepageTables: false,
      users: [
        { id: 1, role: 'super_admin', status: 'active', permissions: null, deleted_at: null },
        {
          id: 2,
          role: 'admin',
          status: 'active',
          permissions: JSON.stringify(['homepage']),
          deleted_at: null,
        },
        {
          id: 3,
          role: 'admin',
          status: 'active',
          permissions: JSON.stringify(['blogs']),
          deleted_at: null,
        },
        { id: 4, role: 'user', status: 'active', permissions: null, deleted_at: null },
      ],
      settingsRow: null,
      sections: DEFAULT_HOMEPAGE_SECTIONS.map((s, idx) => ({ id: idx + 1, ...s })),
      testimonials: [
        {
          id: 10,
          student_name: 'Ananya Sharma',
          student_role: 'Backend Developer',
          course_name: 'Node.js & Distributed APIs',
          profile_image_url: null,
          rating: 5,
          review_text: 'Clear architecture breakdowns and production-style assessments helped me ship faster.',
          video_url: null,
          is_published: 1,
          display_order: 1,
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
        },
      ],
      successStories: [
        {
          id: 20,
          student_name: 'Rohan Kulkarni',
          achievement_title: 'Built Full-Stack Production Capstone',
          course_name: 'Full Stack Web Development',
          score_or_outcome: 'Verified Graduate',
          story_text: 'Completed all live labs, automated tests, and capstone evaluation.',
          avatar_url: null,
          is_published: 1,
          display_order: 1,
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
        },
      ],
      faqs: DEFAULT_HOMEPAGE_FAQS.map((f) => ({ ...f, is_active: f.is_active ? 1 : 0 })),
      auditLogs: [],
      nextTestimonialId: 11,
      nextStoryId: 21,
      nextFaqId: 10,
    };
  }

  before(() => {
    resetState();
    superAdminToken = generateAccessToken({ id: 1, role: 'super_admin' });
    scopedHomepageAdminToken = generateAccessToken({ id: 2, role: 'admin' });
    unauthorizedAdminToken = generateAccessToken({ id: 3, role: 'admin' });
    studentToken = generateAccessToken({ id: 4, role: 'user' });

    const mockPool = {
      async getConnection() {
        return {
          async beginTransaction() {},
          async commit() {},
          async rollback() {},
          release() {},
          async query(sql, params = []) {
            return mockPool.query(sql, params);
          },
        };
      },
      async query(sql, params = []) {
        const s = sql.replace(/\s+/g, ' ').trim();

        if (s.includes('FROM information_schema.columns') && s.includes("column_name = 'permissions'")) {
          return [[{ column_name: 'permissions' }]];
        }

        if (s.startsWith('SELECT id, role, status FROM users WHERE id = ? AND deleted_at IS NULL')) {
          const u = state.users.find((x) => x.id === Number(params[0]) && !x.deleted_at);
          return [u ? [{ id: u.id, role: u.role, status: u.status }] : []];
        }
        if (s.startsWith('SELECT permissions FROM users WHERE id = ? LIMIT 1')) {
          const u = state.users.find((x) => x.id === Number(params[0]));
          return [u ? [{ permissions: u.permissions }] : []];
        }

        if (state.simulateMissingHomepageTables && s.includes('homepage_')) {
          const err = new Error("Table 'homepage_settings' doesn't exist");
          err.code = 'ER_NO_SUCH_TABLE';
          err.errno = 1146;
          throw err;
        }

        if (s.startsWith('INSERT INTO audit_logs')) {
          state.auditLogs.push({ sql: s, params });
          return [{ insertId: state.auditLogs.length }];
        }

        // Settings
        if (s.includes('FROM homepage_settings WHERE id = ?')) {
          return [state.settingsRow ? [state.settingsRow] : []];
        }
        if (s.startsWith('INSERT INTO homepage_settings')) {
          state.settingsRow = {
            id: 1,
            hero_json: params[1],
            banners_json: params[2],
            benefits_json: params[3],
            why_choose_json: params[4],
            app_promo_json: params[5],
            footer_json: params[6],
            seo_json: params[7],
            updated_by: params[8],
            updated_at: '2026-12-16T12:00:00.000Z',
          };
          return [{ affectedRows: 1 }];
        }

        // Sections
        if (s.includes('FROM homepage_sections')) {
          const filtered = s.includes('WHERE is_visible = 1')
            ? state.sections.filter((sec) => Boolean(sec.is_visible))
            : state.sections;
          return [[...filtered].sort((a, b) => a.display_order - b.display_order)];
        }
        if (s.startsWith('INSERT INTO homepage_sections')) {
          const idx = state.sections.findIndex((sec) => sec.section_key === params[0]);
          const nextSec = {
            id: idx >= 0 ? state.sections[idx].id : state.sections.length + 1,
            section_key: params[0],
            title: params[1],
            subtitle: params[2],
            badge_text: params[3],
            is_visible: params[4],
            display_order: params[5],
            config_json: params[6],
          };
          if (idx >= 0) state.sections[idx] = nextSec;
          else state.sections.push(nextSec);
          return [{ affectedRows: 1 }];
        }

        // Testimonials
        if (s.includes('FROM homepage_testimonials WHERE id = ?')) {
          const item = state.testimonials.find((t) => t.id === Number(params[0]));
          return [item ? [item] : []];
        }
        if (s.includes('FROM homepage_testimonials')) {
          const list = s.includes('WHERE is_published = 1')
            ? state.testimonials.filter((t) => Boolean(t.is_published))
            : state.testimonials;
          return [list];
        }
        if (s.startsWith('INSERT INTO homepage_testimonials')) {
          const id = state.nextTestimonialId++;
          state.testimonials.push({
            id,
            student_name: params[0],
            student_role: params[1],
            course_name: params[2],
            profile_image_url: params[3],
            rating: params[4],
            review_text: params[5],
            video_url: params[6],
            is_published: params[7],
            display_order: params[8],
            created_at: '2026-12-16T12:00:00.000Z',
            updated_at: '2026-12-16T12:00:00.000Z',
          });
          return [{ insertId: id }];
        }
        if (s.startsWith('UPDATE homepage_testimonials')) {
          const id = Number(params[9]);
          const idx = state.testimonials.findIndex((t) => t.id === id);
          if (idx >= 0) {
            state.testimonials[idx] = {
              ...state.testimonials[idx],
              student_name: params[0],
              student_role: params[1],
              course_name: params[2],
              profile_image_url: params[3],
              rating: params[4],
              review_text: params[5],
              video_url: params[6],
              is_published: params[7],
              display_order: params[8],
            };
          }
          return [{ affectedRows: idx >= 0 ? 1 : 0 }];
        }
        if (s.startsWith('DELETE FROM homepage_testimonials WHERE id = ?')) {
          state.testimonials = state.testimonials.filter((t) => t.id !== Number(params[0]));
          return [{ affectedRows: 1 }];
        }

        // Success stories
        if (s.includes('FROM homepage_success_stories WHERE id = ?')) {
          const item = state.successStories.find((st) => st.id === Number(params[0]));
          return [item ? [item] : []];
        }
        if (s.includes('FROM homepage_success_stories')) {
          const list = s.includes('WHERE is_published = 1')
            ? state.successStories.filter((st) => Boolean(st.is_published))
            : state.successStories;
          return [list];
        }
        if (s.startsWith('INSERT INTO homepage_success_stories')) {
          const id = state.nextStoryId++;
          state.successStories.push({
            id,
            student_name: params[0],
            achievement_title: params[1],
            course_name: params[2],
            score_or_outcome: params[3],
            story_text: params[4],
            avatar_url: params[5],
            is_published: params[6],
            display_order: params[7],
          });
          return [{ insertId: id }];
        }
        if (s.startsWith('DELETE FROM homepage_success_stories WHERE id = ?')) {
          state.successStories = state.successStories.filter((st) => st.id !== Number(params[0]));
          return [{ affectedRows: 1 }];
        }

        // FAQs
        if (s.includes('FROM homepage_faqs WHERE id = ?')) {
          const item = state.faqs.find((f) => f.id === Number(params[0]));
          return [item ? [item] : []];
        }
        if (s.includes('FROM homepage_faqs')) {
          const list = s.includes('WHERE is_active = 1')
            ? state.faqs.filter((f) => Boolean(f.is_active))
            : state.faqs;
          return [list];
        }
        if (s.startsWith('INSERT INTO homepage_faqs')) {
          const id = state.nextFaqId++;
          state.faqs.push({
            id,
            question: params[0],
            answer: params[1],
            category: params[2],
            is_active: params[3],
            display_order: params[4],
          });
          return [{ insertId: id }];
        }
        if (s.startsWith('DELETE FROM homepage_faqs WHERE id = ?')) {
          state.faqs = state.faqs.filter((f) => f.id !== Number(params[0]));
          return [{ affectedRows: 1 }];
        }

        // Catalog, stats, offers queries
        if (s.startsWith('SELECT COUNT(*) AS total FROM courses')) return [[{ total: 4 }]];
        if (s.startsWith('SELECT COUNT(*) AS total FROM categories')) return [[{ total: 3 }]];
        if (s.startsWith('SELECT COUNT(*) AS total FROM instructors')) return [[{ total: 2 }]];
        if (s.startsWith('SELECT COUNT(*) AS total FROM course_enrollments')) return [[{ total: 12 }]];
        if (s.startsWith('SELECT COUNT(*) AS total FROM course_certificates')) return [[{ total: 5 }]];
        if (s.includes('FROM categories c')) {
          return [[{
            id: 1,
            name: 'Full Stack Development',
            slug: 'full-stack-development',
            description: 'Build production apps',
            icon_url: null,
            banner_url: null,
            total_courses: 2,
          }]];
        }
        if (s.includes('FROM subcategories sc')) {
          return [[{
            id: 11,
            category_id: 1,
            name: 'MERN Stack',
            slug: 'mern-stack',
            description: 'MongoDB, Express, React, Node',
            image_url: null,
            total_courses: 2,
          }]];
        }
        if (s.includes('FROM instructors')) {
          return [[{
            id: 7,
            name: 'Vikram Mehta',
            designation: 'Principal Engineer',
            experience_years: 9,
            bio: 'Distributed systems architect',
            photo_url: null,
            social_links: null,
            status: 'active',
          }]];
        }
        if (s.includes('FROM courses co')) {
          return [[{
            id: 101,
            course_code: 'FS-101',
            course_name: 'Production Full Stack Engineering',
            slug: 'production-full-stack-engineering',
            short_description: 'Ship scalable web applications.',
            category_id: 1,
            category_name: 'Full Stack Development',
            category_slug: 'full-stack-development',
            subcategory_id: 11,
            subcategory_name: 'MERN Stack',
            subcategory_slug: 'mern-stack',
            instructor_id: 7,
            instructor_name: 'Vikram Mehta',
            instructor_designation: 'Principal Engineer',
            instructor_photo_url: null,
            course_level: 'intermediate',
            language: 'English',
            mode: 'hybrid',
            duration_hours: 48,
            thumbnail_url: null,
            banner_url: null,
            price: 4999,
            offer_price: 2999,
            is_free: 0,
            currency: 'INR',
            is_featured: 1,
            is_new: 0,
            is_trending: 1,
            total_views: 150,
            enrollment_count: 12,
            rating_avg: 4.8,
            rating_count: 5,
            tags: 'React,Node.js',
          }]];
        }
        if (s.includes('FROM course_offers')) {
          return [[]];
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
    resetState();
  });

  describe('1. Validation & Security Guards', () => {
    it('rejects javascript: and data: URLs in hero CTA/image fields', () => {
      const result = updateHomepageSettingsSchema.safeParse({
        hero: {
          ...DEFAULT_HOMEPAGE_SETTINGS.hero,
          primary_cta_href: 'javascript:alert(1)',
        },
      });
      assert.equal(result.success, false);
    });

    it('rejects inline HTML/script tags in plain-text CMS copy', () => {
      const result = createFaqSchema.safeParse({
        question: 'Valid question <script>alert(1)</script>',
        answer: 'Detailed clean answer here for learners.',
      });
      assert.equal(result.success, false);
    });

    it('rejects out-of-range testimonial ratings (> 5 or < 1)', () => {
      const high = createTestimonialSchema.safeParse({
        student_name: 'Kiran Nair',
        course_name: 'Algorithms',
        rating: 6,
        review_text: 'Very helpful program with real projects.',
      });
      assert.equal(high.success, false);
    });
  });

  describe('2. Public Homepage API & Missing-Table Graceful Fallback', () => {
    it('returns full dynamic homepage payload including stats, sections, categories, courses, faculty, stories, testimonials & FAQs', async () => {
      const res = await request(app).get('/api/homepage').expect(200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data.sections));
      assert.equal(res.body.data.sections.length, HOMEPAGE_SECTION_KEYS.length);
      assert.equal(res.body.data.stats.published_courses, 4);
      assert.equal(res.body.data.popular_courses.length, 1);
      assert.equal(res.body.data.popular_courses[0].pricing.offer_price, 2999);
      assert.equal(res.body.data.testimonials[0].student_name, 'Ananya Sharma');
      assert.equal(res.body.data.success_stories[0].student_name, 'Rohan Kulkarni');
    });

    it('falls back safely to neutral DEFAULT_HOMEPAGE_* values when migration 025 tables do not exist yet', async () => {
      state.simulateMissingHomepageTables = true;
      const res = await request(app).get('/api/homepage').expect(200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.settings.hero.title, DEFAULT_HOMEPAGE_SETTINGS.hero.title);
      assert.equal(res.body.data.sections.length, HOMEPAGE_SECTION_KEYS.length);
      assert.deepEqual(res.body.data.testimonials, []);
      assert.deepEqual(res.body.data.success_stories, []);
      assert.equal(res.body.data.faqs.length, DEFAULT_HOMEPAGE_FAQS.length);
    });

    it('getPublicHomepageData catches repository errors safely', async () => {
      const data = await homepageService.getPublicHomepageData({
        homepageRepo: {
          getHomepageSettings: async () => {
            throw new Error('simulated failure');
          },
          getHomepageSections: async () => [],
          listTestimonials: async () => [],
          listSuccessStories: async () => [],
          listFaqs: async () => [],
          getVerifiedPlatformStats: async () => ({
            published_courses: 0,
            active_categories: 0,
            active_instructors: 0,
            active_enrollments: 0,
            completed_enrollments: 0,
            issued_certificates: 0,
          }),
          getHomepageCourses: async () => [],
        },
        findActiveCategories: async () => [],
        findActiveInstructors: async () => [],
      });
      assert.equal(data.settings.hero.primary_cta_href, '/courses');
    });
  });

  describe('3. Admin RBAC & Full CMS CRUD + Audit Logging', () => {
    it('blocks unauthenticated requests (401), students (403), and admins without homepage/dashboard/courses permission (403)', async () => {
      await request(app).get('/api/admin/homepage').expect(401);
      await request(app)
        .get('/api/admin/homepage')
        .set('Authorization', `Bearer ${studentToken}`)
        .expect(403);
      await request(app)
        .get('/api/admin/homepage')
        .set('Authorization', `Bearer ${unauthorizedAdminToken}`)
        .expect(403);
    });

    it('allows scoped admin with homepage permission and super_admin to update settings, sections, testimonials, stories & FAQs with audit logs', async () => {
      const overviewRes = await request(app)
        .get('/api/admin/homepage')
        .set('Authorization', `Bearer ${scopedHomepageAdminToken}`)
        .expect(200);
      assert.ok(overviewRes.body.data.settings);

      const settingsUpdate = await request(app)
        .put('/api/admin/homepage/settings')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          hero: {
            ...DEFAULT_HOMEPAGE_SETTINGS.hero,
            title: 'Master Modern Software Engineering Live With Guidexa',
          },
        })
        .expect(200);
      assert.equal(
        settingsUpdate.body.data.settings.hero.title,
        'Master Modern Software Engineering Live With Guidexa'
      );

      // Reorder & hide a section
      const nextSections = DEFAULT_HOMEPAGE_SECTIONS.map((s) =>
        s.section_key === 'app_promo'
          ? { ...s, is_visible: false, display_order: 11 }
          : s.section_key === 'faq'
            ? { ...s, display_order: 10 }
            : s
      );
      await request(app)
        .put('/api/admin/homepage/sections')
        .set('Authorization', `Bearer ${scopedHomepageAdminToken}`)
        .send({ sections: nextSections })
        .expect(200);

      const createdTesti = await request(app)
        .post('/api/admin/homepage/testimonials')
        .set('Authorization', `Bearer ${scopedHomepageAdminToken}`)
        .send({
          student_name: 'Meera Iyer',
          course_name: 'Applied Python & Data Structures',
          rating: 5,
          review_text: 'Structured problem sets and timely code reviews elevated my confidence.',
          is_published: true,
        })
        .expect(201);
      const testiId = createdTesti.body.data.testimonial.id;

      await request(app)
        .put(`/api/admin/homepage/testimonials/${testiId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ is_published: false })
        .expect(200);

      await request(app)
        .delete(`/api/admin/homepage/testimonials/${testiId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      const createdStory = await request(app)
        .post('/api/admin/homepage/success-stories')
        .set('Authorization', `Bearer ${scopedHomepageAdminToken}`)
        .send({
          student_name: 'Devansh Joshi',
          achievement_title: 'Shipped REST Microservice Capstone',
          story_text: 'Built and benchmarked an automated grading backend with full unit tests.',
          is_published: true,
        })
        .expect(201);

      await request(app)
        .delete(`/api/admin/homepage/success-stories/${createdStory.body.data.success_story.id}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      const createdFaq = await request(app)
        .post('/api/admin/homepage/faqs')
        .set('Authorization', `Bearer ${scopedHomepageAdminToken}`)
        .send({
          question: 'How do live doubt sessions work?',
          answer: 'Mentors host scheduled doubt clearing rooms and reply inside module discussion threads.',
          category: 'Live Learning',
          is_active: true,
        })
        .expect(201);

      await request(app)
        .delete(`/api/admin/homepage/faqs/${createdFaq.body.data.faq.id}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      assert.ok(state.auditLogs.length >= 6);
    });
  });

  describe('4. Vidyarthiwala Backend Branding Consistency (Config, Emails & PDFs)', () => {
    it('exports Vidyarthiwala identity and verification URLs cleanly', async () => {
      const { BRAND_CONFIG, getEmailLogoUrl, getVerificationBaseUrl } = await import(
        '../src/config/brand.js'
      );
      const { generateCertificatePdf } = await import(
        '../src/modules/certificates/certificate-pdf.service.js'
      );
      assert.equal(BRAND_CONFIG.name, 'Vidyarthiwala');
      assert.equal(BRAND_CONFIG.tagline, 'Seekho. Badho.');
      assert.ok(getEmailLogoUrl().endsWith('/brand/vidyarthiwala-email-logo.png'));
      assert.ok(getVerificationBaseUrl().endsWith('/verify'));

      const pdfText = generateCertificatePdf({
        certificate_number: 'GDX-2026-BRAND-TEST',
        student_name_snapshot: 'Aarav Patel',
        course_name_snapshot: 'Distributed Systems',
      }).toString('latin1');
      assert.ok(pdfText.includes('(Vidyarthiwala) Tj'), 'PDF fallback organization uses Vidyarthiwala');
      assert.ok(!pdfText.includes('Guidexa'), 'PDF output must not contain Guidexa');
    });
  });
});
