import { z } from 'zod';

// ---------------------------------------------------------------------------
// Parameter Schemas
// ---------------------------------------------------------------------------

export const sessionIdParamSchema = z.object({
  sessionId: z
    .string()
    .regex(/^\d+$/, 'Session ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Session ID must be greater than 0'),
});

export const courseIdParamSchema = z.object({
  courseId: z
    .string()
    .regex(/^\d+$/, 'Course ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Course ID must be greater than 0'),
});

export const sessionAndUserParamSchema = z.object({
  sessionId: z
    .string()
    .regex(/^\d+$/, 'Session ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Session ID must be greater than 0'),
  userId: z
    .string()
    .regex(/^\d+$/, 'User ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'User ID must be greater than 0'),
});

// ---------------------------------------------------------------------------
// Query Schemas
// ---------------------------------------------------------------------------

export const sessionListQuerySchema = z.object({
  courseId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Course ID must be a positive integer'),
  batchId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Batch ID must be a positive integer'),
  instructorId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Instructor ID must be a positive integer'),
  status: z
    .enum(['scheduled', 'live', 'completed', 'cancelled', 'all'])
    .optional()
    .default('all'),
  fromDate: z
    .string()
    .optional()
    .refine((d) => !d || !isNaN(Date.parse(d)), 'Invalid fromDate format'),
  toDate: z
    .string()
    .optional()
    .refine((d) => !d || !isNaN(Date.parse(d)), 'Invalid toDate format'),
  upcomingOnly: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => v === 'true' || v === true),
  pastOnly: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => v === 'true' || v === true),
  sort: z
    .enum(['start_asc', 'start_desc', 'created_desc'])
    .optional()
    .default('start_asc'),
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

export const instructorSessionQuerySchema = sessionListQuerySchema.extend({});
export const studentSessionQuerySchema = sessionListQuerySchema.extend({});

// ---------------------------------------------------------------------------
// Body Schemas
// ---------------------------------------------------------------------------

export const createSessionSchema = z
  .object({
    course_id: z
      .union([z.number(), z.string()])
      .transform(Number)
      .refine((n) => !isNaN(n) && n > 0, 'course_id must be a positive integer'),
    batch_id: z
      .union([z.number(), z.string()])
      .optional()
      .nullable()
      .transform((v) => (v ? Number(v) : null)),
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
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(3, 'Title must be at least 3 characters')
      .max(255, 'Title must not exceed 255 characters'),
    description: z
      .string()
      .trim()
      .max(2000, 'Description must not exceed 2000 characters')
      .optional()
      .nullable(),
    scheduled_start_at: z
      .string({ required_error: 'scheduled_start_at is required' })
      .refine((d) => !isNaN(Date.parse(d)), 'Invalid scheduled_start_at datetime'),
    scheduled_end_at: z
      .string({ required_error: 'scheduled_end_at is required' })
      .refine((d) => !isNaN(Date.parse(d)), 'Invalid scheduled_end_at datetime'),
    duration_minutes: z
      .union([z.number(), z.string()])
      .optional()
      .transform((v) => (v ? Number(v) : undefined))
      .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'duration_minutes must be greater than 0'),
    timezone: z
      .string()
      .trim()
      .max(50)
      .optional()
      .default('Asia/Kolkata'),
    meeting_provider: z
      .enum(['zoom', 'google_meet', 'jitsi', 'teams', 'custom', 'external'])
      .optional()
      .default('custom'),
    meeting_url: z
      .string({ required_error: 'meeting_url is required' })
      .trim()
      .url('meeting_url must be a valid URL')
      .max(500, 'meeting_url must not exceed 500 characters'),
    meeting_id: z
      .string()
      .trim()
      .max(100)
      .optional()
      .nullable(),
    meeting_passcode: z
      .string()
      .trim()
      .max(100)
      .optional()
      .nullable(),
    max_participants: z
      .union([z.number(), z.string()])
      .optional()
      .nullable()
      .transform((v) => (v ? Number(v) : null))
      .refine((n) => n === null || (!isNaN(n) && n > 0), 'max_participants must be > 0'),
  })
  .refine(
    (data) => new Date(data.scheduled_end_at) > new Date(data.scheduled_start_at),
    {
      message: 'scheduled_end_at must be strictly after scheduled_start_at',
      path: ['scheduled_end_at'],
    }
  );

export const updateSessionSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters')
    .max(255, 'Title must not exceed 255 characters')
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must not exceed 2000 characters')
    .optional()
    .nullable(),
  meeting_provider: z
    .enum(['zoom', 'google_meet', 'jitsi', 'teams', 'custom', 'external'])
    .optional(),
  meeting_url: z
    .string()
    .trim()
    .url('meeting_url must be a valid URL')
    .max(500, 'meeting_url must not exceed 500 characters')
    .optional(),
  meeting_id: z
    .string()
    .trim()
    .max(100)
    .optional()
    .nullable(),
  meeting_passcode: z
    .string()
    .trim()
    .max(100)
    .optional()
    .nullable(),
  max_participants: z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v) => (v ? Number(v) : null)),
});

export const rescheduleSessionSchema = z
  .object({
    scheduled_start_at: z
      .string({ required_error: 'scheduled_start_at is required' })
      .refine((d) => !isNaN(Date.parse(d)), 'Invalid scheduled_start_at datetime'),
    scheduled_end_at: z
      .string({ required_error: 'scheduled_end_at is required' })
      .refine((d) => !isNaN(Date.parse(d)), 'Invalid scheduled_end_at datetime'),
    duration_minutes: z
      .union([z.number(), z.string()])
      .optional()
      .transform((v) => (v ? Number(v) : undefined)),
    reschedule_reason: z
      .string()
      .trim()
      .max(500, 'reschedule_reason must not exceed 500 characters')
      .optional()
      .nullable(),
  })
  .refine(
    (data) => new Date(data.scheduled_end_at) > new Date(data.scheduled_start_at),
    {
      message: 'scheduled_end_at must be strictly after scheduled_start_at',
      path: ['scheduled_end_at'],
    }
  );

export const cancelSessionSchema = z.object({
  cancellation_reason: z
    .string({ required_error: 'cancellation_reason is required' })
    .trim()
    .min(3, 'cancellation_reason must be at least 3 characters')
    .max(500, 'cancellation_reason must not exceed 500 characters'),
});

export const updateRecordingSchema = z.object({
  recording_url: z
    .string({ required_error: 'recording_url is required' })
    .trim()
    .url('recording_url must be a valid URL')
    .max(500, 'recording_url must not exceed 500 characters'),
  recording_duration_minutes: z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v) => (v ? Number(v) : null))
    .refine((n) => n === null || (!isNaN(n) && n > 0), 'recording_duration_minutes must be > 0'),
});

export const correctAttendanceSchema = z.object({
  status: z.enum(['present', 'partial', 'absent'], {
    required_error: 'Attendance status is required',
  }),
  correction_reason: z
    .string({ required_error: 'correction_reason is required' })
    .trim()
    .min(3, 'correction_reason must be at least 3 characters')
    .max(500, 'correction_reason must not exceed 500 characters'),
});
