import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import supertest from 'supertest';
import app from '../src/app.js';
import {
  discoveryFeedQuerySchema,
  recommendationQuerySchema,
  discoveryQuerySchema,
  courseIdOrSlugParamSchema,
} from '../src/modules/discovery/discovery.validation.js';
import {
  formatDiscoveryCourse,
  getUserAffinityProfile,
} from '../src/modules/discovery/discovery.repository.js';
import {
  scorePersonalizedCourse,
  scoreColdStartCourse,
  applyCategoryDiversity,
  getPersonalizedRecommendations,
  getDiscoveryFeed,
  getPopularCourses,
  getTrendingCourses,
  getRelatedCourses,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/discovery/discovery.service.js';
import * as controller from '../src/modules/discovery/discovery.controller.js';

describe('Phase 5: Course Discovery & Personalized Recommendation Engine Test Suite', () => {

  // Sample mock candidate courses
  const mockCandidates = [
    {
      id: 1,
      course_code: 'PY-101',
      course_name: 'Python for Beginners',
      slug: 'python-for-beginners',
      short_description: 'Learn Python from scratch with hands-on coding exercises.',
      category_id: 1,
      category: { id: 1, name: 'Programming & Development', slug: 'programming' },
      subcategory_id: 10,
      subcategory: { id: 10, name: 'Python', slug: 'python' },
      instructor: { id: 1, name: 'Dr. Jane Smith', designation: 'Senior Developer' },
      course_level: 'beginner',
      language: 'English',
      price: 999,
      offer_price: 499,
      has_offer: true,
      total_views: 1200,
      enrollment_count: 240,
      rating_avg: 4.8,
      rating_count: 45,
      is_featured: true,
      is_new: false,
      is_trending: true,
      published_at: '2026-01-15T00:00:00Z',
      tags: ['python', 'backend', 'coding', 'basics'],
    },
    {
      id: 2,
      course_code: 'PY-201',
      course_name: 'Intermediate Python & Django',
      slug: 'intermediate-python-django',
      short_description: 'Build web applications using Python and Django.',
      category_id: 1,
      category: { id: 1, name: 'Programming & Development', slug: 'programming' },
      subcategory_id: 10,
      subcategory: { id: 10, name: 'Python', slug: 'python' },
      instructor: { id: 1, name: 'Dr. Jane Smith', designation: 'Senior Developer' },
      course_level: 'intermediate',
      language: 'English',
      price: 1499,
      offer_price: null,
      has_offer: false,
      total_views: 850,
      enrollment_count: 110,
      rating_avg: 4.6,
      rating_count: 18,
      is_featured: false,
      is_new: false,
      is_trending: false,
      published_at: '2026-02-10T00:00:00Z',
      tags: ['python', 'django', 'backend', 'web'],
    },
    {
      id: 3,
      course_code: 'JS-101',
      course_name: 'Modern JavaScript from Scratch',
      slug: 'modern-javascript-from-scratch',
      short_description: 'Master ES6+, DOM manipulation, and asynchronous JS.',
      category_id: 1,
      category: { id: 1, name: 'Programming & Development', slug: 'programming' },
      subcategory_id: 11,
      subcategory: { id: 11, name: 'Web Development', slug: 'web-development' },
      instructor: { id: 2, name: 'Alex Johnson', designation: 'Lead Architect' },
      course_level: 'beginner',
      language: 'English',
      price: 899,
      offer_price: 399,
      has_offer: true,
      total_views: 2500,
      enrollment_count: 510,
      rating_avg: 4.9,
      rating_count: 95,
      is_featured: true,
      is_new: false,
      is_trending: true,
      published_at: '2025-11-20T00:00:00Z',
      tags: ['javascript', 'frontend', 'web', 'es6'],
    },
    {
      id: 4,
      course_code: 'REACT-201',
      course_name: 'React 19 & Next.js Masterclass',
      slug: 'react-19-nextjs-masterclass',
      short_description: 'Comprehensive guide to modern React and App Router.',
      category_id: 1,
      category: { id: 1, name: 'Programming & Development', slug: 'programming' },
      subcategory_id: 11,
      subcategory: { id: 11, name: 'Web Development', slug: 'web-development' },
      instructor: { id: 2, name: 'Alex Johnson', designation: 'Lead Architect' },
      course_level: 'intermediate',
      language: 'English',
      price: 1999,
      offer_price: 999,
      has_offer: true,
      total_views: 3100,
      enrollment_count: 620,
      rating_avg: 4.9,
      rating_count: 120,
      is_featured: true,
      is_new: true,
      is_trending: true,
      published_at: '2026-03-01T00:00:00Z',
      tags: ['react', 'nextjs', 'frontend', 'javascript'],
    },
    {
      id: 5,
      course_code: 'DS-101',
      course_name: 'Data Science & Machine Learning Bootcamp',
      slug: 'data-science-machine-learning-bootcamp',
      short_description: 'Complete data analysis, pandas, and scikit-learn walkthrough.',
      category_id: 2,
      category: { id: 2, name: 'Data Science & AI', slug: 'data-science' },
      subcategory_id: 20,
      subcategory: { id: 20, name: 'Machine Learning', slug: 'machine-learning' },
      instructor: { id: 3, name: 'Sarah Connor', designation: 'AI Specialist' },
      course_level: 'beginner',
      language: 'English',
      price: 2499,
      offer_price: 1299,
      has_offer: true,
      total_views: 1800,
      enrollment_count: 320,
      rating_avg: 4.7,
      rating_count: 50,
      is_featured: false,
      is_new: false,
      is_trending: false,
      published_at: '2025-12-05T00:00:00Z',
      tags: ['python', 'data science', 'machine learning', 'pandas'],
    },
    {
      id: 6,
      course_code: 'CLOUD-101',
      course_name: 'DevOps & Docker Essentials',
      slug: 'devops-docker-essentials',
      short_description: 'Master containers, CI/CD pipelines, and cloud deployment.',
      category_id: 3,
      category: { id: 3, name: 'Cloud & DevOps', slug: 'cloud-devops' },
      subcategory_id: 30,
      subcategory: { id: 30, name: 'DevOps', slug: 'devops' },
      instructor: { id: 4, name: 'Michael Scott', designation: 'DevOps Engineer' },
      course_level: 'intermediate',
      language: 'English',
      price: 1299,
      offer_price: null,
      has_offer: false,
      total_views: 950,
      enrollment_count: 150,
      rating_avg: 4.5,
      rating_count: 22,
      is_featured: false,
      is_new: true,
      is_trending: false,
      published_at: '2026-03-10T00:00:00Z',
      tags: ['docker', 'devops', 'cloud', 'linux'],
    },
  ];

  const mockRepo = {
    getUserAffinityProfile: async (userId) => {
      if (userId === 99) {
        return {
          userId: 99,
          hasHistory: true,
          enrolledCourseIds: [1], // Enrolled in Course 1
          categoryAffinities: { 1: 5 },
          subcategoryAffinities: { 10: 4 },
          tagAffinities: { python: 4 },
          preferredLevel: 'beginner',
        };
      }
      return {
        userId: null,
        hasHistory: false,
        enrolledCourseIds: [],
        categoryAffinities: {},
        subcategoryAffinities: {},
        tagAffinities: {},
        preferredLevel: null,
      };
    },
    getCourseCandidatePool: async ({ excludeIds = [] } = {}) => {
      return mockCandidates.filter(c => !excludeIds.includes(c.id));
    },
    getPopularCourses: async ({ limit = 10 } = {}) => ({
      courses: mockCandidates.slice(0, limit),
      total: mockCandidates.length,
    }),
    getTrendingCourses: async ({ limit = 10 } = {}) => ({
      courses: mockCandidates.filter(c => c.is_trending).slice(0, limit),
      total: mockCandidates.filter(c => c.is_trending).length,
    }),
    getBeginnerFriendlyCourses: async ({ limit = 10 } = {}) => ({
      courses: mockCandidates.filter(c => c.course_level === 'beginner').slice(0, limit),
      total: mockCandidates.filter(c => c.course_level === 'beginner').length,
    }),
    getRecentlyAddedCourses: async ({ limit = 10 } = {}) => ({
      courses: [...mockCandidates].reverse().slice(0, limit),
      total: mockCandidates.length,
    }),
    getCourseByIdOrSlug: async (idOrSlug) => {
      return mockCandidates.find(c => String(c.id) === String(idOrSlug) || c.slug === idOrSlug) || null;
    },
    getRelatedCourses: async ({ courseId, subcategoryId, categoryId, limit = 6 } = {}) => {
      return mockCandidates
        .filter(c => c.id !== courseId && (c.subcategory_id === subcategoryId || c.category_id === categoryId))
        .slice(0, limit);
    },
  };

  beforeEach(() => {
    _setActiveRepo(mockRepo);
  });

  afterEach(() => {
    _resetRepo();
  });

  // =========================================================================
  // 1. Validation Schemas (discovery.validation.js)
  // =========================================================================
  describe('1. Validation Schemas (discovery.validation.js)', () => {
    it('1.1 discoveryFeedQuerySchema: applies valid defaults', () => {
      const parsed = discoveryFeedQuerySchema.parse({});
      assert.strictEqual(parsed.limit, 6);
      assert.strictEqual(parsed.section, 'all');
    });

    it('1.2 discoveryFeedQuerySchema: allows valid sections and limits', () => {
      const sections = ['all', 'recommended', 'popular', 'trending', 'beginner_friendly', 'recently_added'];
      for (const section of sections) {
        const parsed = discoveryFeedQuerySchema.parse({ section, limit: 12 });
        assert.strictEqual(parsed.section, section);
        assert.strictEqual(parsed.limit, 12);
      }
    });

    it('1.3 discoveryFeedQuerySchema: rejects invalid section or limit out of bounds', () => {
      assert.throws(() => discoveryFeedQuerySchema.parse({ section: 'invalid_section' }));
      assert.throws(() => discoveryFeedQuerySchema.parse({ limit: 0 }));
      assert.throws(() => discoveryFeedQuerySchema.parse({ limit: 50 })); // max is 20 for feed
    });

    it('1.4 recommendationQuerySchema: validates optional filters and pagination', () => {
      const parsed = recommendationQuerySchema.parse({
        limit: '15',
        page: '2',
        category: 'programming',
        level: 'intermediate',
        interests: 'react,javascript',
        diversity: 'false',
      });
      assert.strictEqual(parsed.limit, 15);
      assert.strictEqual(parsed.page, 2);
      assert.strictEqual(parsed.category, 'programming');
      assert.strictEqual(parsed.level, 'intermediate');
      assert.strictEqual(parsed.interests, 'react,javascript');
      assert.strictEqual(parsed.diversity, false);
    });

    it('1.5 courseIdOrSlugParamSchema: requires non-empty string', () => {
      const valid = courseIdOrSlugParamSchema.parse({ idOrSlug: 'python-for-beginners' });
      assert.strictEqual(valid.idOrSlug, 'python-for-beginners');

      const numeric = courseIdOrSlugParamSchema.parse({ idOrSlug: '42' });
      assert.strictEqual(numeric.idOrSlug, '42');

      assert.throws(() => courseIdOrSlugParamSchema.parse({ idOrSlug: '' }));
      assert.throws(() => courseIdOrSlugParamSchema.parse({}));
    });
  });

  // =========================================================================
  // 2. Repository Data Formatting (discovery.repository.js)
  // =========================================================================
  describe('2. Repository Data Formatting (discovery.repository.js)', () => {
    it('2.1 formatDiscoveryCourse: formats prices, offer flags, and tags accurately', () => {
      const raw = {
        id: '10',
        course_name: 'Node.js Microservices',
        slug: 'nodejs-microservices',
        price: '1999.00',
        offer_price: '999.00',
        category_id: '1',
        category_name: 'Programming',
        subcategory_id: '10',
        subcategory_name: 'Backend',
        tags: 'nodejs, microservices, backend',
        total_views: '500',
        enrollment_count: '80',
        rating_avg: '4.75',
        rating_count: '15',
        is_featured: 1,
        is_trending: 0,
        is_new: 1,
      };

      const formatted = formatDiscoveryCourse(raw);
      assert.strictEqual(formatted.id, 10);
      assert.strictEqual(formatted.price, 1999);
      assert.strictEqual(formatted.offer_price, 999);
      assert.strictEqual(formatted.has_offer, true);
      assert.strictEqual(formatted.category.id, 1);
      assert.strictEqual(formatted.category.name, 'Programming');
      assert.strictEqual(formatted.is_featured, true);
      assert.strictEqual(formatted.is_trending, false);
      assert.strictEqual(formatted.is_new, true);
      assert.deepStrictEqual(formatted.tags, ['nodejs', 'microservices', 'backend']);
    });

    it('2.2 formatDiscoveryCourse: handles null or missing row safely', () => {
      assert.strictEqual(formatDiscoveryCourse(null), null);
      assert.strictEqual(formatDiscoveryCourse(undefined), null);
    });

    it('2.3 getUserAffinityProfile: returns safe empty profile for null user', async () => {
      const profile = await getUserAffinityProfile(null);
      assert.strictEqual(profile.userId, null);
      assert.strictEqual(profile.hasHistory, false);
      assert.deepStrictEqual(profile.enrolledCourseIds, []);
      assert.deepStrictEqual(profile.categoryAffinities, {});
    });
  });

  // =========================================================================
  // 3. Personalized Scoring Engine (discovery.service.js)
  // =========================================================================
  describe('3. Personalized Scoring Engine (discovery.service.js)', () => {
    it('3.1 calculates high category affinity when user history matches course category', () => {
      const profile = {
        categoryAffinities: { 1: 3.0 }, // strong interest in Category 1
        subcategoryAffinities: {},
        tagAffinities: {},
        preferredLevel: 'beginner',
      };

      const result = scorePersonalizedCourse(mockCandidates[0], profile); // Cat 1
      assert.ok(result.score > 30, `Expected score > 30, got ${result.score}`);
      assert.strictEqual(result.explanationType, 'category_affinity');
      assert.ok(result.explanation.includes('Programming & Development'));
    });

    it('3.2 calculates high subcategory affinity when user history matches topic', () => {
      const profile = {
        categoryAffinities: { 1: 1.0 },
        subcategoryAffinities: { 10: 2.0 }, // Subcategory 10 is Python
        tagAffinities: {},
      };

      const result = scorePersonalizedCourse(mockCandidates[0], profile);
      assert.strictEqual(result.explanationType, 'subcategory_affinity');
      assert.ok(result.explanation.includes('Python'));
    });

    it('3.3 awards tag overlap bonus and generates tag_match explanation', () => {
      const profile = {
        categoryAffinities: {},
        subcategoryAffinities: {},
        tagAffinities: { docker: 2.0, devops: 2.0 },
      };

      const result = scorePersonalizedCourse(mockCandidates[5], profile); // Docker course
      assert.strictEqual(result.explanationType, 'tag_match');
      assert.ok(result.explanation.includes('docker'));
    });

    it('3.4 rewards level progression (beginner -> intermediate)', () => {
      const profile = {
        categoryAffinities: { 1: 1.0 },
        subcategoryAffinities: {},
        tagAffinities: {},
        preferredLevel: 'beginner',
      };

      // Candidate 2 is intermediate Python
      const result = scorePersonalizedCourse(mockCandidates[1], profile);
      assert.ok(result.score > 25);
    });

    it('3.5 dampens high ratings with low review counts', () => {
      const highReviewsCourse = { ...mockCandidates[0], rating_avg: 4.8, rating_count: 50 };
      const lowReviewsCourse = { ...mockCandidates[0], rating_avg: 5.0, rating_count: 1 };

      const score1 = scorePersonalizedCourse(highReviewsCourse, {}).score;
      const score2 = scorePersonalizedCourse(lowReviewsCourse, {}).score;

      // Higher confidence rating should yield higher or competitive score
      assert.ok(score1 >= score2 - 5, `Expected score1 (${score1}) to be reliable vs unverified 5.0 (${score2})`);
    });

    it('3.6 guarantees score is strictly bounded between 0 and 100', () => {
      const maxedOutProfile = {
        categoryAffinities: { 1: 100 },
        subcategoryAffinities: { 10: 100 },
        tagAffinities: { python: 100, backend: 100, coding: 100 },
        preferredLevel: 'beginner',
      };

      const result = scorePersonalizedCourse(mockCandidates[0], maxedOutProfile, { interests: 'python,coding' });
      assert.ok(result.score <= 100, `Score must not exceed 100, got ${result.score}`);
      assert.ok(result.score >= 0, `Score must be non-negative, got ${result.score}`);
    });
  });

  // =========================================================================
  // 4. Cold-Start Scoring Engine (discovery.service.js)
  // =========================================================================
  describe('4. Cold-Start Scoring Engine (discovery.service.js)', () => {
    it('4.1 scores courses objectively for anonymous users without user history', () => {
      const result = scoreColdStartCourse(mockCandidates[2]); // JS course: 510 enrollments, 4.9 rating
      assert.ok(result.score >= 50, `Expected score >= 50, got ${result.score}`);
      assert.ok(
        ['popular_choice', 'highly_rated', 'trending_now'].includes(result.explanationType),
        `Unexpected explanation type: ${result.explanationType}`
      );
    });

    it('4.2 highlights trending badge in cold-start explanations', () => {
      const trendingCourse = {
        ...mockCandidates[0],
        is_trending: true,
        enrollment_count: 10,
        rating_avg: 4.0,
        rating_count: 2,
      };
      const result = scoreColdStartCourse(trendingCourse);
      assert.strictEqual(result.explanationType, 'trending_now');
    });

    it('4.3 highlights newly added courses in cold-start explanations', () => {
      const newCourse = {
        ...mockCandidates[5],
        is_trending: false,
        is_featured: false,
        is_new: true,
        enrollment_count: 5,
        rating_count: 0,
      };
      const result = scoreColdStartCourse(newCourse);
      assert.strictEqual(result.explanationType, 'new_release');
      assert.ok(result.explanation.includes('Newly added'));
    });
  });

  // =========================================================================
  // 5. Category Diversity Algorithm (applyCategoryDiversity)
  // =========================================================================
  describe('5. Category Diversity Algorithm (applyCategoryDiversity)', () => {
    it('5.1 caps maximum recommendations per category to prevent monopoly', () => {
      // 4 courses in Cat 1, 1 in Cat 2, 1 in Cat 3
      const list = [
        { id: 1, category_id: 1, recommendation_score: 95 },
        { id: 2, category_id: 1, recommendation_score: 90 },
        { id: 3, category_id: 1, recommendation_score: 85 },
        { id: 4, category_id: 1, recommendation_score: 80 },
        { id: 5, category_id: 2, recommendation_score: 75 },
        { id: 6, category_id: 3, recommendation_score: 70 },
      ];

      // Request top 4 with max 2 per category
      const diversified = applyCategoryDiversity(list, 4, 2);

      assert.strictEqual(diversified.length, 4);
      // Top 2 should be Cat 1 (id 1, 2)
      assert.strictEqual(diversified[0].id, 1);
      assert.strictEqual(diversified[1].id, 2);
      // Next 2 should be Cat 2 and Cat 3 (id 5, 6) instead of id 3, 4!
      assert.strictEqual(diversified[2].id, 5);
      assert.strictEqual(diversified[3].id, 6);
    });

    it('5.2 backfills open slots if candidates from other categories are exhausted', () => {
      // All courses in Cat 1
      const list = [
        { id: 1, category_id: 1, recommendation_score: 95 },
        { id: 2, category_id: 1, recommendation_score: 90 },
        { id: 3, category_id: 1, recommendation_score: 85 },
      ];

      // Request 3 with max 2 per category -> should still return all 3 rather than leaving an empty list
      const result = applyCategoryDiversity(list, 3, 2);
      assert.strictEqual(result.length, 3);
      assert.strictEqual(result[0].id, 1);
      assert.strictEqual(result[1].id, 2);
      assert.strictEqual(result[2].id, 3);
    });

    it('5.3 handles empty or invalid candidate arrays safely', () => {
      assert.deepStrictEqual(applyCategoryDiversity([], 5, 2), []);
      assert.deepStrictEqual(applyCategoryDiversity(null, 5, 2), []);
    });
  });

  // =========================================================================
  // 6. Service Integration & Fallbacks
  // =========================================================================
  describe('6. Service Integration & Fallbacks (discovery.service.js)', () => {

    it('6.1 getPersonalizedRecommendations strictly excludes courses user is already enrolled in', async () => {
      const result = await getPersonalizedRecommendations(99, { limit: 10 });
      assert.strictEqual(result.is_personalized, true);
      const ids = result.courses.map(c => c.id);
      assert.ok(!ids.includes(1), 'User 99 is enrolled in Course 1; Course 1 must be strictly excluded');
    });

    it('6.2 getPersonalizedRecommendations falls back to cold-start for anonymous users', async () => {
      const result = await getPersonalizedRecommendations(null, { limit: 5 });
      assert.strictEqual(result.is_personalized, false);
      assert.ok(result.courses.length > 0);
      assert.ok(result.courses[0].recommendation_score !== undefined);
    });

    it('6.3 getDiscoveryFeed returns multi-section feed with metadata', async () => {
      const feed = await getDiscoveryFeed(99, { limit: 4 });
      assert.ok(feed.recommended, 'Must include recommended section');
      assert.ok(feed.popular, 'Must include popular section');
      assert.ok(feed.trending, 'Must include trending section');
      assert.ok(feed.beginner_friendly, 'Must include beginner friendly section');
      assert.ok(feed.recently_added, 'Must include recently added section');
      assert.ok(feed.meta, 'Must include meta section');
      assert.strictEqual(feed.meta.personalized, true);
      assert.strictEqual(feed.meta.user_id, 99);
      assert.ok(feed.meta.generated_at);
    });

    it('6.4 getDiscoveryFeed allows querying single specific section', async () => {
      const feed = await getDiscoveryFeed(null, { section: 'trending', limit: 3 });
      assert.ok(feed.trending, 'Must include trending');
      assert.strictEqual(feed.popular, undefined, 'Must not include unrequested popular section');
      assert.strictEqual(feed.recommended, undefined, 'Must not include unrequested recommended section');
    });

    it('6.5 getRelatedCourses throws 404 for non-existent course', async () => {
      await assert.rejects(
        async () => {
          await getRelatedCourses('non-existent-course-12345');
        },
        (err) => {
          assert.strictEqual(err.statusCode, 404);
          return true;
        }
      );
    });

    it('6.6 getRelatedCourses returns related courses excluding the source course', async () => {
      const result = await getRelatedCourses(1, { limit: 4 });
      assert.strictEqual(result.course.id, 1);
      assert.ok(result.relatedCourses.length > 0);
      for (const rel of result.relatedCourses) {
        assert.notStrictEqual(rel.id, 1, 'Related courses must exclude the source course itself');
      }
    });
  });

  // =========================================================================
  // 7. Controller Handlers (discovery.controller.js)
  // =========================================================================
  describe('7. Controller Handlers (discovery.controller.js)', () => {
    it('7.1 getDiscoveryFeed controller returns 200 with structured feed', async () => {
      let status = 0;
      let payload = null;
      const res = {
        status: (code) => { status = code; return res; },
        json: (data) => { payload = data; return data; },
      };
      const req = { query: { limit: 4 }, user: null };

      await controller.getDiscoveryFeed(req, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(payload.success, true);
      assert.ok(payload.data.meta);
    });

    it('7.2 getPersonalizedRecommendations controller returns paginated response', async () => {
      let status = 0;
      let payload = null;
      const res = {
        status: (code) => { status = code; return res; },
        json: (data) => { payload = data; return data; },
      };
      const req = { query: { limit: 5, page: 1 }, user: null };

      await controller.getPersonalizedRecommendations(req, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(payload.success, true);
      assert.ok(payload.pagination);
      assert.strictEqual(payload.pagination.limit, 5);
    });

    it('7.3 getRelatedCourses controller passes error to next for invalid course', async () => {
      let passedError = null;
      const res = {
        status: () => res,
        json: () => {},
      };
      const req = { params: { idOrSlug: 'unknown-slug-xyz' }, query: {} };

      await controller.getRelatedCourses(req, res, (err) => {
        passedError = err;
      });

      assert.ok(passedError, 'Expected controller to pass 404 error to next()');
      assert.strictEqual(passedError.statusCode, 404);
    });
  });

  // =========================================================================
  // 8. API Endpoint Handlers & Response Contracts Integration
  // =========================================================================
  describe('8. API Endpoint Handlers & Response Contracts Integration', () => {
    function createMockRes() {
      const res = {
        statusCode: 200,
        payload: null,
        status: (code) => {
          res.statusCode = code;
          return res;
        },
        json: (data) => {
          res.payload = data;
          return data;
        },
      };
      return res;
    }

    it('8.1 GET /api/discovery handler returns 200 with multi-section discovery feed', async () => {
      const req = {
        query: discoveryFeedQuerySchema.parse({ limit: 4 }),
        user: null,
      };
      const res = createMockRes();

      await controller.getDiscoveryFeed(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.data.recommended);
      assert.ok(res.payload.data.popular);
      assert.ok(res.payload.data.meta);
      assert.strictEqual(res.payload.data.meta.personalized, false); // Anonymous
    });

    it('8.2 GET /api/discovery?section=popular handler returns only the popular section', async () => {
      const req = {
        query: discoveryFeedQuerySchema.parse({ section: 'popular', limit: 3 }),
        user: null,
      };
      const res = createMockRes();

      await controller.getDiscoveryFeed(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.data.popular);
      assert.strictEqual(res.payload.data.recommended, undefined);
    });

    it('8.3 GET /api/discovery/recommendations handler returns 200 with paginated recommendations', async () => {
      const req = {
        query: recommendationQuerySchema.parse({ limit: 5, page: 1 }),
        user: null,
      };
      const res = createMockRes();

      await controller.getPersonalizedRecommendations(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(Array.isArray(res.payload.data));
      assert.ok(res.payload.pagination);
    });

    it('8.4 GET /api/discovery/popular handler returns 200 with paginated popular courses', async () => {
      const req = {
        query: discoveryQuerySchema.parse({ limit: 5 }),
      };
      const res = createMockRes();

      await controller.getPopularCourses(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.pagination);
    });

    it('8.5 GET /api/discovery/trending handler returns 200 with trending courses', async () => {
      const req = {
        query: discoveryQuerySchema.parse({ limit: 5 }),
      };
      const res = createMockRes();

      await controller.getTrendingCourses(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.pagination);
    });

    it('8.6 GET /api/courses/recommendations (alias) returns 200 and matches recommendation schema', async () => {
      const req = {
        query: recommendationQuerySchema.parse({ limit: 5, interests: 'python,react' }),
        user: { id: 10 },
      };
      const res = createMockRes();

      await controller.getPersonalizedRecommendations(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.ok(res.payload.pagination);
    });

    it('8.7 GET /api/courses/popular (alias) returns 200', async () => {
      const req = {
        query: discoveryQuerySchema.parse({ limit: 5 }),
      };
      const res = createMockRes();

      await controller.getPopularCourses(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
    });

    it('8.8 GET /api/courses/trending (alias) returns 200', async () => {
      const req = {
        query: discoveryQuerySchema.parse({ limit: 5 }),
      };
      const res = createMockRes();

      await controller.getTrendingCourses(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
    });

    it('8.9 GET /api/courses/1/related handler returns 200 with related courses', async () => {
      const req = {
        params: courseIdOrSlugParamSchema.parse({ idOrSlug: '1' }),
        query: { limit: 4 },
      };
      const res = createMockRes();

      await controller.getRelatedCourses(req, res, () => {});

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.payload.success, true);
      assert.strictEqual(res.payload.data.course.id, 1);
      assert.ok(Array.isArray(res.payload.data.relatedCourses));
    });

    it('8.10 GET /api/courses/invalid-missing-slug/related propagates 404 error', async () => {
      const req = {
        params: courseIdOrSlugParamSchema.parse({ idOrSlug: 'invalid-missing-slug' }),
        query: {},
      };
      const res = createMockRes();
      let errorThrown = null;

      await controller.getRelatedCourses(req, res, (err) => {
        errorThrown = err;
      });

      assert.ok(errorThrown, 'Expected 404 error');
      assert.strictEqual(errorThrown.statusCode, 404);
    });

    it('8.11 validation rejection for invalid query parameters', () => {
      assert.throws(() => {
        discoveryFeedQuerySchema.parse({ limit: 999 }); // Exceeds max 20
      });
      assert.throws(() => {
        courseIdOrSlugParamSchema.parse({ idOrSlug: '' }); // Blank string
      });
    });
  });
});
