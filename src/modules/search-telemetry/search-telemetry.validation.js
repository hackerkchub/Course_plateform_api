import { z } from 'zod';
import { isValidSearchId } from '../../utils/privacySanitizer.js';

function attachValidateHelper(schema) {
  schema.validate = function(payload) {
    const result = schema.safeParse(payload);
    if (result.success) {
      return { error: undefined, value: result.data };
    }
    return { error: result.error, value: undefined };
  };
  return schema;
}

/**
 * Validation schema for recording a search result click event
 * POST /api/search/clicks
 */
export const recordClickSchema = attachValidateHelper(
  z.object({
    search_id: z.string({
      required_error: 'search_id is required',
    }).refine(val => isValidSearchId(val), {
      message: 'search_id must be a valid 16-64 character identifier or UUID',
    }),
    course_id: z.coerce.number().int().positive('course_id must be a positive integer'),
    result_position: z.coerce.number().int().min(1, 'result_position must be at least 1').max(500, 'result_position cannot exceed 500'),
    search_source: z.enum(['global_search', 'course_catalog', 'autocomplete', 'category_page']).default('global_search'),
    normalized_query: z.string().max(255).nullish().optional(),
    query: z.string().max(255).nullish().optional(),
  })
);

/**
 * Validation schema for admin search analytics query parameters
 * GET /api/admin/analytics/search/*
 */
export const searchAnalyticsQuerySchema = attachValidateHelper(
  z.object({
    days: z.coerce.number().int().min(1, 'days must be between 1 and 365').max(365, 'days must be between 1 and 365').default(30),
    limit: z.coerce.number().int().min(1, 'limit must be between 1 and 100').max(100, 'limit must be between 1 and 100').default(20),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
    search_source: z.enum(['global_search', 'course_catalog', 'autocomplete', 'category_page']).optional(),
  })
);

/**
 * Validation schema for admin search telemetry cleanup
 * POST /api/admin/analytics/search/cleanup
 */
export const cleanupTelemetrySchema = attachValidateHelper(
  z.object({
    olderThanDays: z.coerce.number().int().min(7, 'olderThanDays must be at least 7 days').default(90),
    days: z.coerce.number().int().min(7, 'days must be at least 7 days').optional(),
  })
);

export default {
  recordClickSchema,
  searchAnalyticsQuerySchema,
  cleanupTelemetrySchema,
};
