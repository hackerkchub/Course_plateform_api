import { z } from 'zod';

export const blogStatusEnum = z.enum([
  'draft',
  'pending_review',
  'approved',
  'published',
  'rejected',
  'archived',
  'scheduled',
]);

// 1. Category Schemas
export const createBlogCategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters').max(100),
  slug: z.string().trim().max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  icon_url: z.string().trim().url('Invalid icon URL').max(500).optional().nullable().or(z.literal('')),
  display_order: z.coerce.number().int().default(0),
  is_active: z.boolean().default(true),
});

export const updateBlogCategorySchema = createBlogCategorySchema.partial();

// 2. Tag Schemas
export const createBlogTagSchema = z.object({
  name: z.string().trim().min(2, 'Tag name must be at least 2 characters').max(50),
  slug: z.string().trim().max(60).optional(),
});

// 3. Blog Authoring Schemas (Common & Role-specific)
export const createBlogSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(255),
  slug: z.string().trim().max(255).optional(),
  excerpt: z.string().trim().max(1000).optional().nullable(),
  content: z.string().trim().min(10, 'Content must be at least 10 characters'),
  featured_image: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  featured_image_alt: z.string().trim().max(255).optional().nullable(),
  category_id: z.coerce.number().int().positive().optional().nullable(),
  tags: z.array(z.string().trim().max(50)).optional().default([]),
  is_featured: z.boolean().optional().default(false),
  status: z.enum(['draft', 'pending_review', 'published', 'scheduled']).optional().default('draft'),
  scheduled_publish_at: z.string().optional().nullable().or(z.literal('')),
  seo_title: z.string().trim().max(255).optional().nullable(),
  seo_description: z.string().trim().max(500).optional().nullable(),
  seo_keywords: z.string().trim().max(500).optional().nullable(),
  canonical_url: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  og_image_url: z.string().trim().max(500).optional().nullable().or(z.literal('')),
  author_id: z.coerce.number().int().positive().optional().nullable(),
});

export const updateBlogSchema = createBlogSchema.partial().extend({
  status: z.enum(['draft', 'pending_review', 'approved', 'rejected', 'published', 'scheduled', 'archived']).optional(),
});

// 4. Review / Moderation Schemas
export const reviewBlogSchema = z.object({
  action: z.enum(['approve', 'reject'], {
    required_error: "Action must be 'approve' or 'reject'",
  }),
  rejection_reason: z.string().trim().max(2000).optional().nullable(),
  publish_now: z.boolean().optional().default(true),
}).refine(data => {
  if (data.action === 'reject') {
    return Boolean(data.rejection_reason && data.rejection_reason.trim().length >= 3);
  }
  return true;
}, {
  message: 'A rejection reason of at least 3 characters is mandatory when rejecting a submission',
  path: ['rejection_reason'],
});

export const submitBlogSchema = z.object({
  notes: z.string().trim().max(1000).optional().nullable(),
});

export function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// 5. Query Parameter Schemas
export const listBlogsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(12),
    search: z.string().trim().optional(),
    category: z.string().trim().optional(),
    category_id: z.coerce.number().int().positive().optional(),
    tag: z.string().trim().optional(),
    status: z.string().trim().optional(),
    sort: z.enum(['newest', 'oldest', 'popular', 'title']).default('newest'),
    author_id: z.coerce.number().int().positive().optional(),
    from_date: z
      .string()
      .trim()
      .optional()
      .refine(val => !val || isValidCalendarDate(val), {
        message: 'from_date must be a valid calendar date in YYYY-MM-DD format',
      }),
    to_date: z
      .string()
      .trim()
      .optional()
      .refine(val => !val || isValidCalendarDate(val), {
        message: 'to_date must be a valid calendar date in YYYY-MM-DD format',
      }),
  })
  .refine(
    data => {
      if (data.from_date && data.to_date && isValidCalendarDate(data.from_date) && isValidCalendarDate(data.to_date)) {
        return data.from_date <= data.to_date;
      }
      return true;
    },
    {
      message: 'from_date cannot be later than to_date',
      path: ['from_date'],
    }
  );
