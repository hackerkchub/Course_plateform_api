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

export const assessmentIdParamSchema = attachValidateHelper(
  z.object({
    assessmentId: z.coerce.number().int().positive('Assessment ID must be a positive integer'),
  })
);

export const questionIdParamSchema = attachValidateHelper(
  z.object({
    questionId: z.coerce.number().int().positive('Question ID must be a positive integer'),
  })
);

export const attemptIdParamSchema = attachValidateHelper(
  z.object({
    attemptId: z.coerce.number().int().positive('Attempt ID must be a positive integer'),
  })
);

export const courseIdParamSchema = attachValidateHelper(
  z.object({
    courseId: z.coerce.number().int().positive('Course ID must be a positive integer'),
  })
);

export const attemptAndQuestionParamSchema = attachValidateHelper(
  z.object({
    attemptId: z.coerce.number().int().positive('Attempt ID must be a positive integer'),
    questionId: z.coerce.number().int().positive('Question ID must be a positive integer'),
  })
);

// ---------------------------------------------------------------------------
// Question Schemas
// ---------------------------------------------------------------------------

const questionOptionSchema = z.object({
  id: z.string().min(1, 'Option ID is required'),
  text: z.string().min(1, 'Option text cannot be empty'),
});

export const createQuestionSchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive().nullable().optional(),
    module_id: z.coerce.number().int().positive().nullable().optional(),
    question_text: z.string().min(3, 'Question text must be at least 3 characters').max(5000),
    question_type: z.enum(['single_choice', 'multiple_select', 'true_false', 'short_answer']),
    options: z.array(questionOptionSchema).optional().nullable(),
    correct_answer: z.any({ required_error: 'Correct answer is required' }),
    marks: z.coerce.number().min(0.25, 'Marks must be at least 0.25').max(100).default(1.00),
    explanation: z.string().max(3000).optional().nullable(),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  }).refine((data) => {
    // Single choice checks: requires at least 2 options, correct_answer must be non-empty string or single element array
    if (data.question_type === 'single_choice') {
      if (!Array.isArray(data.options) || data.options.length < 2) return false;
      const optIds = data.options.map(o => String(o.id));
      const target = Array.isArray(data.correct_answer) ? String(data.correct_answer[0]) : String(data.correct_answer);
      return optIds.includes(target);
    }
    // Multiple select checks: requires at least 2 options, correct_answer must be non-empty array of valid option IDs
    if (data.question_type === 'multiple_select') {
      if (!Array.isArray(data.options) || data.options.length < 2) return false;
      if (!Array.isArray(data.correct_answer) || data.correct_answer.length === 0) return false;
      const optIds = new Set(data.options.map(o => String(o.id)));
      return data.correct_answer.every(ans => optIds.has(String(ans)));
    }
    // True/False checks: options can be auto-generated or 2 items; correct_answer must evaluate to boolean or 'true'/'false'
    if (data.question_type === 'true_false') {
      const val = data.correct_answer;
      return typeof val === 'boolean' || val === 'true' || val === 'false';
    }
    // Short answer checks: correct_answer must be non-empty string or array of acceptable answer strings
    if (data.question_type === 'short_answer') {
      if (typeof data.correct_answer === 'string') return data.correct_answer.trim().length > 0;
      if (Array.isArray(data.correct_answer)) return data.correct_answer.length > 0 && data.correct_answer.every(s => typeof s === 'string' && s.trim().length > 0);
      return false;
    }
    return true;
  }, {
    message: 'Question options and correct_answer configuration do not match the specified question_type',
    path: ['correct_answer'],
  })
);

export const updateQuestionSchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive().nullable().optional(),
    module_id: z.coerce.number().int().positive().nullable().optional(),
    question_text: z.string().min(3).max(5000).optional(),
    question_type: z.enum(['single_choice', 'multiple_select', 'true_false', 'short_answer']).optional(),
    options: z.array(questionOptionSchema).optional().nullable(),
    correct_answer: z.any().optional(),
    marks: z.coerce.number().min(0.25).max(100).optional(),
    explanation: z.string().max(3000).optional().nullable(),
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
);

// ---------------------------------------------------------------------------
// Assessment Schemas
// ---------------------------------------------------------------------------

export const createAssessmentSchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive('Course ID must be a positive integer'),
    module_id: z.coerce.number().int().positive().nullable().optional(),
    lesson_id: z.coerce.number().int().positive().nullable().optional(),
    title: z.string().min(3, 'Title must be at least 3 characters').max(255),
    description: z.string().max(2000).optional().nullable(),
    assessment_type: z.enum(['quiz', 'practice_test', 'module_test', 'final_assessment']).default('quiz'),
    time_limit_minutes: z.coerce.number().int().min(0).nullable().optional(),
    passing_percentage: z.coerce.number().min(0).max(100).default(50.00),
    max_attempts: z.coerce.number().int().min(1).nullable().optional(),
    is_randomized: z.coerce.boolean().default(false),
    show_results_immediately: z.coerce.boolean().default(true),
    show_correct_answers: z.coerce.boolean().default(true),
    show_explanations: z.coerce.boolean().default(true),
    status: z.enum(['draft', 'published', 'archived']).default('draft'),
  })
);

export const updateAssessmentSchema = attachValidateHelper(
  z.object({
    module_id: z.coerce.number().int().positive().nullable().optional(),
    lesson_id: z.coerce.number().int().positive().nullable().optional(),
    title: z.string().min(3).max(255).optional(),
    description: z.string().max(2000).optional().nullable(),
    assessment_type: z.enum(['quiz', 'practice_test', 'module_test', 'final_assessment']).optional(),
    time_limit_minutes: z.coerce.number().int().min(0).nullable().optional(),
    passing_percentage: z.coerce.number().min(0).max(100).optional(),
    max_attempts: z.coerce.number().int().min(1).nullable().optional(),
    is_randomized: z.coerce.boolean().optional(),
    show_results_immediately: z.coerce.boolean().optional(),
    show_correct_answers: z.coerce.boolean().optional(),
    show_explanations: z.coerce.boolean().optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(),
  })
);

// ---------------------------------------------------------------------------
// Assessment Questions Linking Schemas
// ---------------------------------------------------------------------------

export const assignQuestionsSchema = attachValidateHelper(
  z.object({
    questions: z.array(
      z.object({
        question_id: z.coerce.number().int().positive('Question ID must be a positive integer'),
        display_order: z.coerce.number().int().min(1).optional(),
        marks: z.coerce.number().min(0.25).max(100).optional().nullable(),
      })
    ).min(1, 'At least one question must be assigned'),
  })
);

export const reorderQuestionsSchema = attachValidateHelper(
  z.object({
    order: z.array(
      z.object({
        question_id: z.coerce.number().int().positive(),
        display_order: z.coerce.number().int().min(1),
      })
    ).min(1, 'At least one question reorder item must be provided'),
  })
);

// ---------------------------------------------------------------------------
// Student Attempt, Answers & Submission Schemas
// ---------------------------------------------------------------------------

export const saveAnswerSchema = attachValidateHelper(
  z.object({
    question_id: z.coerce.number().int().positive('Question ID must be a positive integer'),
    student_answer: z.any().nullable().optional(),
  })
);

export const submitAttemptSchema = attachValidateHelper(
  z.object({
    answers: z.array(
      z.object({
        question_id: z.coerce.number().int().positive(),
        student_answer: z.any().nullable().optional(),
      })
    ).optional(),
  })
);

export const manualEvaluateSchema = attachValidateHelper(
  z.object({
    marks_awarded: z.coerce.number().min(0, 'Marks awarded cannot be negative'),
    instructor_feedback: z.string().max(2000).optional().nullable(),
    is_correct: z.coerce.boolean().optional(),
  })
);

// ---------------------------------------------------------------------------
// Query Filtering Schemas
// ---------------------------------------------------------------------------

export const assessmentQuerySchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive().optional(),
    module_id: z.coerce.number().int().positive().optional(),
    assessment_type: z.enum(['quiz', 'practice_test', 'module_test', 'final_assessment']).optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
);

export const questionQuerySchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive().optional(),
    module_id: z.coerce.number().int().positive().optional(),
    question_type: z.enum(['single_choice', 'multiple_select', 'true_false', 'short_answer']).optional(),
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    status: z.enum(['active', 'archived']).optional(),
    search: z.string().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
);

export const attemptQuerySchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive().optional(),
    assessment_id: z.coerce.number().int().positive().optional(),
    status: z.enum(['in_progress', 'submitted', 'evaluated', 'expired', 'abandoned']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
);
