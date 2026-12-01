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

export const verifyIdentifierParamSchema = attachValidateHelper(
  z.object({
    identifier: z.string().trim().min(3, 'Identifier must be at least 3 characters').max(64),
  })
);

// ---------------------------------------------------------------------------
// Request Body Schemas
// ---------------------------------------------------------------------------

export const issueCertificateSchema = attachValidateHelper(
  z.object({
    enrollment_id: z.coerce.number().int().positive().optional(),
    user_id: z.coerce.number().int().positive().optional(),
    course_id: z.coerce.number().int().positive().optional(),
  }).refine((data) => {
    return Boolean(data.enrollment_id || (data.user_id && data.course_id));
  }, {
    message: 'Must provide either enrollment_id or both user_id and course_id',
    path: ['enrollment_id'],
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

// ---------------------------------------------------------------------------
// Query Schemas
// ---------------------------------------------------------------------------

export const certificateAdminQuerySchema = attachValidateHelper(
  z.object({
    user_id: z.coerce.number().int().positive().optional(),
    course_id: z.coerce.number().int().positive().optional(),
    status: z.enum(['active', 'revoked']).optional(),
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
