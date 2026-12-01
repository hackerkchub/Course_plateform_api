import { sendSuccess, sendPaginated } from '../../utils/response.js';
import logger from '../../config/logger.js';
import * as service from './blog.service.js';
import * as repo from './blog.repository.js';

function logAdminBlogError(action, req, error) {
  if (!error?.statusCode) {
    logger.error({
      msg: `[AdminBlogController] ${action} failed`,
      error: error?.message,
      code: error?.code || undefined,
      errno: error?.errno || undefined,
      sqlState: error?.sqlState || undefined,
      url: req.originalUrl,
      method: req.method,
      adminId: req.user?.id || null,
    });
  }
}

/**
 * ---------------------------------------------------------------------------
 * Public Blog Controllers
 * ---------------------------------------------------------------------------
 */

export async function getPublicBlogs(req, res, next) {
  try {
    const result = await service.getPublicBlogsService(req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (error) {
    next(error);
  }
}

export async function getPublicFeaturedBlogs(req, res, next) {
  try {
    const blogs = await service.getPublicFeaturedBlogsService();
    return sendSuccess(res, 'Featured articles retrieved successfully', blogs, 200);
  } catch (error) {
    next(error);
  }
}

export async function getPublicBlogBySlug(req, res, next) {
  try {
    const blog = await service.getPublicBlogBySlugService(req.params.slug);
    return sendSuccess(res, 'Article retrieved successfully', blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function getRelatedBlogs(req, res, next) {
  try {
    const related = await service.getRelatedBlogsService(req.params.slug);
    return sendSuccess(res, 'Related articles retrieved successfully', related, 200);
  } catch (error) {
    next(error);
  }
}

export async function recordBlogShare(req, res, next) {
  try {
    const result = await service.recordBlogShareService(req.params.slug);
    return sendSuccess(res, 'Share recorded successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export async function recordBlogView(req, res, next) {
  try {
    const result = await service.recordBlogViewService(req.params.slug);
    return sendSuccess(res, 'View recorded successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export async function getPublicCategories(req, res, next) {
  try {
    const categories = await service.getCategoriesService(false);
    return sendSuccess(res, 'Categories retrieved successfully', categories, 200);
  } catch (error) {
    next(error);
  }
}

export async function getPublicTags(req, res, next) {
  try {
    const tags = await service.getPopularTagsService();
    return sendSuccess(res, 'Tags retrieved successfully', tags, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * ---------------------------------------------------------------------------
 * Instructor Blog Controllers
 * ---------------------------------------------------------------------------
 */

export async function getInstructorBlogs(req, res, next) {
  try {
    const result = await repo.listInstructorBlogs(req.user.id, req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (error) {
    next(error);
  }
}

export async function getInstructorBlogById(req, res, next) {
  try {
    const blog = await repo.findBlogById(req.params.id);
    if (!blog || (req.user.role === 'instructor' && blog.author.id !== req.user.id)) {
      return res.status(404).json({ success: false, message: 'Article not found' });
    }
    const history = await repo.getReviewHistoryForBlog(blog.id);
    return sendSuccess(res, 'Article retrieved successfully', { ...blog, review_history: history }, 200);
  } catch (error) {
    next(error);
  }
}

export async function createInstructorBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.createBlogService({
      data: req.body,
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article draft created successfully', blog, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateInstructorBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.updateBlogService({
      id: Number(req.params.id),
      data: req.body,
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article updated successfully', blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function submitBlogForReview(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.submitBlogForReviewService({
      id: Number(req.params.id),
      user: req.user,
      notes: req.body.notes || null,
      ip,
    });
    return sendSuccess(res, 'Article submitted for review successfully', blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteInstructorBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const result = await service.deleteBlogService({
      id: Number(req.params.id),
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article deleted successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

/**
 * ---------------------------------------------------------------------------
 * Admin Blog Controllers
 * ---------------------------------------------------------------------------
 */

export async function getAdminBlogs(req, res, next) {
  try {
    const result = await repo.listAdminBlogs(req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (error) {
    logAdminBlogError('getAdminBlogs', req, error);
    next(error);
  }
}

export async function getAdminBlogById(req, res, next) {
  try {
    const blog = await repo.findBlogById(req.params.id);
    if (!blog) {
      return res.status(404).json({ success: false, message: 'Article not found' });
    }
    const history = await repo.getReviewHistoryForBlog(blog.id);
    return sendSuccess(res, 'Article retrieved successfully', { ...blog, review_history: history }, 200);
  } catch (error) {
    next(error);
  }
}

export async function createAdminBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.createBlogService({
      data: req.body,
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article created successfully', blog, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateAdminBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.updateBlogService({
      id: Number(req.params.id),
      data: req.body,
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article updated successfully', blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function reviewBlogSubmission(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const { action, rejection_reason, publish_now } = req.body;
    const blog = await service.reviewBlogSubmissionService({
      id: Number(req.params.id),
      action,
      rejection_reason,
      publish_now: publish_now !== undefined ? Boolean(publish_now) : true,
      user: req.user,
      ip,
    });
    return sendSuccess(res, `Article ${action === 'approve' ? 'approved' : 'rejected'} successfully`, blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function publishBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.publishBlogService({
      id: Number(req.params.id),
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article published successfully', blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function unpublishBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const blog = await service.unpublishBlogService({
      id: Number(req.params.id),
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article unpublished back to draft successfully', blog, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteAdminBlog(req, res, next) {
  try {
    const ip = req.ip || req.socket?.remoteAddress;
    const result = await service.deleteBlogService({
      id: Number(req.params.id),
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Article deleted successfully', result, 200);
  } catch (error) {
    next(error);
  }
}

export async function getAdminCategories(req, res, next) {
  try {
    const categories = await service.getCategoriesService(true);
    return sendSuccess(res, 'Categories retrieved successfully', categories, 200);
  } catch (error) {
    logAdminBlogError('getAdminCategories', req, error);
    next(error);
  }
}

export async function createAdminCategory(req, res, next) {
  try {
    const category = await service.createCategoryService(req.body);
    return sendSuccess(res, 'Category created successfully', category, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateAdminCategory(req, res, next) {
  try {
    const category = await service.updateCategoryService(Number(req.params.id), req.body);
    return sendSuccess(res, 'Category updated successfully', category, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteAdminCategory(req, res, next) {
  try {
    await service.deleteCategoryService(Number(req.params.id));
    return sendSuccess(res, 'Category deleted successfully', {}, 200);
  } catch (error) {
    next(error);
  }
}

export async function getAdminTags(req, res, next) {
  try {
    const result = await service.getAdminTagsService(req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (error) {
    next(error);
  }
}

export async function createAdminTag(req, res, next) {
  try {
    const tag = await service.createTagService(req.body);
    return sendSuccess(res, 'Tag created successfully', tag, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateAdminTag(req, res, next) {
  try {
    const tag = await service.updateTagService(Number(req.params.id), req.body);
    return sendSuccess(res, 'Tag updated successfully', tag, 200);
  } catch (error) {
    next(error);
  }
}

export async function deleteAdminTag(req, res, next) {
  try {
    await service.deleteTagService(Number(req.params.id));
    return sendSuccess(res, 'Tag deleted successfully', {}, 200);
  } catch (error) {
    next(error);
  }
}

export async function getAdminBlogAuthors(req, res, next) {
  try {
    const authors = await service.getAdminBlogAuthorsService();
    return sendSuccess(res, 'Blog authors retrieved successfully', authors, 200);
  } catch (error) {
    logAdminBlogError('getAdminBlogAuthors', req, error);
    next(error);
  }
}
