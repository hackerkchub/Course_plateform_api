import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { getCourseSiteUrl, buildCourseUrl } from '../src/utils/urlHelper.js';
import {
  DEFAULT_MESSAGE_TEMPLATE,
  interpolateWhatsAppMessage,
  buildClickToChatUrl,
  normalizePhoneNumber,
  getCourseSiteUrl as waGetCourseSiteUrl,
  buildCourseUrl as waBuildCourseUrl,
} from '../src/modules/whatsapp/whatsapp.service.js';

describe('Phase 3B: Dynamic URL Configuration & WhatsApp Link Centralization', () => {
  const originalCourseSiteUrl = process.env.COURSE_SITE_URL;
  const originalFrontendUrl = process.env.FRONTEND_URL;

  beforeEach(() => {
    // Reset process.env overrides
    delete process.env.COURSE_SITE_URL;
    delete process.env.FRONTEND_URL;
  });

  afterEach(() => {
    // Restore original environment
    if (originalCourseSiteUrl !== undefined) {
      process.env.COURSE_SITE_URL = originalCourseSiteUrl;
    } else {
      delete process.env.COURSE_SITE_URL;
    }

    if (originalFrontendUrl !== undefined) {
      process.env.FRONTEND_URL = originalFrontendUrl;
    } else {
      delete process.env.FRONTEND_URL;
    }
  });

  // =========================================================================
  // 1. Centralized Base URL Resolution
  // =========================================================================
  describe('1. Centralized Base URL Resolution (getCourseSiteUrl)', () => {
    it('1.1 should default to https://vidyarthiwala.live when no environment variable is provided', () => {
      const url = getCourseSiteUrl();
      assert.strictEqual(url, 'https://vidyarthiwala.live');
    });

    it('1.2 should prioritize COURSE_SITE_URL when set in environment', () => {
      process.env.COURSE_SITE_URL = 'https://custom-academy.com';
      process.env.FRONTEND_URL = 'https://frontend-backup.com';

      const url = getCourseSiteUrl();
      assert.strictEqual(url, 'https://custom-academy.com');
    });

    it('1.3 should fall back to FRONTEND_URL when COURSE_SITE_URL is not provided', () => {
      process.env.FRONTEND_URL = 'https://guidexa.in';

      const url = getCourseSiteUrl();
      assert.strictEqual(url, 'https://guidexa.in');
    });

    it('1.4 should safely strip trailing slashes from base URL', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com///';
      assert.strictEqual(getCourseSiteUrl(), 'https://guidexa.com');

      process.env.COURSE_SITE_URL = 'https://live-domain.org/';
      assert.strictEqual(getCourseSiteUrl(), 'https://live-domain.org');
    });

    it('1.5 should handle whitespace around environment variable', () => {
      process.env.COURSE_SITE_URL = '  https://new-domain.com/  ';
      assert.strictEqual(getCourseSiteUrl(), 'https://new-domain.com');
    });

    it('1.6 should be exported and consistent from whatsapp.service.js', () => {
      assert.strictEqual(typeof waGetCourseSiteUrl, 'function');
      assert.strictEqual(waGetCourseSiteUrl(), getCourseSiteUrl());
    });
  });

  // =========================================================================
  // 2. Dynamic Course URL Generation & Path Normalization
  // =========================================================================
  describe('2. Dynamic Course URL Building (buildCourseUrl)', () => {
    it('2.1 should construct standard canonical route (/courses/:slug)', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com';
      const url = buildCourseUrl('mern-full-stack');
      assert.strictEqual(url, 'https://guidexa.com/courses/mern-full-stack');
    });

    it('2.2 should safely strip leading slashes from slug', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com';
      const url = buildCourseUrl('/python-data-science');
      assert.strictEqual(url, 'https://guidexa.com/courses/python-data-science');
    });

    it('2.3 should safely strip trailing slashes from slug', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com';
      const url = buildCourseUrl('ui-ux-design/');
      assert.strictEqual(url, 'https://guidexa.com/courses/ui-ux-design');
    });

    it('2.4 should guarantee zero duplicate slashes even if base URL has trailing slash and slug has leading slash', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com///';
      const url = buildCourseUrl('///cloud-devops///');
      assert.strictEqual(url, 'https://guidexa.com/courses/cloud-devops');
      assert.strictEqual(url.includes('//courses'), false);
      assert.strictEqual(url.includes('courses//'), false);
    });

    it('2.5 should fall back to base URL when slug is null, undefined, or empty', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com';
      assert.strictEqual(buildCourseUrl(null), 'https://guidexa.com');
      assert.strictEqual(buildCourseUrl(undefined), 'https://guidexa.com');
      assert.strictEqual(buildCourseUrl(''), 'https://guidexa.com');
      assert.strictEqual(buildCourseUrl('   '), 'https://guidexa.com');
      assert.strictEqual(buildCourseUrl('///'), 'https://guidexa.com');
    });

    it('2.6 should seamlessly support future domain changes via environment variable without code changes', () => {
      process.env.COURSE_SITE_URL = 'https://learn.brandnewportal.edu';
      const url = buildCourseUrl('cyber-security-analyst');
      assert.strictEqual(url, 'https://learn.brandnewportal.edu/courses/cyber-security-analyst');
    });

    it('2.7 should be exported and consistent from whatsapp.service.js', () => {
      assert.strictEqual(typeof waBuildCourseUrl, 'function');
      assert.strictEqual(waBuildCourseUrl('mern-stack'), buildCourseUrl('mern-stack'));
    });
  });

  // =========================================================================
  // 3. WhatsApp Message Interpolation & Branding Immutability
  // =========================================================================
  describe('3. WhatsApp Message Interpolation & Branding Immutability', () => {
    it('3.1 should preserve exact DEFAULT_MESSAGE_TEMPLATE with Vidyarthiwala branding and greeting', () => {
      assert.strictEqual(
        DEFAULT_MESSAGE_TEMPLATE,
        'Hi Vidyarthiwala Admissions, I would like more information about {{course_name}} (Code: {{course_code}}). Link: {{course_url}}'
      );
      assert.ok(DEFAULT_MESSAGE_TEMPLATE.startsWith('Hi Vidyarthiwala Admissions'));
    });

    it('3.2 should interpolate dynamic fallback course_url when none is explicitly passed in vars', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com';

      const interpolated = interpolateWhatsAppMessage(DEFAULT_MESSAGE_TEMPLATE, {
        courseName: 'Data Analytics with Python',
        courseCode: 'DA-PY-101',
      });

      assert.strictEqual(
        interpolated,
        'Hi Vidyarthiwala Admissions, I would like more information about Data Analytics with Python (Code: DA-PY-101). Link: https://guidexa.com'
      );
    });

    it('3.3 should dynamically update fallback URL when COURSE_SITE_URL changes', () => {
      process.env.COURSE_SITE_URL = 'https://future-live-domain.com';

      const interpolated = interpolateWhatsAppMessage(DEFAULT_MESSAGE_TEMPLATE, {
        courseName: 'Mobile App Development',
        courseCode: 'MAD-202',
      });

      assert.strictEqual(
        interpolated,
        'Hi Vidyarthiwala Admissions, I would like more information about Mobile App Development (Code: MAD-202). Link: https://future-live-domain.com'
      );
    });

    it('3.4 should preserve explicitly passed courseUrl when generated by buildCourseUrl', () => {
      process.env.COURSE_SITE_URL = 'https://guidexa.com';
      const dynamicCourseUrl = buildCourseUrl('full-stack-developer-with-mern-stack');

      const interpolated = interpolateWhatsAppMessage(DEFAULT_MESSAGE_TEMPLATE, {
        courseName: 'Full Stack Developer with MERN Stack',
        courseCode: 'FSD-MERN-001',
        courseUrl: dynamicCourseUrl,
      });

      assert.strictEqual(
        interpolated,
        'Hi Vidyarthiwala Admissions, I would like more information about Full Stack Developer with MERN Stack (Code: FSD-MERN-001). Link: https://guidexa.com/courses/full-stack-developer-with-mern-stack'
      );
    });

    it('3.5 should build click-to-chat URL with normalized phone number 9752509672 without altering brand digits', () => {
      const normalizedPhone = normalizePhoneNumber('9752509672', '+91');
      assert.strictEqual(normalizedPhone, '919752509672');

      const message = interpolateWhatsAppMessage(DEFAULT_MESSAGE_TEMPLATE, {
        courseName: 'Full Stack Development',
        courseCode: 'FSD-01',
        courseUrl: buildCourseUrl('full-stack-dev'),
      });

      const clickUrl = buildClickToChatUrl(normalizedPhone, message);
      assert.ok(clickUrl.startsWith('https://wa.me/919752509672?text='));
      assert.ok(clickUrl.includes(encodeURIComponent('Hi Vidyarthiwala Admissions')));
      assert.ok(clickUrl.includes(encodeURIComponent('https://vidyarthiwala.live/courses/full-stack-dev')));
    });
  });
});
