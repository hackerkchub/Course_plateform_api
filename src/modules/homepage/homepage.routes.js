import express from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize, authorizePermission } from '../../middleware/authorize.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import {
  homepageIdParamSchema,
  updateHomepageSettingsSchema,
  updateHomepageSectionsSchema,
  createTestimonialSchema,
  updateTestimonialSchema,
  createSuccessStorySchema,
  updateSuccessStorySchema,
  createFaqSchema,
  updateFaqSchema,
} from './homepage.validation.js';
import {
  getPublicHomepage,
  getAdminHomepage,
  updateHomepageSettings,
  updateHomepageSections,
  createTestimonial,
  updateTestimonial,
  deleteTestimonial,
  createSuccessStory,
  updateSuccessStory,
  deleteSuccessStory,
  createFaq,
  updateFaq,
  deleteFaq,
} from './homepage.controller.js';

const publicRouter = express.Router();
publicRouter.get('/', getPublicHomepage);

const adminRouter = express.Router();
adminRouter.use(
  authenticate,
  authorize('admin', 'super_admin'),
  authorizePermission('homepage', 'dashboard', 'courses')
);

adminRouter.get('/', getAdminHomepage);
adminRouter.put('/settings', validateBody(updateHomepageSettingsSchema), updateHomepageSettings);
adminRouter.put('/sections', validateBody(updateHomepageSectionsSchema), updateHomepageSections);

adminRouter.post('/testimonials', validateBody(createTestimonialSchema), createTestimonial);
adminRouter.put(
  '/testimonials/:id',
  validateParams(homepageIdParamSchema),
  validateBody(updateTestimonialSchema),
  updateTestimonial
);
adminRouter.delete(
  '/testimonials/:id',
  validateParams(homepageIdParamSchema),
  deleteTestimonial
);

adminRouter.post('/success-stories', validateBody(createSuccessStorySchema), createSuccessStory);
adminRouter.put(
  '/success-stories/:id',
  validateParams(homepageIdParamSchema),
  validateBody(updateSuccessStorySchema),
  updateSuccessStory
);
adminRouter.delete(
  '/success-stories/:id',
  validateParams(homepageIdParamSchema),
  deleteSuccessStory
);

adminRouter.post('/faqs', validateBody(createFaqSchema), createFaq);
adminRouter.put(
  '/faqs/:id',
  validateParams(homepageIdParamSchema),
  validateBody(updateFaqSchema),
  updateFaq
);
adminRouter.delete('/faqs/:id', validateParams(homepageIdParamSchema), deleteFaq);

export { publicRouter as homepagePublicRoutes, adminRouter as homepageAdminRoutes };
