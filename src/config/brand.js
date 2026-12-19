import { getCourseSiteUrl } from '../utils/urlHelper.js';

export const BRAND_CONFIG = {
  name: 'Vidyarthiwala',
  shortName: 'Vidyarthiwala',
  tagline: 'Seekho. Badho.',
  organizationSnapshot: 'Vidyarthiwala',
  primaryColorHex: '#1B366D',
  secondaryColorHex: '#F08020',
  emailLogoPath: '/brand/vidyarthiwala-email-logo.png',
};

export function getEmailLogoUrl() {
  return `${getCourseSiteUrl()}${BRAND_CONFIG.emailLogoPath}`;
}

export function getVerificationBaseUrl() {
  return `${getCourseSiteUrl()}/verify`;
}

export default BRAND_CONFIG;
