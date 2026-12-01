import { z } from 'zod';

/**
 * Validates courseId path parameter as a positive integer.
 */
export const courseIdParamSchema = z.object({
  courseId: z
    .string()
    .regex(/^\d+$/, 'Course ID must be an integer')
    .transform(Number)
    .refine((n) => n > 0, 'Course ID must be greater than 0'),
});

/**
 * Validates pagination query parameters.
 */
export const paginationQuerySchema = z.object({
  page: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 1))
    .refine((n) => !isNaN(n) && n > 0, 'Page must be a positive integer'),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 10))
    .refine((n) => !isNaN(n) && n > 0 && n <= 50, 'Limit must be between 1 and 50'),
});

/**
 * Validates activity query parameters.
 */
export const activityQuerySchema = z.object({
  page: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 1))
    .refine((n) => !isNaN(n) && n > 0, 'Page must be a positive integer'),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 10))
    .refine((n) => !isNaN(n) && n > 0 && n <= 50, 'Limit must be between 1 and 50'),
  courseId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Course ID must be a positive integer'),
});

/**
 * Validates performance query parameters.
 */
export const performanceQuerySchema = z.object({
  courseId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Course ID must be a positive integer'),
});
