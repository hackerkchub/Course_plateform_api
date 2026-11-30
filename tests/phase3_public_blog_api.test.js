import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { getPool } from '../src/config/db.js';
import * as blogRepo from '../src/modules/blogs/blog.repository.js';
import * as blogService from '../src/modules/blogs/blog.service.js';

describe('Guidexa Blog Module — Phase 3 Public API Verification', () => {
  let pool;
  let testCategoryId;
  let testCategorySlug;
  let testTagId1;
  let testTagId2;
  let publishedBlogId;
  let publishedBlogSlug;
  let draftBlogSlug;
  let pendingBlogSlug;
  let futureScheduledBlogSlug;
  let archivedBlogSlug;
  let deletedBlogSlug;

  before(async () => {
    pool = getPool();

    // 1. Create a dedicated test category
    testCategorySlug = `test-cat-p3-${Date.now()}`;
    const cat = await blogRepo.createCategory({
      name: 'Phase 3 Test Category',
      slug: testCategorySlug,
      description: 'Used for testing public API filters',
      is_active: 1,
      display_order: 1,
    });
    testCategoryId = cat.id;

    // 2. Create dedicated tags
    const [t1, t2] = await blogRepo.findOrCreateTags([`tag-alpha-${Date.now()}`, `tag-beta-${Date.now()}`]);
    testTagId1 = t1;
    testTagId2 = t2;

    // 3. Create published blog in the past
    publishedBlogSlug = `public-live-blog-${Date.now()}`;
    publishedBlogId = await blogRepo.createBlog({
      title: 'Mastering Full Stack Development with Guidexa',
      slug: publishedBlogSlug,
      excerpt: 'A comprehensive deep dive into scalable cloud systems.',
      content: '<p>Learn everything from database design to modern React performance.</p>',
      category_id: testCategoryId,
      author_type: 'admin',
      status: 'published',
      published_at: new Date(Date.now() - 3600000), // 1 hour ago
      reading_time_minutes: 6,
    });
    await blogRepo.setTagsForBlog(publishedBlogId, [testTagId1, testTagId2]);

    // 4. Create draft blog
    draftBlogSlug = `draft-hidden-blog-${Date.now()}`;
    await blogRepo.createBlog({
      title: 'Secret Draft Article',
      slug: draftBlogSlug,
      excerpt: 'Should never appear in public listings or by slug.',
      content: '<p>Secret content</p>',
      category_id: testCategoryId,
      author_type: 'admin',
      status: 'draft',
    });

    // 5. Create pending review blog
    pendingBlogSlug = `pending-review-blog-${Date.now()}`;
    await blogRepo.createBlog({
      title: 'Pending Editorial Review Article',
      slug: pendingBlogSlug,
      excerpt: 'Should never appear in public listings or by slug.',
      content: '<p>Pending content</p>',
      category_id: testCategoryId,
      author_type: 'instructor',
      status: 'pending_review',
    });

    // 6. Create future scheduled blog
    futureScheduledBlogSlug = `future-scheduled-blog-${Date.now()}`;
    await blogRepo.createBlog({
      title: 'Future Scheduled Blog',
      slug: futureScheduledBlogSlug,
      excerpt: 'Should not be accessible until published_at time arrives.',
      content: '<p>Future content</p>',
      category_id: testCategoryId,
      author_type: 'admin',
      status: 'scheduled',
      scheduled_publish_at: new Date(Date.now() + 86400000), // tomorrow
    });

    // 7. Create archived blog
    archivedBlogSlug = `archived-blog-${Date.now()}`;
    await blogRepo.createBlog({
      title: 'Old Archived Blog',
      slug: archivedBlogSlug,
      excerpt: 'Archived content must not be visible to public.',
      content: '<p>Archived content</p>',
      category_id: testCategoryId,
      author_type: 'admin',
      status: 'archived',
    });

    // 8. Create deleted blog (soft deleted)
    deletedBlogSlug = `deleted-blog-${Date.now()}`;
    const delId = await blogRepo.createBlog({
      title: 'Deleted Blog Article',
      slug: deletedBlogSlug,
      excerpt: 'Soft-deleted content must not appear.',
      content: '<p>Deleted</p>',
      category_id: testCategoryId,
      author_type: 'admin',
      status: 'published',
      published_at: new Date(Date.now() - 3600000),
    });
    await blogRepo.softDeleteBlog(delId);
  });

  after(async () => {
    // Clean up created test entities
    try {
      await pool.query('DELETE FROM blog_tag_relations WHERE blog_id IN (?, ?)', [publishedBlogId, 999999]);
      await pool.query('DELETE FROM blogs WHERE slug IN (?, ?, ?, ?, ?, ?)', [
        publishedBlogSlug,
        draftBlogSlug,
        pendingBlogSlug,
        futureScheduledBlogSlug,
        archivedBlogSlug,
        deletedBlogSlug,
      ]);
      if (testTagId1) await pool.query('DELETE FROM blog_tags WHERE id IN (?, ?)', [testTagId1, testTagId2]);
      if (testCategoryId) await pool.query('DELETE FROM blog_categories WHERE id = ?', [testCategoryId]);
    } catch {
      // Best effort cleanup
    } finally {
      await pool.end();
    }
  });

  test('1. Public listing only returns published, non-deleted, past-published blogs', async () => {
    const result = await blogService.getPublicBlogsService({ category: testCategorySlug });
    assert.ok(result.items.length >= 1, 'Should find at least the published blog');
    const slugs = result.items.map(b => b.slug);

    assert.ok(slugs.includes(publishedBlogSlug), 'Published blog should be in the public list');
    assert.ok(!slugs.includes(draftBlogSlug), 'Draft blog must NOT be in public list');
    assert.ok(!slugs.includes(pendingBlogSlug), 'Pending review blog must NOT be in public list');
    assert.ok(!slugs.includes(futureScheduledBlogSlug), 'Future scheduled blog must NOT be in public list');
    assert.ok(!slugs.includes(archivedBlogSlug), 'Archived blog must NOT be in public list');
    assert.ok(!slugs.includes(deletedBlogSlug), 'Deleted blog must NOT be in public list');

    // Verify tag array is attached on list items
    const publishedItem = result.items.find(b => b.slug === publishedBlogSlug);
    assert.ok(Array.isArray(publishedItem.tags), 'Tags should be attached to listed blogs');
    assert.strictEqual(publishedItem.tags.length, 2, 'Should have 2 tags attached');
  });

  test('2. Single article by slug enforces published-only access', async () => {
    // 2a. Published blog resolves successfully
    const blog = await blogService.getPublicBlogBySlugService(publishedBlogSlug);
    assert.strictEqual(blog.slug, publishedBlogSlug);
    assert.strictEqual(blog.title, 'Mastering Full Stack Development with Guidexa');
    assert.ok(Array.isArray(blog.tags));
    assert.strictEqual(blog.tags.length, 2);

    // 2b. Draft blog throws 404
    await assert.rejects(
      async () => blogService.getPublicBlogBySlugService(draftBlogSlug),
      { statusCode: 404 }
    );

    // 2c. Pending review blog throws 404
    await assert.rejects(
      async () => blogService.getPublicBlogBySlugService(pendingBlogSlug),
      { statusCode: 404 }
    );

    // 2d. Future scheduled blog throws 404
    await assert.rejects(
      async () => blogService.getPublicBlogBySlugService(futureScheduledBlogSlug),
      { statusCode: 404 }
    );

    // 2e. Archived blog throws 404
    await assert.rejects(
      async () => blogService.getPublicBlogBySlugService(archivedBlogSlug),
      { statusCode: 404 }
    );

    // 2f. Deleted blog throws 404
    await assert.rejects(
      async () => blogService.getPublicBlogBySlugService(deletedBlogSlug),
      { statusCode: 404 }
    );

    // 2g. Non-existent slug throws 404
    await assert.rejects(
      async () => blogService.getPublicBlogBySlugService('completely-non-existent-slug-xyz'),
      { statusCode: 404 }
    );
  });

  test('3. Search, category and tag filtering work seamlessly together', async () => {
    // Search by title keyword
    const searchRes = await blogService.getPublicBlogsService({
      search: 'Mastering',
      category: testCategorySlug,
    });
    assert.strictEqual(searchRes.items.length, 1);
    assert.strictEqual(searchRes.items[0].slug, publishedBlogSlug);

    // Filter by tag
    const [tagRow] = await pool.query('SELECT slug FROM blog_tags WHERE id = ?', [testTagId1]);
    const tagRes = await blogService.getPublicBlogsService({
      category: testCategorySlug,
      tag: tagRow[0].slug,
    });
    assert.strictEqual(tagRes.items.length, 1);
    assert.strictEqual(tagRes.items[0].slug, publishedBlogSlug);

    // Filter by non-matching search should yield empty items
    const emptyRes = await blogService.getPublicBlogsService({
      search: 'quantum-astrophysics-unmatched',
      category: testCategorySlug,
    });
    assert.strictEqual(emptyRes.items.length, 0);
  });

  test('4. Related blogs endpoint returns only published blogs', async () => {
    // Create a 2nd published blog in same category
    const relatedSlug = `related-blog-${Date.now()}`;
    const relatedId = await blogRepo.createBlog({
      title: 'Related Course Tips and Tricks',
      slug: relatedSlug,
      excerpt: 'Tips for learning with Guidexa.',
      content: '<p>Practical tips</p>',
      category_id: testCategoryId,
      author_type: 'admin',
      status: 'published',
      published_at: new Date(Date.now() - 1800000),
    });

    const relatedList = await blogService.getRelatedBlogsService(publishedBlogSlug);
    assert.ok(Array.isArray(relatedList));
    const slugs = relatedList.map(b => b.slug);
    assert.ok(slugs.includes(relatedSlug), 'Related blog in same category should be included');
    assert.ok(!slugs.includes(publishedBlogSlug), 'Self should not be in related list');
    assert.ok(!slugs.includes(draftBlogSlug), 'Draft must not be in related list');

    // Clean up
    await pool.query('DELETE FROM blogs WHERE id = ?', [relatedId]);
  });

  test('5. View count and Share count endpoints update counters', async () => {
    const beforeBlog = await blogRepo.findBlogBySlug(publishedBlogSlug);
    const initialViews = beforeBlog.view_count;
    const initialShares = beforeBlog.share_count;

    // View record
    const viewRes = await blogService.recordBlogViewService(publishedBlogSlug);
    assert.strictEqual(viewRes.viewed, true);

    // Share record
    const shareRes = await blogService.recordBlogShareService(publishedBlogSlug);
    assert.strictEqual(shareRes.shared, true);

    const afterBlog = await blogRepo.findBlogBySlug(publishedBlogSlug);
    assert.strictEqual(afterBlog.view_count, initialViews + 1);
    assert.strictEqual(afterBlog.share_count, initialShares + 1);
  });

  test('6. Public categories and tags return active public items', async () => {
    const categories = await blogService.getCategoriesService(false);
    assert.ok(Array.isArray(categories));
    const testCat = categories.find(c => c.id === testCategoryId);
    assert.ok(testCat, 'Active category should be returned in public categories list');

    const tags = await blogService.getPopularTagsService();
    assert.ok(Array.isArray(tags));
  });
});
