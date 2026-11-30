import { getPool } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import { generateSlug } from '../../utils/slug.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import * as repo from './blog.repository.js';

/**
 * ---------------------------------------------------------------------------
 * 1. Helper Utilities: Reading Time & Unique Slug Generation
 * ---------------------------------------------------------------------------
 */

/**
 * Calculates estimated reading time in minutes based on average 200 wpm.
 */
export function calculateReadingTime(content) {
  if (!content || typeof content !== 'string') return 1;
  const plainText = content.replace(/<[^>]*>/g, '').trim();
  const words = plainText.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

/**
 * Generates an URL-safe slug and guarantees uniqueness in the database.
 */
export async function resolveUniqueSlug(title, preferredSlug = null, existingBlogId = null, connection = null) {
  let baseSlug = generateSlug(preferredSlug || title);
  if (!baseSlug) {
    baseSlug = `article-${Date.now().toString(36)}`;
  }

  let candidate = baseSlug;
  let counter = 1;

  while (true) {
    const conflict = await repo.findBlogBySlugAnyStatus(candidate, existingBlogId, connection);
    if (!conflict) {
      return candidate;
    }
    counter++;
    candidate = `${baseSlug}-${counter}`;
  }
}

/**
 * ---------------------------------------------------------------------------
 * 2. Status Transition State Machine
 * ---------------------------------------------------------------------------
 */

export const ALLOWED_TRANSITIONS = {
  draft: ['pending_review', 'published', 'scheduled', 'archived'],
  pending_review: ['approved', 'rejected', 'draft'],
  rejected: ['draft', 'pending_review', 'archived'],
  approved: ['published', 'scheduled', 'draft', 'archived'],
  scheduled: ['published', 'draft', 'archived'],
  published: ['draft', 'archived'],
  archived: ['draft'],
};

export function validateStatusTransition(currentStatus, targetStatus, userRole) {
  if (currentStatus === targetStatus) return true;

  const validNext = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!validNext.includes(targetStatus)) {
    throw new AppError(
      `Invalid status transition from '${currentStatus}' to '${targetStatus}'`,
      400
    );
  }

  // Instructors can only submit for review, withdraw to draft, or resubmit rejected articles
  if (userRole === 'instructor') {
    const instructorAllowed = [
      { from: 'draft', to: 'pending_review' },
      { from: 'pending_review', to: 'draft' },
      { from: 'rejected', to: 'draft' },
      { from: 'rejected', to: 'pending_review' },
    ];

    const isPermitted = instructorAllowed.some(t => t.from === currentStatus && t.to === targetStatus);
    if (!isPermitted) {
      throw new AppError(
        `Instructors are not authorized to transition an article directly to '${targetStatus}'. Editorial approval is required.`,
        403
      );
    }
  }

  return true;
}

/**
 * ---------------------------------------------------------------------------
 * 3. Public Blog Services
 * ---------------------------------------------------------------------------
 */

export async function getPublicBlogsService(query = {}) {
  const result = await repo.listPublicBlogs(query);
  return result;
}

export async function getPublicFeaturedBlogsService() {
  const result = await repo.listPublicBlogs({ is_featured: true, limit: 5 });
  return result.items;
}

export async function getPublicBlogBySlugService(slug) {
  const blog = await repo.findBlogBySlug(slug);
  if (!blog) {
    throw new AppError('Article not found', 404);
  }

  // Public visitors can only view published and non-deleted articles
  if (blog.status !== 'published' || (blog.published_at && new Date(blog.published_at) > new Date())) {
    throw new AppError('Article is not currently available to the public', 404);
  }

  // Atomically increment view count asynchronously without blocking response
  repo.incrementViewCount(blog.id).catch(() => {});

  return blog;
}

export async function getRelatedBlogsService(slug) {
  const blog = await repo.findBlogBySlug(slug);
  if (!blog) {
    throw new AppError('Article not found', 404);
  }
  return await repo.findRelatedBlogs(blog.id, blog.category?.id, 3);
}

export async function recordBlogShareService(slug) {
  const blog = await repo.findBlogBySlug(slug);
  if (!blog || blog.status !== 'published') {
    throw new AppError('Article not found', 404);
  }
  await repo.incrementShareCount(blog.id);
  return { shared: true };
}

export async function recordBlogViewService(slug) {
  const blog = await repo.findBlogBySlug(slug);
  if (!blog || blog.status !== 'published') {
    throw new AppError('Article not found', 404);
  }
  await repo.incrementViewCount(blog.id);
  return { viewed: true };
}

/**
 * ---------------------------------------------------------------------------
 * 4. Authoring Services (Common, Admin & Instructor)
 * ---------------------------------------------------------------------------
 */

export async function createBlogService({ data, user, ip = null }) {
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const isInstructor = user.role === 'instructor';
    const authorType = isInstructor ? 'instructor' : 'admin';

    // Verify category if provided
    if (data.category_id) {
      const cat = await repo.findCategoryById(data.category_id, conn);
      if (!cat) throw new AppError('Selected blog category does not exist', 400);
    }

    // Slug resolution
    const uniqueSlug = await resolveUniqueSlug(data.title, data.slug, null, conn);

    // Initial status assignment
    let initialStatus = 'draft';
    let publishedAt = null;
    let scheduledAt = null;

    if (isInstructor) {
      // Instructors can only create as draft or immediately submit for review
      if (data.status === 'pending_review') {
        initialStatus = 'pending_review';
      }
    } else {
      // Admins have full immediate authority
      if (data.status === 'published') {
        initialStatus = 'published';
        publishedAt = new Date();
      } else if (data.status === 'scheduled') {
        if (!data.scheduled_publish_at) {
          throw new AppError('scheduled_publish_at is required when status is scheduled', 400);
        }
        const parsedDate = new Date(data.scheduled_publish_at);
        if (isNaN(parsedDate.getTime())) {
          throw new AppError('Invalid scheduled_publish_at date format', 400);
        }
        initialStatus = 'scheduled';
        scheduledAt = parsedDate;
      } else if (data.status) {
        initialStatus = data.status;
      }
    }

    const readingTime = calculateReadingTime(data.content);

    // Resolve author and instructor profile linkage
    let instructorId = null;
    let authorId = user.id;
    let authorNameSnapshot = user.name;
    let finalAuthorType = authorType;

    if (isInstructor) {
      const [instRows] = await conn.query('SELECT id FROM instructors WHERE user_id = ? LIMIT 1', [user.id]);
      instructorId = instRows[0]?.id || null;
    } else if (data.author_id) {
      const [authorRows] = await conn.query('SELECT id, name, role FROM users WHERE id = ? LIMIT 1', [data.author_id]);
      if (authorRows[0]) {
        authorId = authorRows[0].id;
        authorNameSnapshot = authorRows[0].name;
        finalAuthorType = authorRows[0].role === 'instructor' ? 'instructor' : 'admin';
        if (finalAuthorType === 'instructor') {
          const [instRows] = await conn.query('SELECT id FROM instructors WHERE user_id = ? LIMIT 1', [authorId]);
          instructorId = instRows[0]?.id || null;
        }
      }
    }

    const blogId = await repo.createBlog({
      title: data.title,
      slug: uniqueSlug,
      excerpt: data.excerpt,
      content: data.content,
      featured_image: data.featured_image,
      featured_image_alt: data.featured_image_alt,
      category_id: data.category_id,
      author_id: authorId,
      author_type: finalAuthorType,
      author_name_snapshot: authorNameSnapshot,
      instructor_id: instructorId,
      status: initialStatus,
      is_featured: isInstructor ? false : Boolean(data.is_featured),
      reading_time_minutes: readingTime,
      published_at: publishedAt,
      scheduled_publish_at: scheduledAt,
      seo_title: data.seo_title,
      seo_description: data.seo_description,
      seo_keywords: data.seo_keywords,
      canonical_url: data.canonical_url,
      og_image_url: data.og_image_url,
    }, conn);

    // Process Tags
    if (data.tags && data.tags.length > 0) {
      const tagIds = await repo.findOrCreateTags(data.tags, conn);
      await repo.setTagsForBlog(blogId, tagIds, conn);
    }

    // Log Review History
    const historyAction = initialStatus === 'published' ? 'published' : initialStatus === 'scheduled' ? 'scheduled' : initialStatus === 'pending_review' ? 'submitted' : 'created';
    const historyNotes = initialStatus === 'published' ? 'Published immediately by administrator' : initialStatus === 'scheduled' ? `Scheduled for publication at ${scheduledAt.toISOString()}` : initialStatus === 'pending_review' ? 'Submitted for editorial review upon creation' : 'Article created';

    await repo.createReviewHistory({
      blog_id: blogId,
      actor_id: user.id,
      action: historyAction,
      previous_status: 'none',
      new_status: initialStatus,
      notes: historyNotes,
    }, conn);

    // System Audit Log
    await createAuditLog({
      actor_id: user.id,
      action: 'blog.create',
      entity_type: 'blog',
      entity_id: blogId,
      new_value: { title: data.title, slug: uniqueSlug, status: initialStatus },
      ip_address: ip,
      connection: conn,
    });

    await conn.commit();
    return await repo.findBlogById(blogId);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function updateBlogService({ id, data, user, ip = null }) {
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const existing = await repo.findBlogById(id, conn);
    if (!existing) {
      throw new AppError('Article not found', 404);
    }

    const isInstructor = user.role === 'instructor';

    // Instructor Ownership Guard
    if (isInstructor) {
      if (existing.author.id !== user.id) {
        throw new AppError('Forbidden: You are not authorized to edit this article', 403);
      }
      // Instructors cannot edit articles currently under pending_review or already published
      if (existing.status === 'pending_review') {
        throw new AppError('Article is currently locked under review. Please withdraw to draft before making changes.', 400);
      }
      if (existing.status === 'published') {
        throw new AppError('Published articles cannot be directly edited by instructors. Contact an administrator.', 403);
      }
    }

    // Validate category if updating
    if (data.category_id !== undefined && data.category_id !== null) {
      const cat = await repo.findCategoryById(data.category_id, conn);
      if (!cat) throw new AppError('Selected blog category does not exist', 400);
    }

    // Slug update resolution
    let finalSlug = existing.slug;
    if (data.slug && data.slug !== existing.slug) {
      finalSlug = await resolveUniqueSlug(data.title || existing.title, data.slug, id, conn);
    } else if (data.title && data.title !== existing.title && !data.slug && existing.status === 'draft') {
      // Auto-update slug if draft title changes and no explicit slug provided
      finalSlug = await resolveUniqueSlug(data.title, null, id, conn);
    }

    // Status transition handling
    let newStatus = existing.status;
    let publishedAt = existing.published_at ? new Date(existing.published_at) : null;
    let scheduledAt = existing.scheduled_publish_at ? new Date(existing.scheduled_publish_at) : null;

    if (data.status && data.status !== existing.status) {
      validateStatusTransition(existing.status, data.status, user.role);
      newStatus = data.status;

      if (newStatus === 'published' && !publishedAt) {
        publishedAt = new Date();
      } else if (newStatus === 'scheduled') {
        if (!data.scheduled_publish_at && !existing.scheduled_publish_at) {
          throw new AppError('scheduled_publish_at is required when scheduling publication', 400);
        }
        scheduledAt = new Date(data.scheduled_publish_at || existing.scheduled_publish_at);
      }
    }

    let readingTime = existing.reading_time_minutes;
    if (data.content && data.content !== existing.content) {
      readingTime = calculateReadingTime(data.content);
    }

    await repo.updateBlog(id, {
      ...data,
      slug: finalSlug,
      status: newStatus,
      reading_time_minutes: readingTime,
      published_at: publishedAt,
      scheduled_publish_at: scheduledAt,
      is_featured: isInstructor ? existing.is_featured : (data.is_featured !== undefined ? Boolean(data.is_featured) : existing.is_featured),
    }, conn);

    // Update tags if provided
    if (data.tags !== undefined) {
      const tagIds = await repo.findOrCreateTags(data.tags, conn);
      await repo.setTagsForBlog(id, tagIds, conn);
    }

    // Log review history if status changed
    if (newStatus !== existing.status) {
      let historyAction = 'resubmitted';
      let notes = `Status changed from ${existing.status} to ${newStatus}`;

      if (newStatus === 'pending_review') {
        historyAction = existing.status === 'rejected' ? 'resubmitted' : 'submitted';
        notes = 'Submitted for editorial review';
      } else if (newStatus === 'published') {
        historyAction = 'published';
        notes = 'Published by administrator';
      } else if (newStatus === 'approved') {
        historyAction = 'approved';
        notes = 'Approved by administrator';
      } else if (newStatus === 'rejected') {
        historyAction = 'rejected';
        notes = data.rejection_reason || 'Rejected by administrator';
      } else if (newStatus === 'scheduled') {
        historyAction = 'scheduled';
        notes = `Publication scheduled for ${scheduledAt ? scheduledAt.toISOString() : 'future date'}`;
      } else if (newStatus === 'archived') {
        historyAction = 'archived';
        notes = 'Article archived by administrator';
      } else if (newStatus === 'draft' && existing.status === 'published') {
        historyAction = 'unpublished';
        notes = 'Unpublished back to draft';
      }

      await repo.createReviewHistory({
        blog_id: id,
        actor_id: user.id,
        action: historyAction,
        previous_status: existing.status,
        new_status: newStatus,
        notes,
      }, conn);
    }

    await createAuditLog({
      actor_id: user.id,
      action: 'blog.update',
      entity_type: 'blog',
      entity_id: id,
      old_value: { title: existing.title, status: existing.status },
      new_value: { title: data.title || existing.title, status: newStatus },
      ip_address: ip,
      connection: conn,
    });

    await conn.commit();
    return await repo.findBlogById(id);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * ---------------------------------------------------------------------------
 * 5. Instructor Workflow Services
 * ---------------------------------------------------------------------------
 */

export async function submitBlogForReviewService({ id, user, notes = null, ip = null }) {
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const blog = await repo.findBlogById(id, conn);
    if (!blog) throw new AppError('Article not found', 404);

    if (user.role === 'instructor' && blog.author.id !== user.id) {
      throw new AppError('Forbidden: You can only submit your own articles', 403);
    }

    if (blog.status === 'pending_review') {
      throw new AppError('Article is already pending review', 400);
    }

    if (blog.status === 'published') {
      throw new AppError('Article is already published', 400);
    }

    // Content completeness check before review
    if (!blog.content || blog.content.trim().length < 50) {
      throw new AppError('Cannot submit article: content must have at least 50 characters', 400);
    }

    await repo.updateBlog(id, {
      status: 'pending_review',
      rejection_reason: null, // clear previous rejection notes
    }, conn);

    await repo.createReviewHistory({
      blog_id: id,
      actor_id: user.id,
      action: blog.status === 'rejected' ? 'resubmitted' : 'submitted',
      previous_status: blog.status,
      new_status: 'pending_review',
      notes: notes || 'Article submitted by instructor for editorial review',
    }, conn);

    await createAuditLog({
      actor_id: user.id,
      action: 'blog.submit_review',
      entity_type: 'blog',
      entity_id: id,
      new_value: { status: 'pending_review', notes },
      ip_address: ip,
      connection: conn,
    });

    await conn.commit();
    return await repo.findBlogById(id);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * ---------------------------------------------------------------------------
 * 6. Admin Editorial & Review Services
 * ---------------------------------------------------------------------------
 */

export async function reviewBlogSubmissionService({ id, action, rejection_reason = null, publish_now = true, user, ip = null }) {
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const blog = await repo.findBlogById(id, conn);
    if (!blog) throw new AppError('Article not found', 404);

    if (blog.status !== 'pending_review') {
      throw new AppError(`Article is in status '${blog.status}'. Only 'pending_review' articles can be moderated`, 400);
    }

    if (action === 'reject') {
      if (!rejection_reason || rejection_reason.trim().length < 3) {
        throw new AppError('A clear rejection reason of at least 3 characters is mandatory', 400);
      }

      await repo.updateBlog(id, {
        status: 'rejected',
        reviewed_by: user.id,
        reviewed_at: new Date(),
        rejection_reason: rejection_reason.trim(),
      }, conn);

      await repo.createReviewHistory({
        blog_id: id,
        actor_id: user.id,
        action: 'rejected',
        previous_status: 'pending_review',
        new_status: 'rejected',
        notes: rejection_reason.trim(),
      }, conn);

      await createAuditLog({
        actor_id: user.id,
        action: 'blog.reject',
        entity_type: 'blog',
        entity_id: id,
        new_value: { status: 'rejected', rejection_reason: rejection_reason.trim() },
        ip_address: ip,
        connection: conn,
      });
    } else if (action === 'approve') {
      const finalStatus = publish_now ? 'published' : 'approved';
      const publishedAt = publish_now ? new Date() : null;

      await repo.updateBlog(id, {
        status: finalStatus,
        reviewed_by: user.id,
        reviewed_at: new Date(),
        published_at: publishedAt,
        rejection_reason: null,
      }, conn);

      await repo.createReviewHistory({
        blog_id: id,
        actor_id: user.id,
        action: publish_now ? 'published' : 'approved',
        previous_status: 'pending_review',
        new_status: finalStatus,
        notes: publish_now ? 'Approved and published immediately by administrator' : 'Approved by administrator; awaiting publication trigger',
      }, conn);

      await createAuditLog({
        actor_id: user.id,
        action: publish_now ? 'blog.publish' : 'blog.approve',
        entity_type: 'blog',
        entity_id: id,
        new_value: { status: finalStatus, published_at: publishedAt },
        ip_address: ip,
        connection: conn,
      });
    } else {
      throw new AppError("Action must be 'approve' or 'reject'", 400);
    }

    await conn.commit();
    return await repo.findBlogById(id);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function publishBlogService({ id, user, ip = null }) {
  const existing = await repo.findBlogById(id);
  if (!existing) throw new AppError('Article not found', 404);

  if (existing.status === 'published') {
    return existing; // Idempotent
  }

  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    await repo.updateBlog(id, {
      status: 'published',
      published_at: existing.published_at || new Date(),
      reviewed_by: user.id,
      reviewed_at: new Date(),
    }, conn);

    await repo.createReviewHistory({
      blog_id: id,
      actor_id: user.id,
      action: 'published',
      previous_status: existing.status,
      new_status: 'published',
      notes: 'Published by administrator',
    }, conn);

    await createAuditLog({
      actor_id: user.id,
      action: 'blog.publish',
      entity_type: 'blog',
      entity_id: id,
      new_value: { status: 'published' },
      ip_address: ip,
      connection: conn,
    });

    await conn.commit();
    return await repo.findBlogById(id);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function unpublishBlogService({ id, user, ip = null }) {
  const existing = await repo.findBlogById(id);
  if (!existing) throw new AppError('Article not found', 404);

  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    await repo.updateBlog(id, {
      status: 'draft',
    }, conn);

    await repo.createReviewHistory({
      blog_id: id,
      actor_id: user.id,
      action: 'unpublished',
      previous_status: existing.status,
      new_status: 'draft',
      notes: 'Unpublished by administrator back to draft',
    }, conn);

    await createAuditLog({
      actor_id: user.id,
      action: 'blog.unpublish',
      entity_type: 'blog',
      entity_id: id,
      new_value: { status: 'draft' },
      ip_address: ip,
      connection: conn,
    });

    await conn.commit();
    return await repo.findBlogById(id);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function deleteBlogService({ id, user, ip = null }) {
  const existing = await repo.findBlogById(id);
  if (!existing) throw new AppError('Article not found', 404);

  // Instructor ownership check
  if (user.role === 'instructor') {
    if (existing.author.id !== user.id) {
      throw new AppError('Forbidden: You can only delete your own articles', 403);
    }
    if (existing.status === 'published') {
      throw new AppError('Forbidden: Instructors cannot delete published articles. Contact an administrator.', 403);
    }
  }

  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    await repo.softDeleteBlog(id, conn);

    await createAuditLog({
      actor_id: user.id,
      action: 'blog.delete',
      entity_type: 'blog',
      entity_id: id,
      old_value: { title: existing.title, status: existing.status },
      ip_address: ip,
      connection: conn,
    });

    await conn.commit();
    return { success: true, message: 'Article deleted successfully' };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * ---------------------------------------------------------------------------
 * 7. Scheduled Publishing Engine (Executed by Cron Job)
 * ---------------------------------------------------------------------------
 */

export async function processScheduledPublishingService() {
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const eligibleBlogs = await repo.findEligibleScheduledBlogs(conn);
    const publishedIds = [];

    for (const blog of eligibleBlogs) {
      await conn.query(
        `UPDATE blogs 
         SET status = 'published', 
             published_at = COALESCE(scheduled_publish_at, NOW()) 
         WHERE id = ? AND status = 'scheduled'`,
        [blog.id]
      );

      await repo.createReviewHistory({
        blog_id: blog.id,
        actor_id: null,
        action: 'published',
        previous_status: 'scheduled',
        new_status: 'published',
        notes: `Automatically published by scheduler at ${new Date().toISOString()}`,
      }, conn);

      publishedIds.push(blog.id);
    }

    await conn.commit();
    return { processedCount: publishedIds.length, publishedIds };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * ---------------------------------------------------------------------------
 * 8. Category & Tag Services
 * ---------------------------------------------------------------------------
 */

export async function getCategoriesService(includeInactive = false) {
  return await repo.listCategories(includeInactive);
}

export async function createCategoryService(data) {
  const slug = generateSlug(data.slug || data.name);
  const existing = await repo.findCategoryBySlug(slug);
  if (existing) {
    throw new AppError('A category with this slug already exists', 409);
  }
  return await repo.createCategory({ ...data, slug });
}

export async function updateCategoryService(id, data) {
  const existing = await repo.findCategoryById(id);
  if (!existing) throw new AppError('Category not found', 404);

  let slug = existing.slug;
  if (data.slug && data.slug !== existing.slug) {
    slug = generateSlug(data.slug);
    const conflict = await repo.findCategoryBySlug(slug);
    if (conflict && conflict.id !== Number(id)) {
      throw new AppError('A category with this slug already exists', 409);
    }
  }

  return await repo.updateCategory(id, { ...data, slug });
}

export async function deleteCategoryService(id) {
  const existing = await repo.findCategoryById(id);
  if (!existing) throw new AppError('Category not found', 404);

  const pool = getPool();
  const [articles] = await pool.query(
    'SELECT COUNT(*) AS total FROM blogs WHERE category_id = ? AND deleted_at IS NULL',
    [Number(id)]
  );
  const count = Number(articles[0]?.total || 0);
  if (count > 0) {
    throw new AppError(
      `Cannot delete category: ${count} article(s) are associated with it. Please reassign or deactivate the category instead.`,
      400
    );
  }

  return await repo.deleteCategory(id);
}

export async function getPopularTagsService() {
  return await repo.listPopularTags(20);
}

export async function getAdminTagsService(query = {}) {
  return await repo.listAdminTags(query);
}

export async function createTagService(data) {
  const cleanName = data.name?.trim();
  if (!cleanName || cleanName.length < 2) {
    throw new AppError('Tag name must be at least 2 characters', 400);
  }
  const existing = await repo.findTagBySlug(data.slug || cleanName);
  if (existing) {
    throw new AppError(`Tag with name or slug '${existing.name}' already exists`, 409);
  }
  return await repo.createTag(data);
}

export async function updateTagService(id, data) {
  const existing = await repo.findTagById(id);
  if (!existing) throw new AppError('Tag not found', 404);

  if (data.slug) {
    const conflict = await repo.findTagBySlug(data.slug);
    if (conflict && Number(conflict.id) !== Number(id)) {
      throw new AppError(`Tag with slug '${data.slug}' already exists`, 409);
    }
  }

  return await repo.updateTag(id, data);
}

export async function deleteTagService(id) {
  const existing = await repo.findTagById(id);
  if (!existing) throw new AppError('Tag not found', 404);

  if (existing.blog_count > 0) {
    throw new AppError(
      `Cannot delete tag: ${existing.blog_count} article(s) are associated with it. Remove the tag from those articles before deleting.`,
      400
    );
  }

  return await repo.deleteTag(id);
}

export async function getAdminBlogAuthorsService() {
  return await repo.listAdminBlogAuthors();
}
