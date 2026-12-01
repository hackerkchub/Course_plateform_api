import { z } from 'zod';

// ---------------------------------------------------------------------------
// Parameter Schemas
// ---------------------------------------------------------------------------

export const assignmentIdParamSchema = z.object({
  assignmentId: z
    .string()
    .regex(/^\d+$/, 'Assignment ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Assignment ID must be greater than 0'),
});

export const submissionIdParamSchema = z.object({
  submissionId: z
    .string()
    .regex(/^\d+$/, 'Submission ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Submission ID must be greater than 0'),
});

export const assignmentAndSubmissionParamSchema = z.object({
  assignmentId: z
    .string()
    .regex(/^\d+$/, 'Assignment ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Assignment ID must be greater than 0'),
  submissionId: z
    .string()
    .regex(/^\d+$/, 'Submission ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Submission ID must be greater than 0'),
});

export const fileDownloadParamSchema = z.object({
  submissionId: z
    .string()
    .regex(/^\d+$/, 'Submission ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'Submission ID must be greater than 0'),
  fileId: z
    .string()
    .regex(/^\d+$/, 'File ID must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0, 'File ID must be greater than 0'),
});

// ---------------------------------------------------------------------------
// Query Schemas
// ---------------------------------------------------------------------------

export const instructorAssignmentQuerySchema = z.object({
  courseId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Course ID must be a positive integer'),
  status: z
    .enum(['draft', 'published', 'closed', 'archived', 'all'])
    .optional()
    .default('all'),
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

export const studentAssignmentQuerySchema = z.object({
  courseId: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : undefined))
    .refine((n) => n === undefined || (!isNaN(n) && n > 0), 'Course ID must be a positive integer'),
  submissionStatus: z
    .enum(['all', 'pending', 'submitted', 'evaluated', 'revision_requested'])
    .optional()
    .default('all'),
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

export const submissionListQuerySchema = z.object({
  status: z
    .enum(['all', 'submitted', 'late_submitted', 'under_review', 'revision_requested', 'resubmitted', 'evaluated'])
    .optional()
    .default('all'),
  isLate: z
    .string()
    .optional()
    .transform((val) => (val === undefined ? undefined : val === 'true' || val === '1')),
  page: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 1))
    .refine((n) => !isNaN(n) && n > 0, 'Page must be a positive integer'),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 20))
    .refine((n) => !isNaN(n) && n > 0 && n <= 50, 'Limit must be between 1 and 50'),
});

// ---------------------------------------------------------------------------
// Body Schemas
// ---------------------------------------------------------------------------

const rubricCriterionSchema = z.object({
  criterion_name: z.string().min(2, 'Criterion name must be at least 2 characters').max(255),
  description: z.string().optional().nullable(),
  max_score: z.number().positive('Criterion max score must be greater than 0'),
  weight_percentage: z.number().min(0).max(100).optional().nullable(),
  display_order: z.number().int().min(1).optional(),
});

export const createAssignmentSchema = z.object({
  course_id: z.number().int().positive('course_id must be a positive integer'),
  module_id: z.number().int().positive().optional().nullable(),
  lesson_id: z.number().int().positive().optional().nullable(),
  title: z.string().min(3, 'Title must be at least 3 characters').max(255),
  description: z.string().optional().nullable(),
  instructions: z.string().min(5, 'Instructions must be at least 5 characters'),
  assignment_type: z.enum(['file_upload', 'text_response', 'github_repository', 'live_url', 'mixed']).default('file_upload'),
  allowed_submission_types: z.array(z.enum(['file', 'text', 'github', 'live_url'])).optional().nullable(),
  max_files: z.number().int().min(1).max(10).default(1),
  allowed_file_extensions: z.array(z.string()).optional().nullable(),
  max_file_size_bytes: z.number().int().min(1024).max(52428800).default(10485760), // default 10MB
  total_marks: z.number().positive('Total marks must be greater than 0').default(100.0),
  passing_marks: z.number().min(0, 'Passing marks cannot be negative').default(50.0),
  due_date: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?/)).optional().nullable(),
  allow_late_submissions: z.boolean().default(false),
  late_penalty_percentage: z.number().min(0).max(100).default(0.0),
  max_attempts: z.number().int().min(1).default(1),
  allow_resubmissions: z.boolean().default(false),
  status: z.enum(['draft', 'published']).default('draft'),
  rubrics: z.array(rubricCriterionSchema).optional(),
});

export const updateAssignmentSchema = createAssignmentSchema.partial().omit({ course_id: true });

export const createSubmissionSchema = z.object({
  text_response: z.string().optional().nullable(),
  github_repo_url: z.string().url('Must be a valid URL').optional().nullable(),
  live_project_url: z.string().url('Must be a valid URL').optional().nullable(),
  files: z.array(z.object({
    file_name: z.string().min(1),
    file_path: z.string().min(1),
    file_size_bytes: z.number().int().positive(),
    mime_type: z.string().min(1),
  })).optional(),
});

const rubricEvaluationScoreSchema = z.object({
  rubric_id: z.number().int().positive('rubric_id must be a positive integer'),
  score_awarded: z.number().min(0, 'Score awarded cannot be negative'),
  feedback: z.string().optional().nullable(),
});

export const evaluateSubmissionSchema = z.object({
  marks_obtained: z.number().min(0, 'Marks obtained cannot be negative'),
  overall_feedback: z.string().optional().nullable(),
  revision_requested: z.boolean().default(false),
  revision_instructions: z.string().optional().nullable(),
  evaluation_status: z.enum(['draft', 'published']).default('published'),
  rubric_scores: z.array(rubricEvaluationScoreSchema).optional(),
});
