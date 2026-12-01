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

// ---------------------------------------------------------------------------
// Route Parameter Schemas
// ---------------------------------------------------------------------------

export const courseIdParamSchema = attachValidateHelper(
  z.object({
    courseId: z.coerce.number().int().positive('Course ID must be a positive integer'),
  })
);

export const assessmentIdParamSchema = attachValidateHelper(
  z.object({
    assessmentId: z.coerce.number().int().positive('Assessment ID must be a positive integer'),
  })
);

export const courseAndAssessmentParamSchema = attachValidateHelper(
  z.object({
    courseId: z.coerce.number().int().positive('Course ID must be a positive integer'),
    assessmentId: z.coerce.number().int().positive('Assessment ID must be a positive integer'),
  })
);

// ---------------------------------------------------------------------------
// Query Schemas
// ---------------------------------------------------------------------------

export const studentAnalyticsQuerySchema = attachValidateHelper(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    progress_range: z.enum(['0', '1-25', '26-50', '51-75', '76-99', '100']).optional(),
    status: z.enum(['active', 'completed', 'expired', 'cancelled']).optional(),
    risk_level: z.enum(['high', 'medium', 'low', 'none']).optional(),
    search: z.string().trim().max(100).optional(),
    sort_by: z.enum(['progress', 'enrolled_at', 'last_activity', 'name']).default('enrolled_at'),
    sort_order: z.enum(['asc', 'desc']).default('desc'),
  })
);

export const atRiskQuerySchema = attachValidateHelper(
  z.object({
    risk_category: z.enum(['inactive', 'slow_progress', 'assessment_struggling', 'deadline_risk', 'multiple_risk_signals']).optional(),
    severity: z.enum(['high', 'medium', 'low']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
);

export const trendsQuerySchema = attachValidateHelper(
  z.object({
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'start_date must be YYYY-MM-DD').optional(),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'end_date must be YYYY-MM-DD').optional(),
    interval: z.enum(['daily', 'weekly', 'monthly']).default('daily'),
  })
);
