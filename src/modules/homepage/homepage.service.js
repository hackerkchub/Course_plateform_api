import { AppError } from '../../middleware/errorHandler.js';
import { findActiveCategories } from '../categories/category.repository.js';
import { findActiveInstructors } from '../instructors/instructor.repository.js';
import * as homepageRepo from './homepage.repository.js';
import {
  DEFAULT_HOMEPAGE_FAQS,
  DEFAULT_HOMEPAGE_SECTIONS,
  DEFAULT_HOMEPAGE_SETTINGS,
} from './homepage.constants.js';

export async function getPublicHomepageData(deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const fetchCategories = deps.findActiveCategories || findActiveCategories;
  const fetchInstructors = deps.findActiveInstructors || findActiveInstructors;

  const [settings, sections, categories, instructors, testimonials, successStories, faqs, stats] =
    await Promise.all([
      repo.getHomepageSettings().catch(() => ({ ...DEFAULT_HOMEPAGE_SETTINGS, updated_at: null })),
      repo.getHomepageSections({ onlyVisible: true }).catch(() =>
        DEFAULT_HOMEPAGE_SECTIONS.filter((s) => s.is_visible)
      ),
      fetchCategories(true).catch(() => []),
      fetchInstructors().catch(() => []),
      repo.listTestimonials({ onlyPublished: true }).catch(() => []),
      repo.listSuccessStories({ onlyPublished: true }).catch(() => []),
      repo.listFaqs({ onlyActive: true }).catch(() => DEFAULT_HOMEPAGE_FAQS),
      repo.getVerifiedPlatformStats().catch(() => ({
        published_courses: 0,
        active_categories: 0,
        active_instructors: 0,
        active_enrollments: 0,
        completed_enrollments: 0,
        issued_certificates: 0,
      })),
    ]);

  const popularSection = sections.find((s) => s.section_key === 'popular_courses');
  const featuredCourseIds = popularSection?.config_json?.featured_course_ids || [];
  const courseLimit = Math.min(Math.max(Number(popularSection?.config_json?.max_items || 8), 4), 16);

  const courses = await repo
    .getHomepageCourses({ featuredCourseIds, limit: courseLimit })
    .catch(() => []);

  return {
    settings,
    sections,
    categories,
    popular_courses: courses,
    instructors: instructors.slice(0, 12),
    testimonials,
    success_stories: successStories,
    faqs,
    stats,
  };
}

export async function getAdminHomepageOverview(deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const fetchCategories = deps.findActiveCategories || findActiveCategories;
  const fetchInstructors = deps.findActiveInstructors || findActiveInstructors;

  const [
    settings,
    sections,
    testimonials,
    successStories,
    faqs,
    stats,
    categories,
    instructors,
    courses,
  ] = await Promise.all([
    repo.getHomepageSettings(),
    repo.getHomepageSections({ onlyVisible: false }),
    repo.listTestimonials({ onlyPublished: false }),
    repo.listSuccessStories({ onlyPublished: false }),
    repo.listFaqs({ onlyActive: false }),
    repo.getVerifiedPlatformStats(),
    fetchCategories(true).catch(() => []),
    fetchInstructors().catch(() => []),
    repo.getHomepageCourses({ limit: 24 }).catch(() => []),
  ]);

  return {
    settings,
    sections,
    testimonials,
    success_stories: successStories,
    faqs,
    stats,
    catalog_summary: {
      categories_count: categories.length,
      instructors_count: instructors.length,
      courses,
    },
  };
}

export async function updateAdminHomepageSettings(payload, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  return repo.upsertHomepageSettings(payload, actorId, ipAddress);
}

export async function updateAdminHomepageSections(sections, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  return repo.upsertHomepageSections(sections, actorId, ipAddress);
}

export async function createAdminTestimonial(data, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  return repo.createTestimonial(data, actorId, ipAddress);
}

export async function updateAdminTestimonial(id, data, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const existing = await repo.findTestimonialById(id);
  if (!existing) {
    throw new AppError('Testimonial not found', 404);
  }
  return repo.updateTestimonial(id, data, existing, actorId, ipAddress);
}

export async function deleteAdminTestimonial(id, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const existing = await repo.findTestimonialById(id);
  if (!existing) {
    throw new AppError('Testimonial not found', 404);
  }
  await repo.deleteTestimonial(id, existing, actorId, ipAddress);
  return { id: Number(id) };
}

export async function createAdminSuccessStory(data, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  return repo.createSuccessStory(data, actorId, ipAddress);
}

export async function updateAdminSuccessStory(id, data, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const existing = await repo.findSuccessStoryById(id);
  if (!existing) {
    throw new AppError('Success story not found', 404);
  }
  return repo.updateSuccessStory(id, data, existing, actorId, ipAddress);
}

export async function deleteAdminSuccessStory(id, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const existing = await repo.findSuccessStoryById(id);
  if (!existing) {
    throw new AppError('Success story not found', 404);
  }
  await repo.deleteSuccessStory(id, existing, actorId, ipAddress);
  return { id: Number(id) };
}

export async function createAdminFaq(data, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  return repo.createFaq(data, actorId, ipAddress);
}

export async function updateAdminFaq(id, data, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const existing = await repo.findFaqById(id);
  if (!existing) {
    throw new AppError('FAQ item not found', 404);
  }
  return repo.updateFaq(id, data, existing, actorId, ipAddress);
}

export async function deleteAdminFaq(id, actorId, ipAddress = null, deps = {}) {
  const repo = deps.homepageRepo || homepageRepo;
  const existing = await repo.findFaqById(id);
  if (!existing) {
    throw new AppError('FAQ item not found', 404);
  }
  await repo.deleteFaq(id, existing, actorId, ipAddress);
  return { id: Number(id) };
}

export default {
  getPublicHomepageData,
  getAdminHomepageOverview,
  updateAdminHomepageSettings,
  updateAdminHomepageSections,
  createAdminTestimonial,
  updateAdminTestimonial,
  deleteAdminTestimonial,
  createAdminSuccessStory,
  updateAdminSuccessStory,
  deleteAdminSuccessStory,
  createAdminFaq,
  updateAdminFaq,
  deleteAdminFaq,
};
