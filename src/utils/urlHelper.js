import { env } from '../config/env.js';

/**
 * Resolves the centralized public website base URL.
 *
 * Resolution Priority:
 * 1. process.env.COURSE_SITE_URL (active runtime / environment override)
 * 2. env?.COURSE_SITE_URL (validated configuration)
 * 3. process.env.FRONTEND_URL (non-localhost runtime override)
 * 4. env?.FRONTEND_URL (non-localhost validated configuration)
 * 5. Default fallback: 'https://vidyarthiwala.live'
 *
 * Trailing slashes are stripped to guarantee clean path composition without double slashes.
 *
 * @returns {string} Sanitized base URL without trailing slash (e.g. 'https://vidyarthiwala.live')
 */
export function getCourseSiteUrl() {
  const courseSite =
    (typeof process !== 'undefined' && process.env?.COURSE_SITE_URL && process.env.COURSE_SITE_URL.trim()) ||
    (env && typeof env.COURSE_SITE_URL === 'string' && env.COURSE_SITE_URL.trim());

  if (courseSite) {
    return courseSite.replace(/\/+$/, '');
  }

  const frontend =
    (typeof process !== 'undefined' && process.env?.FRONTEND_URL && process.env.FRONTEND_URL.trim()) ||
    (env && typeof env.FRONTEND_URL === 'string' && env.FRONTEND_URL.trim());

  if (frontend && !/^https?:\/\/localhost(:\d+)?$/i.test(frontend) && !/^https?:\/\/127\.0\.0\.1(:\d+)?$/i.test(frontend)) {
    return frontend.replace(/\/+$/, '');
  }

  return 'https://vidyarthiwala.live';
}

/**
 * Constructs a fully qualified public course URL using the centralized base URL
 * and verified frontend App Router route structure (`/courses/:slug`).
 *
 * Normalization Rules:
 * - Trailing slashes on the base URL are stripped.
 * - Leading and trailing slashes on slug are stripped.
 * - If slug is null, undefined, or empty, returns the sanitized base URL (fallback).
 * - Guarantees zero duplicate slashes in the path.
 *
 * @param {string|null|undefined} slug Course slug (e.g. 'full-stack-developer-with-mern-stack')
 * @returns {string} Fully qualified course URL (e.g. 'https://guidexa.com/courses/full-stack-developer-with-mern-stack')
 */
export function buildCourseUrl(slug) {
  const baseUrl = getCourseSiteUrl();
  if (!slug || typeof slug !== 'string') {
    return baseUrl;
  }
  const cleanSlug = slug.trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) {
    return baseUrl;
  }
  return `${baseUrl}/courses/${cleanSlug}`;
}

export default {
  getCourseSiteUrl,
  buildCourseUrl,
};
