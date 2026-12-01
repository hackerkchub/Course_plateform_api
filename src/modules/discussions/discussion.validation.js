import { z } from 'zod';

// ---------------------------------------------------------------------------
// Parameter Schemas
// ---------------------------------------------------------------------------

export const threadIdParamSchema = z.object({
  threadId: z
    .string()
    .regex(/^\d+$/, 'Thread ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Thread ID must be greater than 0'),
});

export const replyIdParamSchema = z.object({
  replyId: z
    .string()
    .regex(/^\d+$/, 'Reply ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Reply ID must be greater than 0'),
});

export const reportIdParamSchema = z.object({
  reportId: z
    .string()
    .regex(/^\d+$/, 'Report ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Report ID must be greater than 0'),
});

export const threadAndReplyParamSchema = z.object({
  threadId: z
    .string()
    .regex(/^\d+$/, 'Thread ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Thread ID must be greater than 0'),
  replyId: z
    .string()
    .regex(/^\d+$/, 'Reply ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Reply ID must be greater than 0'),
});

export const courseIdParamSchema = z.object({
  courseId: z
    .string()
    .regex(/^\d+$/, 'Course ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Course ID must be greater than 0'),
});

// ---------------------------------------------------------------------------
// Query Schemas
// ---------------------------------------------------------------------------

export const discussionListQuerySchema = z.object({
  courseId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Course ID must be a positive integer'),
  lessonId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Lesson ID must be a positive integer'),
  assignmentId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Assignment ID must be a positive integer'),
  threadType: z
    .enum(['discussion', 'doubt', 'general', 'assignment', 'all'])
    .optional()
    .default('all'),
  status: z
    .enum(['open', 'answered', 'resolved', 'reopened', 'closed', 'all'])
    .optional()
    .default('all'),
  unansweredOnly: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => v === 'true' || v === true),
  search: z
    .string()
    .optional()
    .transform((s) => (s ? s.trim() : undefined))
    .refine((s) => !s || s.length <= 100, 'Search query must be at most 100 characters'),
  tag: z
    .string()
    .optional()
    .transform((s) => (s ? s.trim().toLowerCase() : undefined)),
  userId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'User ID must be a positive integer'),
  sort: z
    .enum(['recent', 'most_replies', 'most_upvotes', 'oldest'])
    .optional()
    .default('recent'),
  page: z
    .string()
    .optional()
    .default('1')
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 1, 'Page must be an integer >= 1'),
  limit: z
    .string()
    .optional()
    .default('20')
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 1 && n <= 50, 'Limit must be between 1 and 50'),
});

export const instructorDiscussionQuerySchema = discussionListQuerySchema.extend({});

export const adminReportQuerySchema = z.object({
  status: z
    .enum(['pending', 'reviewed', 'dismissed', 'action_taken', 'all'])
    .optional()
    .default('all'),
  reason: z
    .enum(['spam', 'harassment', 'inappropriate', 'misinformation', 'other', 'all'])
    .optional()
    .default('all'),
  page: z
    .string()
    .optional()
    .default('1')
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 1, 'Page must be an integer >= 1'),
  limit: z
    .string()
    .optional()
    .default('20')
    .transform(Number)
    .refine((n) => !isNaN(n) && n >= 1 && n <= 50, 'Limit must be between 1 and 50'),
});

// ---------------------------------------------------------------------------
// Request Body Schemas
// ---------------------------------------------------------------------------

export const createThreadSchema = z.object({
  course_id: z
    .union([z.number(), z.string()])
    .transform(Number)
    .refine((n) => !isNaN(n) && n > 0, 'course_id must be a positive integer'),
  module_id: z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v) => (v ? Number(v) : null)),
  lesson_id: z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v) => (v ? Number(v) : null)),
  assignment_id: z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v) => (v ? Number(v) : null)),
  thread_type: z
    .enum(['discussion', 'doubt', 'general', 'assignment'])
    .optional()
    .default('doubt'),
  title: z
    .string({ required_error: 'Title is required' })
    .trim()
    .min(3, 'Title must be at least 3 characters')
    .max(255, 'Title must not exceed 255 characters'),
  body: z
    .string({ required_error: 'Body is required' })
    .trim()
    .min(10, 'Body must be at least 10 characters')
    .max(10000, 'Body must not exceed 10000 characters'),
  tags: z
    .array(z.string().trim().max(30))
    .max(5, 'At most 5 tags are allowed')
    .optional()
    .default([]),
});

export const updateThreadSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters')
    .max(255, 'Title must not exceed 255 characters')
    .optional(),
  body: z
    .string()
    .trim()
    .min(10, 'Body must be at least 10 characters')
    .max(10000, 'Body must not exceed 10000 characters')
    .optional(),
  tags: z
    .array(z.string().trim().max(30))
    .max(5, 'At most 5 tags are allowed')
    .optional(),
});

export const createReplySchema = z.object({
  body: z
    .string({ required_error: 'Reply body is required' })
    .trim()
    .min(2, 'Reply body must be at least 2 characters')
    .max(10000, 'Reply body must not exceed 10000 characters'),
});

export const updateReplySchema = z.object({
  body: z
    .string({ required_error: 'Reply body is required' })
    .trim()
    .min(2, 'Reply body must be at least 2 characters')
    .max(10000, 'Reply body must not exceed 10000 characters'),
});

export const acceptAnswerSchema = z.object({
  reply_id: z
    .union([z.number(), z.string()])
    .transform(Number)
    .refine((n) => !isNaN(n) && n > 0, 'reply_id must be a positive integer'),
});

export const reopenThreadSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500, 'Reason must not exceed 500 characters')
    .optional(),
});

export const reportSchema = z.object({
  reason: z.enum(['spam', 'harassment', 'inappropriate', 'misinformation', 'other'], {
    required_error: 'Report reason is required',
  }),
  details: z
    .string()
    .trim()
    .max(1000, 'Details must not exceed 1000 characters')
    .optional()
    .nullable(),
});

export const moderateContentSchema = z.object({
  moderation_status: z.enum(['approved', 'flagged', 'hidden'], {
    required_error: 'moderation_status is required',
  }),
  reason: z
    .string()
    .trim()
    .max(500, 'Moderation reason must not exceed 500 characters')
    .optional()
    .nullable(),
});

export const updateThreadStatusSchema = z.object({
  status: z.enum(['open', 'answered', 'resolved', 'reopened', 'closed'], {
    required_error: 'Status is required',
  }),
});

export const pinThreadSchema = z.object({
  is_pinned: z.boolean({ required_error: 'is_pinned is required' }),
});
