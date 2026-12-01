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
 * Route parameter validation for course endpoints
 * e.g., /api/me/courses/:id/progress, /api/me/courses/:id/resume
 */
export const courseIdParamSchema = attachValidateHelper(
  z.object({
    id: z.coerce.number().int().positive('Course ID must be a positive integer'),
  })
);

/**
 * Route parameter validation for lesson endpoints
 * e.g., /api/me/lessons/:lessonId/complete
 */
export const lessonIdParamSchema = attachValidateHelper(
  z.object({
    lessonId: z.coerce.number().int().positive('Lesson ID must be a positive integer'),
  })
);

/**
 * Route parameter validation for nested course and lesson endpoints
 * e.g., /api/me/courses/:id/lessons/:lessonId/start
 */
export const courseAndLessonParamSchema = attachValidateHelper(
  z.object({
    id: z.coerce.number().int().positive('Course ID must be a positive integer'),
    lessonId: z.coerce.number().int().positive('Lesson ID must be a positive integer'),
  })
);

/**
 * Validation schema for updating lesson progress
 * e.g., POST /api/me/lessons/:lessonId/progress or PATCH /api/me/courses/:id/lessons/:lessonId/progress
 */
export const updateLessonProgressSchema = attachValidateHelper(
  z.object({
    last_position_seconds: z.coerce
      .number()
      .int()
      .min(0, 'Position seconds cannot be negative')
      .default(0),
    completed: z.preprocess((val) => {
      if (val === 'false' || val === false) return false;
      if (val === 'true' || val === true) return true;
      return val;
    }, z.boolean()).optional(),
  })
);

/**
 * Validation schema for starting a lesson
 * e.g., POST /api/me/courses/:id/lessons/:lessonId/start
 */
export const startLessonSchema = attachValidateHelper(
  z.object({
    initial_position_seconds: z.coerce
      .number()
      .int()
      .min(0, 'Position seconds cannot be negative')
      .default(0)
      .optional(),
  })
);

/**
 * Validation schema for completing a lesson
 * e.g., POST /api/me/courses/:id/lessons/:lessonId/complete
 */
export const completeLessonSchema = attachValidateHelper(
  z.object({
    notes: z.string().max(500).optional(),
  })
);

/**
 * Validation schema for learning activity history query
 * e.g., GET /api/me/learning-history
 */
export const learningHistoryQuerySchema = attachValidateHelper(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10),
    course_id: z.coerce.number().int().positive().optional(),
    action: z.enum([
      'all',
      'course_start',
      'lesson_start',
      'lesson_complete',
      'lesson_progress',
      'course_complete',
      'course_resume',
    ]).default('all'),
  })
);

/**
 * Validation schema for student dashboard query
 * e.g., GET /api/me/learning-dashboard
 */
export const learningDashboardQuerySchema = attachValidateHelper(
  z.object({
    recent_limit: z.coerce.number().int().min(1).max(20).default(5),
  })
);

export default {
  courseIdParamSchema,
  lessonIdParamSchema,
  courseAndLessonParamSchema,
  updateLessonProgressSchema,
  startLessonSchema,
  completeLessonSchema,
  learningHistoryQuerySchema,
  learningDashboardQuerySchema,
};
