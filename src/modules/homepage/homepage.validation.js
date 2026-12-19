import { z } from 'zod';
import { HOMEPAGE_SECTION_KEYS } from './homepage.constants.js';

const safeAssetOrLinkSchema = z
  .string()
  .trim()
  .max(500, 'URL must not exceed 500 characters')
  .refine(
    (val) => {
      if (!val) return true;
      const lower = val.toLowerCase();
      if (
        lower.startsWith('javascript:') ||
        lower.startsWith('data:') ||
        lower.startsWith('vbscript:')
      ) {
        return false;
      }
      if (val.startsWith('/')) {
        return !val.startsWith('//');
      }
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must be a relative path (/...) or http(s):// URL without unsafe protocols' }
  );

const nullableUrlSchema = safeAssetOrLinkSchema.nullable().optional().or(z.literal('').transform(() => null));

const plainText = (minLen, maxLen, fieldLabel) =>
  z
    .string()
    .trim()
    .min(minLen, `${fieldLabel} must be at least ${minLen} character(s)`)
    .max(maxLen, `${fieldLabel} must not exceed ${maxLen} characters`)
    .refine((val) => !/[<>]/.test(val), {
      message: `${fieldLabel} must not contain HTML tags (< or >)`,
    });

const optionalPlainText = (maxLen, fieldLabel) =>
  z
    .string()
    .trim()
    .max(maxLen, `${fieldLabel} must not exceed ${maxLen} characters`)
    .refine((val) => !/[<>]/.test(val), {
      message: `${fieldLabel} must not contain HTML tags (< or >)`,
    })
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null));

export const homepageIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Record ID must be a positive integer'),
});

const heroSchema = z.object({
  badge_text: optionalPlainText(80, 'Hero badge text'),
  title: plainText(5, 180, 'Hero title'),
  subtitle: plainText(10, 420, 'Hero subtitle'),
  primary_cta_label: plainText(2, 50, 'Primary CTA label'),
  primary_cta_href: safeAssetOrLinkSchema.default('/courses'),
  secondary_cta_label: optionalPlainText(50, 'Secondary CTA label'),
  secondary_cta_href: nullableUrlSchema,
  image_url: nullableUrlSchema,
  image_alt: optionalPlainText(160, 'Hero image alt text'),
});

const bannerItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: optionalPlainText(60, 'Banner label'),
  text: plainText(4, 240, 'Banner message'),
  cta_label: optionalPlainText(50, 'Banner CTA label'),
  cta_href: nullableUrlSchema,
  is_active: z.boolean().default(true),
});

const cardItemSchema = z.object({
  key: z.string().trim().min(1).max(64),
  title: plainText(2, 90, 'Card title'),
  description: plainText(5, 280, 'Card description'),
  icon: z.string().trim().min(1).max(40).default('Sparkles'),
});

const appPromoSchema = z.object({
  enabled: z.boolean().default(true),
  badge_text: optionalPlainText(60, 'App promo badge'),
  title: plainText(4, 160, 'App promo title'),
  subtitle: plainText(8, 360, 'App promo subtitle'),
  features: z.array(plainText(3, 140, 'App feature')).max(6).default([]),
  google_play_url: nullableUrlSchema,
  app_store_url: nullableUrlSchema,
  mockup_image_url: nullableUrlSchema,
});

const footerSchema = z.object({
  about_text: plainText(10, 400, 'Footer about text'),
  support_email: z
    .string()
    .trim()
    .email('Support email must be a valid email address')
    .max(160)
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  contact_phone: optionalPlainText(40, 'Contact phone'),
  social_links: z
    .object({
      linkedin: nullableUrlSchema,
      twitter: nullableUrlSchema,
      youtube: nullableUrlSchema,
      instagram: nullableUrlSchema,
      github: nullableUrlSchema,
    })
    .default({}),
  copyright_text: optionalPlainText(160, 'Copyright text'),
});

const seoSchema = z.object({
  meta_title: plainText(5, 160, 'Meta title'),
  meta_description: plainText(10, 320, 'Meta description'),
  canonical_url: nullableUrlSchema,
  og_title: optionalPlainText(160, 'Open Graph title'),
  og_description: optionalPlainText(320, 'Open Graph description'),
  og_image_url: nullableUrlSchema,
});

export const updateHomepageSettingsSchema = z
  .object({
    hero: heroSchema.optional(),
    banners: z.array(bannerItemSchema).max(6).optional(),
    benefits: z.array(cardItemSchema).min(1).max(9).optional(),
    why_choose: z.array(cardItemSchema).min(1).max(9).optional(),
    app_promo: appPromoSchema.optional(),
    footer: footerSchema.optional(),
    seo: seoSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one homepage settings block must be provided',
  });

const sectionItemSchema = z.object({
  section_key: z.enum(HOMEPAGE_SECTION_KEYS),
  title: plainText(2, 180, 'Section title'),
  subtitle: optionalPlainText(400, 'Section subtitle'),
  badge_text: optionalPlainText(80, 'Section badge'),
  is_visible: z.boolean(),
  display_order: z.coerce.number().int().min(1).max(100),
  config_json: z
    .object({
      max_items: z.coerce.number().int().min(1).max(24).optional(),
      featured_course_ids: z.array(z.coerce.number().int().positive()).max(12).optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
});

export const updateHomepageSectionsSchema = z.object({
  sections: z
    .array(sectionItemSchema)
    .min(1, 'At least one section configuration is required')
    .max(HOMEPAGE_SECTION_KEYS.length),
});

export const createTestimonialSchema = z.object({
  student_name: plainText(2, 120, 'Student name'),
  student_role: optionalPlainText(160, 'Student role'),
  course_name: plainText(2, 180, 'Course name'),
  profile_image_url: nullableUrlSchema,
  rating: z.coerce.number().int().min(1).max(5).default(5),
  review_text: plainText(10, 1000, 'Review text'),
  video_url: nullableUrlSchema,
  is_published: z.boolean().default(true),
  display_order: z.coerce.number().int().min(0).max(9999).default(0),
});

export const updateTestimonialSchema = createTestimonialSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update testimonial',
  });

export const createSuccessStorySchema = z.object({
  student_name: plainText(2, 120, 'Student name'),
  achievement_title: plainText(2, 180, 'Achievement title'),
  course_name: optionalPlainText(180, 'Course name'),
  score_or_outcome: optionalPlainText(120, 'Outcome label'),
  story_text: plainText(10, 1000, 'Story summary'),
  avatar_url: nullableUrlSchema,
  is_published: z.boolean().default(true),
  display_order: z.coerce.number().int().min(0).max(9999).default(0),
});

export const updateSuccessStorySchema = createSuccessStorySchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update success story',
  });

export const createFaqSchema = z.object({
  question: plainText(5, 300, 'Question'),
  answer: plainText(10, 2000, 'Answer'),
  category: optionalPlainText(100, 'FAQ category'),
  is_active: z.boolean().default(true),
  display_order: z.coerce.number().int().min(0).max(9999).default(0),
});

export const updateFaqSchema = createFaqSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update FAQ',
  });

export default {
  homepageIdParamSchema,
  updateHomepageSettingsSchema,
  updateHomepageSectionsSchema,
  createTestimonialSchema,
  updateTestimonialSchema,
  createSuccessStorySchema,
  updateSuccessStorySchema,
  createFaqSchema,
  updateFaqSchema,
};
