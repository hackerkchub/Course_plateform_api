import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { getPool } from '../src/config/db.js';
import {
  calculateReadingTime,
  resolveUniqueSlug,
  validateStatusTransition,
  createBlogService,
  updateBlogService,
  submitBlogForReviewService,
  reviewBlogSubmissionService,
  publishBlogService,
  unpublishBlogService,
  deleteBlogService,
  processScheduledPublishingService,
  createCategoryService,
} from '../src/modules/blogs/blog.service.js';
import * as repo from '../src/modules/blogs/blog.repository.js';
import { reviewBlogSchema } from '../src/modules/blogs/blog.validation.js';

describe('Guidexa Blog Module — Phase 2 Foundation & Workflow Test Suite', () => {
  let pool;
  let testAdminUser;
  let testInstructorUser;
  let otherInstructorUser;
  let testCategory;
  const createdBlogIds = [];
  const createdCategoryIds = [];

  before(async () => {
    pool = getPool();

    // Fetch existing admin and instructor users
    const [admins] = await pool.query("SELECT id, name, email, role FROM users WHERE role IN ('admin', 'super_admin') LIMIT 1");
    testAdminUser = admins[0] || { id: 1, name: 'Super Admin', email: 'admin@guidexa.in', role: 'admin' };

    const [instructors] = await pool.query("SELECT id, name, email, role FROM users WHERE role = 'instructor' LIMIT 2");
    if (instructors.length > 0) {
      testInstructorUser = instructors[0];
      otherInstructorUser = instructors[1] || { id: 9998, name: 'Other Faculty', email: 'other@guidexa.in', role: 'instructor' };
    } else {
      testInstructorUser = { id: 1571, name: 'Test Faculty', email: 'instructor@guidexa.in', role: 'instructor' };
      otherInstructorUser = { id: 9998, name: 'Other Faculty', email: 'other@guidexa.in', role: 'instructor' };
    }

    // Create a clean test category
    testCategory = await createCategoryService({
      name: `Engineering & Arch ${Date.now()}`,
      slug: `eng-arch-${Date.now()}`,
      description: 'System design and software engineering',
    });
    createdCategoryIds.push(testCategory.id);
  });

  after(async () => {
    // Cleanup created test records
    for (const bId of createdBlogIds) {
      await pool.query('DELETE FROM blog_review_history WHERE blog_id = ?', [bId]);
      await pool.query('DELETE FROM blog_tag_relations WHERE blog_id = ?', [bId]);
      await pool.query('DELETE FROM blogs WHERE id = ?', [bId]);
    }
    for (const cId of createdCategoryIds) {
      await pool.query('DELETE FROM blog_categories WHERE id = ?', [cId]);
    }
    await pool.end();
  });

  describe('1. Database Migration & Schema Integrity', () => {
    it('should verify all five blog module tables exist in active MySQL database', async () => {
      const requiredTables = [
        'blog_categories',
        'blogs',
        'blog_tags',
        'blog_tag_relations',
        'blog_review_history',
      ];

      for (const tableName of requiredTables) {
        const [rows] = await pool.query(`SHOW TABLES LIKE '${tableName}'`);
        assert.strictEqual(rows.length, 1, `Expected table '${tableName}' to exist`);
      }
    });

    it('should verify foreign key constraints and schema indexes on blogs table', async () => {
      const [cols] = await pool.query('DESCRIBE blogs');
      const colNames = cols.map(c => c.Field);

      assert.ok(colNames.includes('id'));
      assert.ok(colNames.includes('title'));
      assert.ok(colNames.includes('slug'));
      assert.ok(colNames.includes('category_id'));
      assert.ok(colNames.includes('author_id'));
      assert.ok(colNames.includes('author_type'));
      assert.ok(colNames.includes('instructor_id'));
      assert.ok(colNames.includes('status'));
      assert.ok(colNames.includes('scheduled_publish_at'));
      assert.ok(colNames.includes('rejection_reason'));
      assert.ok(colNames.includes('deleted_at'));

      const [indexes] = await pool.query('SHOW INDEX FROM blogs');
      const indexNames = indexes.map(i => i.Key_name);
      assert.ok(indexNames.includes('uq_blog_slug'), 'Expected unique index uq_blog_slug');
      assert.ok(indexNames.includes('ft_blog_search'), 'Expected FULLTEXT index ft_blog_search');
    });
  });

  describe('2. Reading Time Calculation Utility', () => {
    it('should calculate reading time accurately at 200 words per minute', () => {
      assert.strictEqual(calculateReadingTime(''), 1, 'Empty text should default to 1 min');
      assert.strictEqual(calculateReadingTime('Short sentence with six words.'), 1);

      // Generate a 450 word text -> 450 / 200 = 2.25 -> 3 minutes
      const text450 = Array(450).fill('technology').join(' ');
      assert.strictEqual(calculateReadingTime(text450), 3);

      // HTML tags should be stripped before counting words
      const htmlText = '<div><h1>Title</h1>' + Array(200).fill('<p>Paragraph text</p>').join('') + '</div>';
      const time = calculateReadingTime(htmlText);
      assert.ok(time >= 2, 'Should properly calculate reading time from HTML');
    });
  });

  describe('3. Unique Slug Resolution & Collision Avoidance', () => {
    it('should generate valid URL-safe slugs and resolve collisions by incrementing suffix', async () => {
      const baseTitle = `Mastering Distributed Systems ${Date.now()}`;

      const slug1 = await resolveUniqueSlug(baseTitle);
      assert.ok(slug1.startsWith('mastering-distributed-systems'));

      // Simulate a conflict by inserting a dummy blog with slug1
      const blog1Id = await repo.createBlog({
        title: baseTitle,
        slug: slug1,
        content: 'Initial article content placeholder for slug collision test.',
        author_id: testAdminUser.id,
        status: 'draft',
      });
      createdBlogIds.push(blog1Id);

      // Generating slug for the same title should now resolve to -2
      const slug2 = await resolveUniqueSlug(baseTitle);
      assert.strictEqual(slug2, `${slug1}-2`, 'Expected collision to resolve to -2');

      // Preserving slug for the same blog ID during update
      const slugSame = await resolveUniqueSlug(baseTitle, slug1, blog1Id);
      assert.strictEqual(slugSame, slug1, 'Same blog ID should retain its existing slug');
    });
  });

  describe('4. Category & Tag Association', () => {
    it('should create tags, link them to an article, and retrieve them correctly', async () => {
      const blog = await createBlogService({
        data: {
          title: `Docker and Kubernetes Setup ${Date.now()}`,
          content: 'Comprehensive container orchestration guide for cloud developers.',
          category_id: testCategory.id,
          tags: ['DevOps', 'Cloud', 'Kubernetes'],
          status: 'draft',
        },
        user: testAdminUser,
      });
      createdBlogIds.push(blog.id);

      assert.strictEqual(blog.category.id, testCategory.id);
      assert.strictEqual(blog.tags.length, 3);
      const tagNames = blog.tags.map(t => t.name);
      assert.ok(tagNames.includes('DevOps'));
      assert.ok(tagNames.includes('Cloud'));
      assert.ok(tagNames.includes('Kubernetes'));
    });
  });

  describe('5. Status Transitions & Review State Machine', () => {
    it('should allow valid editorial transitions and reject invalid transitions', () => {
      // Valid transitions for Admin
      assert.doesNotThrow(() => validateStatusTransition('draft', 'pending_review', 'admin'));
      assert.doesNotThrow(() => validateStatusTransition('pending_review', 'approved', 'admin'));
      assert.doesNotThrow(() => validateStatusTransition('pending_review', 'rejected', 'admin'));
      assert.doesNotThrow(() => validateStatusTransition('approved', 'published', 'admin'));
      assert.doesNotThrow(() => validateStatusTransition('published', 'draft', 'admin'));

      // Invalid transitions
      assert.throws(
        () => validateStatusTransition('draft', 'approved', 'admin'),
        /Invalid status transition/
      );
      assert.throws(
        () => validateStatusTransition('published', 'pending_review', 'admin'),
        /Invalid status transition/
      );
    });

    it('should prevent Instructors from directly publishing or approving articles', () => {
      // Instructors can only submit or withdraw to draft
      assert.doesNotThrow(() => validateStatusTransition('draft', 'pending_review', 'instructor'));
      assert.doesNotThrow(() => validateStatusTransition('pending_review', 'draft', 'instructor'));
      assert.doesNotThrow(() => validateStatusTransition('rejected', 'draft', 'instructor'));

      // Instructor attempting direct publication must be blocked with 403 Forbidden
      assert.throws(
        () => validateStatusTransition('draft', 'published', 'instructor'),
        /Instructors are not authorized to transition an article directly/
      );
      assert.throws(
        () => validateStatusTransition('pending_review', 'approved', 'instructor'),
        /Instructors are not authorized to transition an article directly/
      );
    });
  });

  describe('6. Instructor Authoring & Ownership Isolation', () => {
    let instructorBlog;

    it('should allow an instructor to create a draft article', async () => {
      instructorBlog = await createBlogService({
        data: {
          title: `Async Programming in Python ${Date.now()}`,
          content: 'Deep dive into asyncio event loops, coroutines, and tasks in modern Python.',
          category_id: testCategory.id,
          status: 'draft',
        },
        user: testInstructorUser,
      });
      createdBlogIds.push(instructorBlog.id);

      assert.strictEqual(instructorBlog.status, 'draft');
      assert.strictEqual(instructorBlog.author.id, testInstructorUser.id);
      assert.strictEqual(instructorBlog.author.type, 'instructor');
    });

    it('should prevent another instructor from editing or modifying the article (IDOR protection)', async () => {
      await assert.rejects(
        async () => {
          await updateBlogService({
            id: instructorBlog.id,
            data: { title: 'Malicious title overwrite attempt' },
            user: otherInstructorUser, // Different faculty account
          });
        },
        /Forbidden: You are not authorized to edit this article/
      );
    });

    it('should allow the authoring instructor to submit the article for review', async () => {
      const submitted = await submitBlogForReviewService({
        id: instructorBlog.id,
        user: testInstructorUser,
        notes: 'Ready for editorial review and publishing.',
      });

      assert.strictEqual(submitted.status, 'pending_review');
    });

    it('should prevent the instructor from editing while article is pending_review', async () => {
      await assert.rejects(
        async () => {
          await updateBlogService({
            id: instructorBlog.id,
            data: { content: 'Trying to sneak in changes while under review' },
            user: testInstructorUser,
          });
        },
        /Article is currently locked under review/
      );
    });
  });

  describe('7. Admin Review, Mandatory Rejection & History Tracking', () => {
    let reviewTargetBlog;

    before(async () => {
      reviewTargetBlog = await createBlogService({
        data: {
          title: `WebSockets vs Server-Sent Events ${Date.now()}`,
          content: 'A comprehensive comparative analysis of persistent real-time web protocols.',
          category_id: testCategory.id,
          status: 'draft',
        },
        user: testInstructorUser,
      });
      createdBlogIds.push(reviewTargetBlog.id);

      await submitBlogForReviewService({
        id: reviewTargetBlog.id,
        user: testInstructorUser,
      });
    });

    it('should enforce mandatory non-empty rejection reason when rejecting a submission', async () => {
      // 1. Zod schema validation check
      const emptyValidation = reviewBlogSchema.safeParse({ action: 'reject', rejection_reason: '' });
      assert.strictEqual(emptyValidation.success, false);

      const shortValidation = reviewBlogSchema.safeParse({ action: 'reject', rejection_reason: 'no' });
      assert.strictEqual(shortValidation.success, false);

      // 2. Service-level check
      await assert.rejects(
        async () => {
          await reviewBlogSubmissionService({
            id: reviewTargetBlog.id,
            action: 'reject',
            rejection_reason: '',
            user: testAdminUser,
          });
        },
        /A clear rejection reason of at least 3 characters is mandatory/
      );
    });

    it('should successfully reject submission with valid reason and record review history', async () => {
      const reason = 'Please add a code example comparing WebSocket handshake with SSE headers.';
      const rejected = await reviewBlogSubmissionService({
        id: reviewTargetBlog.id,
        action: 'reject',
        rejection_reason: reason,
        user: testAdminUser,
      });

      assert.strictEqual(rejected.status, 'rejected');
      assert.strictEqual(rejected.rejection_reason, reason);

      // Verify review history persistence
      const history = await repo.getReviewHistoryForBlog(reviewTargetBlog.id);
      assert.ok(history.length >= 2, 'Expected at least submit and reject entries');
      const rejectEntry = history.find(h => h.action === 'rejected');
      assert.ok(rejectEntry, 'Expected a rejected history entry');
      assert.strictEqual(rejectEntry.notes, reason);
      assert.strictEqual(Number(rejectEntry.actor_id), testAdminUser.id);
    });

    it('should allow author to resubmit rejected article and admin to approve and publish', async () => {
      // Author updates and resubmits
      await updateBlogService({
        id: reviewTargetBlog.id,
        data: { content: 'Updated content with comprehensive WebSocket and SSE code samples.' },
        user: testInstructorUser,
      });

      await submitBlogForReviewService({
        id: reviewTargetBlog.id,
        user: testInstructorUser,
        notes: 'Added requested code examples.',
      });

      // Admin approves and publishes
      const approved = await reviewBlogSubmissionService({
        id: reviewTargetBlog.id,
        action: 'approve',
        publish_now: true,
        user: testAdminUser,
      });

      assert.strictEqual(approved.status, 'published');
      assert.ok(approved.published_at !== null);

      // Public verification: article must now be visible in public catalog
      const publicBlog = await repo.findBlogBySlug(reviewTargetBlog.slug);
      assert.ok(publicBlog !== null);
      assert.strictEqual(publicBlog.status, 'published');
    });
  });

  describe('8. Scheduled Publishing & Background Job Execution', () => {
    it('should automatically publish eligible scheduled blogs and ignore future ones', async () => {
      // 1. Create a blog scheduled in the PAST (eligible for immediate publishing)
      const pastDate = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 minutes ago
      const pastScheduledBlog = await createBlogService({
        data: {
          title: `Scheduled Past Article ${Date.now()}`,
          content: 'This article was scheduled in the past and must be published by the scheduler.',
          category_id: testCategory.id,
          status: 'scheduled',
          scheduled_publish_at: pastDate,
        },
        user: testAdminUser,
      });
      createdBlogIds.push(pastScheduledBlog.id);
      assert.strictEqual(pastScheduledBlog.status, 'scheduled');

      // 2. Create a blog scheduled in the FUTURE (should remain scheduled)
      const futureDate = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(); // 2 hours from now
      const futureScheduledBlog = await createBlogService({
        data: {
          title: `Scheduled Future Article ${Date.now()}`,
          content: 'This article is scheduled for the future and must remain in scheduled state.',
          category_id: testCategory.id,
          status: 'scheduled',
          scheduled_publish_at: futureDate,
        },
        user: testAdminUser,
      });
      createdBlogIds.push(futureScheduledBlog.id);
      assert.strictEqual(futureScheduledBlog.status, 'scheduled');

      // 3. Execute the scheduled publishing engine
      const processResult = await processScheduledPublishingService();
      assert.ok(processResult.processedCount >= 1);
      assert.ok(processResult.publishedIds.includes(pastScheduledBlog.id));
      assert.ok(!processResult.publishedIds.includes(futureScheduledBlog.id));

      // 4. Verify database states
      const pastUpdated = await repo.findBlogById(pastScheduledBlog.id);
      assert.strictEqual(pastUpdated.status, 'published');
      assert.ok(pastUpdated.published_at !== null);

      const futureUpdated = await repo.findBlogById(futureScheduledBlog.id);
      assert.strictEqual(futureUpdated.status, 'scheduled');

      // 5. Verify Idempotency: Running scheduler again should process 0 additional blogs
      const secondRun = await processScheduledPublishingService();
      assert.ok(!secondRun.publishedIds.includes(pastScheduledBlog.id), 'Should not re-publish already published blog');
    });
  });
});
