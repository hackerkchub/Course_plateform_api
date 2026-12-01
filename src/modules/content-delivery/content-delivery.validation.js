import { z } from 'zod';

// ---------------------------------------------------------------------------
// Parameter Schemas
// ---------------------------------------------------------------------------

export const courseIdParamSchema = z.object({
  courseId: z
    .string()
    .regex(/^\d+$/, 'Course ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Course ID must be greater than 0'),
});

export const lessonIdParamSchema = z.object({
  lessonId: z
    .string()
    .regex(/^\d+$/, 'Lesson ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Lesson ID must be greater than 0'),
});

export const moduleIdParamSchema = z.object({
  moduleId: z
    .string()
    .regex(/^\d+$/, 'Module ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Module ID must be greater than 0'),
});

export const contentIdParamSchema = z.object({
  contentId: z
    .string()
    .regex(/^\d+$/, 'Content ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Content ID must be greater than 0'),
});

export const resourceIdParamSchema = z.object({
  resourceId: z
    .string()
    .regex(/^\d+$/, 'Resource ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Resource ID must be greater than 0'),
});

export const courseAndModuleParamSchema = z.object({
  courseId: z
    .string()
    .regex(/^\d+$/, 'Course ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Course ID must be greater than 0'),
  moduleId: z
    .string()
    .regex(/^\d+$/, 'Module ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Module ID must be greater than 0'),
});

export const courseAndLessonParamSchema = z.object({
  courseId: z
    .string()
    .regex(/^\d+$/, 'Course ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Course ID must be greater than 0'),
  lessonId: z
    .string()
    .regex(/^\d+$/, 'Lesson ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Lesson ID must be greater than 0'),
});

export const lessonAndContentParamSchema = z.object({
  lessonId: z
    .string()
    .regex(/^\d+$/, 'Lesson ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Lesson ID must be greater than 0'),
  contentId: z
    .string()
    .regex(/^\d+$/, 'Content ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Content ID must be greater than 0'),
});

export const lessonAndResourceParamSchema = z.object({
  lessonId: z
    .string()
    .regex(/^\d+$/, 'Lesson ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Lesson ID must be greater than 0'),
  resourceId: z
    .string()
    .regex(/^\d+$/, 'Resource ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Resource ID must be greater than 0'),
});

// ---------------------------------------------------------------------------
// Module & Lesson Management Schemas
// ---------------------------------------------------------------------------

export const createModuleSchema = z.object({
  title: z
    .string({ required_error: 'Module title is required' })
    .trim()
    .min(3, 'Module title must be at least 3 characters')
    .max(255, 'Module title must not exceed 255 characters'),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .nullable(),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v ? Number(v) : 0)),
});

export const updateModuleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Module title must be at least 3 characters')
    .max(255, 'Module title must not exceed 255 characters')
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .nullable(),
  is_published: z.boolean().optional(),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v !== undefined ? Number(v) : undefined)),
});

export const reorderModulesSchema = z.object({
  module_ids: z
    .array(z.number().positive())
    .min(1, 'module_ids array must contain at least one ID'),
});

export const createLessonSchema = z.object({
  module_id: z
    .union([z.number(), z.string()])
    .transform(Number)
    .refine((n) => !isNaN(n) && n > 0, 'module_id must be a positive integer'),
  title: z
    .string({ required_error: 'Lesson title is required' })
    .trim()
    .min(3, 'Lesson title must be at least 3 characters')
    .max(255, 'Lesson title must not exceed 255 characters'),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .nullable(),
  lesson_type: z
    .enum(['video', 'article', 'quiz', 'assignment'])
    .optional()
    .default('video'),
  content_url: z
    .string()
    .trim()
    .url('content_url must be a valid URL')
    .optional()
    .nullable(),
  duration_seconds: z
    .union([z.number(), z.string()])
    .optional()
    .default(0)
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 0, 'duration_seconds cannot be negative'),
  is_preview: z.boolean().optional().default(false),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .default(0)
    .transform(Number),
});

export const updateLessonSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Lesson title must be at least 3 characters')
    .max(255, 'Lesson title must not exceed 255 characters')
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .nullable(),
  lesson_type: z.enum(['video', 'article', 'quiz', 'assignment']).optional(),
  content_url: z
    .string()
    .trim()
    .url('content_url must be a valid URL')
    .optional()
    .nullable(),
  duration_seconds: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v !== undefined ? Number(v) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n >= 0), 'duration_seconds cannot be negative'),
  is_preview: z.boolean().optional(),
  is_published: z.boolean().optional(),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v !== undefined ? Number(v) : undefined)),
});

export const reorderLessonsSchema = z.object({
  lesson_ids: z
    .array(z.number().positive())
    .min(1, 'lesson_ids array must contain at least one ID'),
});

// ---------------------------------------------------------------------------
// Video Metadata Schemas
// ---------------------------------------------------------------------------

export const upsertVideoMetadataSchema = z.object({
  provider: z
    .enum(['custom', 'youtube', 'vimeo', 'cloudflare_stream', 'aws_s3', 'external'])
    .optional()
    .default('custom'),
  video_key: z
    .string()
    .trim()
    .max(255)
    .optional()
    .nullable(),
  playback_url: z
    .string({ required_error: 'playback_url is required' })
    .trim()
    .url('playback_url must be a valid URL')
    .max(500, 'playback_url must not exceed 500 characters'),
  thumbnail_url: z
    .string()
    .trim()
    .url('thumbnail_url must be a valid URL')
    .optional()
    .nullable(),
  duration_seconds: z
    .union([z.number(), z.string()])
    .transform(Number)
    .refine((n) => !isNaN(n) && n > 0, 'duration_seconds must be greater than 0'),
  captions_url: z
    .string()
    .trim()
    .url('captions_url must be a valid URL')
    .optional()
    .nullable(),
  captions_language: z
    .string()
    .trim()
    .max(10)
    .optional()
    .default('en'),
  resolution: z
    .string()
    .trim()
    .max(50)
    .optional()
    .default('1080p'),
  completion_threshold_percentage: z
    .union([z.number(), z.string()])
    .optional()
    .default(80.0)
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 10 && n <= 100, 'Threshold must be between 10% and 100%'),
});

// ---------------------------------------------------------------------------
// Lesson Content Blocks & Resources
// ---------------------------------------------------------------------------

export const createLessonContentSchema = z.object({
  content_type: z
    .enum(['video', 'article', 'document', 'resource', 'code', 'external_link'])
    .optional()
    .default('article'),
  title: z
    .string({ required_error: 'Content title is required' })
    .trim()
    .min(3, 'Content title must be at least 3 characters')
    .max(255, 'Content title must not exceed 255 characters'),
  body: z
    .string()
    .trim()
    .max(100000, 'Body content must not exceed 100,000 characters')
    .optional()
    .nullable(),
  is_required: z.boolean().optional().default(true),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .default(1)
    .transform(Number),
});

export const updateLessonContentSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Content title must be at least 3 characters')
    .max(255, 'Content title must not exceed 255 characters')
    .optional(),
  body: z
    .string()
    .trim()
    .max(100000, 'Body content must not exceed 100,000 characters')
    .optional()
    .nullable(),
  is_required: z.boolean().optional(),
  is_published: z.boolean().optional(),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v !== undefined ? Number(v) : undefined)),
});

export const createResourceSchema = z.object({
  title: z
    .string({ required_error: 'Resource title is required' })
    .trim()
    .min(3, 'Resource title must be at least 3 characters')
    .max(255, 'Resource title must not exceed 255 characters'),
  resource_type: z
    .enum(['pdf', 'code', 'archive', 'document', 'link', 'other'])
    .optional()
    .default('pdf'),
  file_name: z
    .string()
    .trim()
    .max(255)
    .optional()
    .nullable(),
  file_path: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable(),
  file_size_bytes: z
    .union([z.number(), z.string()])
    .optional()
    .default(0)
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 0, 'file_size_bytes cannot be negative'),
  mime_type: z
    .string()
    .trim()
    .max(100)
    .optional()
    .nullable(),
  external_url: z
    .string()
    .trim()
    .url('external_url must be a valid URL')
    .optional()
    .nullable(),
  is_downloadable: z.boolean().optional().default(true),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .default(1)
    .transform(Number),
});

export const updateResourceSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Resource title must be at least 3 characters')
    .max(255, 'Resource title must not exceed 255 characters')
    .optional(),
  resource_type: z.enum(['pdf', 'code', 'archive', 'document', 'link', 'other']).optional(),
  is_downloadable: z.boolean().optional(),
  external_url: z
    .string()
    .trim()
    .url('external_url must be a valid URL')
    .optional()
    .nullable(),
  display_order: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v !== undefined ? Number(v) : undefined)),
});

// ---------------------------------------------------------------------------
// Student Video Progress & Completion
// ---------------------------------------------------------------------------

export const saveVideoProgressSchema = z.object({
  current_position_seconds: z
    .union([z.number(), z.string()])
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 0, 'current_position_seconds must be >= 0'),
  interval_watched_seconds: z
    .union([z.number(), z.string()])
    .optional()
    .default(0)
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 0, 'interval_watched_seconds must be >= 0'),
});
