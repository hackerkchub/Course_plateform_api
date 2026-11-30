import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { handleSingleUpload } from '../uploads/upload.controller.js';
import { processUpload } from '../uploads/upload.service.js';
import { sendSuccess, sendError } from '../../utils/response.js';

import {
  createBlogCategorySchema,
  updateBlogCategorySchema,
  createBlogTagSchema,
  createBlogSchema,
  updateBlogSchema,
  reviewBlogSchema,
  submitBlogSchema,
  listBlogsQuerySchema,
} from './blog.validation.js';

import * as controller from './blog.controller.js';

/**
 * ---------------------------------------------------------------------------
 * 1. Public Blog Router (Mounted at /api/blogs in app.js)
 * ---------------------------------------------------------------------------
 */
export const blogPublicRoutes = Router();

blogPublicRoutes.get('/', validateQuery(listBlogsQuerySchema), controller.getPublicBlogs);
blogPublicRoutes.get('/featured', controller.getPublicFeaturedBlogs);
blogPublicRoutes.get('/categories', controller.getPublicCategories);
blogPublicRoutes.get('/tags', controller.getPublicTags);
blogPublicRoutes.get('/:slug', controller.getPublicBlogBySlug);
blogPublicRoutes.get('/:slug/related', controller.getRelatedBlogs);
blogPublicRoutes.post('/:slug/share', controller.recordBlogShare);
blogPublicRoutes.post('/:slug/view', controller.recordBlogView);

/**
 * ---------------------------------------------------------------------------
 * 2. Instructor Blog Router (Mounted at /api/instructor/blogs in app.js)
 * Guard: authenticate, authorize('instructor', 'admin', 'super_admin')
 * ---------------------------------------------------------------------------
 */
export const blogInstructorRoutes = Router();
blogInstructorRoutes.use(authenticate, authorize('instructor', 'admin', 'super_admin'));

blogInstructorRoutes.get('/', validateQuery(listBlogsQuerySchema), controller.getInstructorBlogs);
blogInstructorRoutes.post('/', validateBody(createBlogSchema), controller.createInstructorBlog);
blogInstructorRoutes.get('/categories', controller.getPublicCategories);
blogInstructorRoutes.get('/tags', controller.getPublicTags);

// Image upload for instructors (featured/in-body article images)
blogInstructorRoutes.post('/upload-image', handleSingleUpload, async (req, res, next) => {
  try {
    if (!req.file) {
      return sendError(res, 'No image file uploaded', [], 400);
    }
    const ip = req.ip || req.socket?.remoteAddress;
    const result = await processUpload({
      file: req.file,
      purpose: 'image',
      user: req.user,
      ip,
    });
    return sendSuccess(res, 'Image uploaded successfully', result, 201);
  } catch (error) {
    next(error);
  }
});

blogInstructorRoutes.get('/:id', controller.getInstructorBlogById);
blogInstructorRoutes.patch('/:id', validateBody(updateBlogSchema), controller.updateInstructorBlog);
blogInstructorRoutes.post('/:id/submit', validateBody(submitBlogSchema), controller.submitBlogForReview);
blogInstructorRoutes.delete('/:id', controller.deleteInstructorBlog);

/**
 * ---------------------------------------------------------------------------
 * 3. Admin Blog Router (Mounted at /api/admin/blogs in app.js)
 * Guard: authenticate, authorize('admin', 'super_admin')
 * ---------------------------------------------------------------------------
 */
export const blogAdminRoutes = Router();
blogAdminRoutes.use(authenticate, authorize('admin', 'super_admin'));

blogAdminRoutes.get('/', validateQuery(listBlogsQuerySchema), controller.getAdminBlogs);
blogAdminRoutes.post('/', validateBody(createBlogSchema), controller.createAdminBlog);

// Category Management
blogAdminRoutes.get('/categories', controller.getAdminCategories);
blogAdminRoutes.post('/categories', validateBody(createBlogCategorySchema), controller.createAdminCategory);
blogAdminRoutes.patch('/categories/:id', validateBody(updateBlogCategorySchema), controller.updateAdminCategory);
blogAdminRoutes.delete('/categories/:id', controller.deleteAdminCategory);

// Tag Management
blogAdminRoutes.get('/tags', controller.getAdminTags);
blogAdminRoutes.post('/tags', validateBody(createBlogTagSchema), controller.createAdminTag);
blogAdminRoutes.patch('/tags/:id', controller.updateAdminTag);
blogAdminRoutes.delete('/tags/:id', controller.deleteAdminTag);

// Author List for Admin Filter Dropdown
blogAdminRoutes.get('/authors', controller.getAdminBlogAuthors);

// Article operations
blogAdminRoutes.get('/:id', controller.getAdminBlogById);
blogAdminRoutes.patch('/:id', validateBody(updateBlogSchema), controller.updateAdminBlog);
blogAdminRoutes.post('/:id/review', validateBody(reviewBlogSchema), controller.reviewBlogSubmission);
blogAdminRoutes.post('/:id/publish', controller.publishBlog);
blogAdminRoutes.post('/:id/unpublish', controller.unpublishBlog);
blogAdminRoutes.delete('/:id', controller.deleteAdminBlog);

export default {
  blogPublicRoutes,
  blogInstructorRoutes,
  blogAdminRoutes,
};
