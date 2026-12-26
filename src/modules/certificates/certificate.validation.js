import { z } from 'zod';
import { certificateLayoutSchema } from './certificate-pdfkit.renderer.js';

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

export const certificateIdParamSchema = attachValidateHelper(
  z.object({
    certificateId: z.coerce.number().int().positive('Certificate ID must be a positive integer'),
  })
);

export const courseIdParamSchema = attachValidateHelper(
  z.object({
    courseId: z.coerce.number().int().positive('Course ID must be a positive integer'),
  })
);

export const templateIdParamSchema = attachValidateHelper(
  z.object({
    templateId: z.coerce.number().int().positive('Template ID must be a positive integer'),
  })
);

export const templateAndVersionParamSchema = attachValidateHelper(
  z.object({
    templateId: z.coerce.number().int().positive('Template ID must be a positive integer'),
    versionId: z.coerce.number().int().positive('Version ID must be a positive integer'),
  })
);

export const verifyIdentifierParamSchema = attachValidateHelper(
  z.object({
    identifier: z
      .string()
      .trim()
      .min(3, 'Identifier must be at least 3 characters')
      .max(64, 'Identifier must not exceed 64 characters')
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/,
        'Identifier may only contain letters, numbers, hyphens, and underscores'
      ),
  })
);

// ---------------------------------------------------------------------------
// Template & Version Schemas
// ---------------------------------------------------------------------------

export const createTemplateSchema = attachValidateHelper(
  z.object({
    name: z.string().trim().min(2, 'Template name must be at least 2 characters').max(150),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(160)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase alphanumeric words separated by hyphens')
      .optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    is_default: z.boolean().optional().default(false),
    initial_layout: certificateLayoutSchema.optional(),
  })
);

export const updateTemplateSchema = attachValidateHelper(
  z.object({
    name: z.string().trim().min(2).max(150).optional(),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(160)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase alphanumeric words separated by hyphens')
      .optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(['draft', 'active', 'archived']).optional(),
  }).refine((data) => Object.keys(data).length > 0, {
    message: 'At least one template metadata field must be provided',
  })
);

export const createDraftVersionSchema = attachValidateHelper(
  z.object({
    base_version_id: z.coerce.number().int().positive().optional(),
    layout_config_json: certificateLayoutSchema.optional(),
  })
);

export const updateDraftVersionSchema = attachValidateHelper(
  z.object({
    layout_config_json: certificateLayoutSchema,
    font_config_json: z.record(z.unknown()).nullable().optional(),
    placeholder_config_json: z.record(z.unknown()).nullable().optional(),
  })
);

export const previewDraftVersionSchema = attachValidateHelper(
  z.object({
    student_name: z.string().trim().min(1).max(150).optional(),
    course_name: z.string().trim().min(1).max(255).optional(),
    instructor_name: z.string().trim().min(1).max(150).optional(),
    organization_name: z.string().trim().min(1).max(150).optional(),
    certificate_type: z.string().trim().min(1).max(100).optional(),
    duration_or_grade: z.string().trim().max(120).optional(),
    layout_config_json: certificateLayoutSchema.optional(),
  }).default({})
);

export const publishVersionSchema = attachValidateHelper(
  z.object({
    activate_on_template: z.boolean().optional().default(true),
  }).default({ activate_on_template: true })
);

export const templateListQuerySchema = attachValidateHelper(
  z.object({
    status: z.enum(['draft', 'active', 'archived']).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
);

// ---------------------------------------------------------------------------
// Course Mapping Schemas
// ---------------------------------------------------------------------------

export const upsertCourseMappingSchema = attachValidateHelper(
  z.object({
    template_id: z.coerce.number().int().positive('Template ID is required'),
    active_template_version_id: z.coerce.number().int().positive().nullable().optional(),
    issuance_policy: z.enum(['auto', 'manual']).default('auto'),
    mapping_status: z.enum(['active', 'inactive']).default('active'),
  })
);

export const updateMappingStatusSchema = attachValidateHelper(
  z.object({
    mapping_status: z.enum(['active', 'inactive']),
  })
);

export const courseMappingQuerySchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive().optional(),
    template_id: z.coerce.number().int().positive().optional(),
    mapping_status: z.enum(['active', 'inactive']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
);

// ---------------------------------------------------------------------------
// Certificate Issuance, Reissue, Revocation & Ledger Schemas
// ---------------------------------------------------------------------------

export const issueCertificateSchema = attachValidateHelper(
  z.object({
    enrollment_id: z.coerce.number().int().positive().optional(),
    user_id: z.coerce.number().int().positive().optional(),
    course_id: z.coerce.number().int().positive().optional(),
  }).refine((data) => Boolean(data.enrollment_id || (data.user_id && data.course_id)), {
    message: 'Must provide either enrollment_id or both user_id and course_id',
    path: ['enrollment_id'],
  })
);

const optionalDisplayDateField = z
  .string()
  .trim()
  .min(4, 'Invalid date')
  .max(64)
  .refine((val) => !Number.isNaN(new Date(val).getTime()), {
    message: 'Date must be a valid ISO or YYYY-MM-DD value',
  });

const manualCertificateBaseFields = {
  user_id: z.coerce.number().int().positive('Please select an existing student'),
  course_id: z.coerce.number().int().positive('Please select a course'),
  template_id: z.coerce.number().int().positive().nullable().optional(),
  template_version_id: z.coerce.number().int().positive().nullable().optional(),
  student_name: z.string().trim().min(2, 'Student display name must be at least 2 characters').max(255).optional(),
  course_name: z.string().trim().min(2, 'Course display name must be at least 2 characters').max(255).optional(),
  instructor_name: z.string().trim().min(1).max(255).nullable().optional(),
  organization_name: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(255).optional(),
  certificate_type: z.string().trim().min(2).max(120).optional(),
  completion_date: optionalDisplayDateField.optional(),
  issue_date: optionalDisplayDateField.optional(),
  duration_or_grade: z.string().trim().max(120).nullable().optional(),
};

export const manualCertificatePreviewSchema = attachValidateHelper(
  z.object({
    ...manualCertificateBaseFields,
    reason: z.string().trim().max(1000).optional(),
  })
);

export const manualCertificateIssueSchema = attachValidateHelper(
  z.object({
    ...manualCertificateBaseFields,
    reason: z
      .string()
      .trim()
      .min(5, 'Manual issuance reason must be at least 5 characters')
      .max(1000, 'Manual issuance reason must not exceed 1000 characters'),
  })
);

export const reissueCertificateSchema = attachValidateHelper(
  z.object({
    reason: z.string().trim().min(5, 'Reissue reason must be at least 5 characters').max(500),
    template_id: z.coerce.number().int().positive().optional(),
    template_version_id: z.coerce.number().int().positive().optional(),
    refresh_snapshots: z.boolean().optional(),
  })
);

export const revokeCertificateSchema = attachValidateHelper(
  z.object({
    reason: z.string().trim().min(3, 'Revocation reason must be at least 3 characters').max(1000),
  })
);

export const claimCertificateSchema = attachValidateHelper(
  z.object({
    course_id: z.coerce.number().int().positive('Course ID must be a positive integer'),
  })
);

export const certificateAdminQuerySchema = attachValidateHelper(
  z.object({
    user_id: z.coerce.number().int().positive().optional(),
    course_id: z.coerce.number().int().positive().optional(),
    template_id: z.coerce.number().int().positive().optional(),
    status: z.enum(['active', 'revoked']).optional(),
    issuance_mode: z.enum(['auto', 'automatic', 'manual', 'admin', 'reissue']).optional(),
    certificate_number: z.string().trim().max(64).optional(),
    issued_from: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'issued_from must use YYYY-MM-DD format').optional(),
    issued_to: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'issued_to must use YYYY-MM-DD format').optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
);

export const eligibilityQuerySchema = attachValidateHelper(
  z.object({
    user_id: z.coerce.number().int().positive('User ID is required'),
    course_id: z.coerce.number().int().positive('Course ID is required'),
  })
);

export const studentCertificateQuerySchema = attachValidateHelper(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
);
