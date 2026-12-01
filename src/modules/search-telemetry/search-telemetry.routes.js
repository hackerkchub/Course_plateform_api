import express from 'express';
import { optionalAuth, authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { viewsRateLimiter } from '../../middleware/rateLimiter.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import {
  recordClickSchema,
  searchAnalyticsQuerySchema,
  cleanupTelemetrySchema,
} from './search-telemetry.validation.js';
import * as controller from './search-telemetry.controller.js';

// Public search click tracking router
export const searchClickRoutes = express.Router();
searchClickRoutes.post(
  '/',
  viewsRateLimiter,
  optionalAuth,
  validateBody(recordClickSchema),
  controller.recordClick
);

// Admin search analytics router
export const searchAnalyticsAdminRoutes = express.Router();
searchAnalyticsAdminRoutes.use(authenticate, authorize('admin', 'super_admin'));

searchAnalyticsAdminRoutes.get(
  '/overview',
  validateQuery(searchAnalyticsQuerySchema),
  controller.getSearchOverview
);

searchAnalyticsAdminRoutes.get(
  '/top-queries',
  validateQuery(searchAnalyticsQuerySchema),
  controller.getTopSearchQueries
);

searchAnalyticsAdminRoutes.get(
  '/zero-results',
  validateQuery(searchAnalyticsQuerySchema),
  controller.getZeroResultQueries
);

searchAnalyticsAdminRoutes.get(
  '/clicked-courses',
  validateQuery(searchAnalyticsQuerySchema),
  controller.getMostClickedCourses
);

searchAnalyticsAdminRoutes.get(
  '/positions',
  validateQuery(searchAnalyticsQuerySchema),
  controller.getResultPositionAnalysis
);

searchAnalyticsAdminRoutes.get(
  '/trends',
  validateQuery(searchAnalyticsQuerySchema),
  controller.getSearchTrends
);

searchAnalyticsAdminRoutes.post(
  '/cleanup',
  authorize('super_admin'),
  validateBody(cleanupTelemetrySchema),
  controller.cleanupTelemetry
);

export default {
  searchClickRoutes,
  searchAnalyticsAdminRoutes,
};
