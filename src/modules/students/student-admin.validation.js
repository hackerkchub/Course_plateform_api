import { z } from 'zod';

export const studentIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Student ID must be a positive integer'),
});

export const searchStudentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'active', 'blocked']).default('all'),
  course_id: z.coerce.number().int().positive().optional(),
});

export default {
  studentIdParamSchema,
  searchStudentsQuerySchema,
};
