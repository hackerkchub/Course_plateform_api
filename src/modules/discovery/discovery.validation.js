import { z } from 'zod';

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
 * Validation schema for general discovery feed query
 * GET /api/discovery
 */
export const discoveryFeedQuerySchema = attachValidateHelper(
  z.object({
    limit: z.coerce.number().int().min(1).max(20).default(6),
    section: z.enum([
      'all',
      'recommended',
      'popular',
      'trending',
      'beginner_friendly',
      'recently_added',
    ]).default('all'),
  })
);

/**
 * Validation schema for personalized recommendations
 * GET /api/discovery/recommendations or GET /api/courses/recommendations
 */
export const recommendationQuerySchema = attachValidateHelper(
  z.object({
    limit: z.coerce.number().int().min(1).max(50).default(10),
    page: z.coerce.number().int().min(1).default(1),
    category: z.string().max(100).optional(),
    level: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
    interests: z.string().max(255).optional(), // comma-separated tags
    diversity: z.preprocess((val) => {
      if (val === 'false' || val === false) return false;
      if (val === 'true' || val === true) return true;
      return true;
    }, z.boolean()).default(true),
  })
);

/**
 * Validation schema for popular / trending / standard discovery queries
 * GET /api/discovery/popular, GET /api/discovery/trending
 */
export const discoveryQuerySchema = attachValidateHelper(
  z.object({
    limit: z.coerce.number().int().min(1).max(50).default(10),
    page: z.coerce.number().int().min(1).default(1),
    category: z.string().max(100).optional(),
  })
);

/**
 * Validation schema for course ID or Slug parameter
 * GET /api/courses/:idOrSlug/related
 */
export const courseIdOrSlugParamSchema = attachValidateHelper(
  z.object({
    idOrSlug: z.string().trim().min(1, 'Course ID or Slug is required').max(255),
  })
);

export default {
  discoveryFeedQuerySchema,
  recommendationQuerySchema,
  discoveryQuerySchema,
  courseIdOrSlugParamSchema,
};
