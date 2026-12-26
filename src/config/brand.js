import { getCourseSiteUrl } from '../utils/urlHelper.js';

function resolveCertificatePrefix() {
  const raw = process.env.CERTIFICATE_PREFIX || 'VW';
  const cleaned = String(raw).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length >= 2 ? cleaned.slice(0, 8) : 'VW';
}

export const BRAND_CONFIG = {
  name: 'Vidyarthiwala',
  shortName: 'Vidyarthiwala',
  tagline: 'Seekho. Badho.',
  organizationSnapshot: 'Vidyarthiwala',
  certificatePrefix: resolveCertificatePrefix(),
  legacyCertificatePrefixes: ['GDX'],
  primaryColorHex: '#1B366D',
  secondaryColorHex: '#F08020',
  emailLogoPath: '/brand/vidyarthiwala-email-logo.png',
};

export function getCertificatePrefix() {
  const configured = String(BRAND_CONFIG.certificatePrefix || 'VW')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return configured.length >= 2 ? configured.slice(0, 8) : 'VW';
}

export function getEmailLogoUrl() {
  return `${getCourseSiteUrl()}${BRAND_CONFIG.emailLogoPath}`;
}

export function getVerificationBaseUrl() {
  return `${getCourseSiteUrl()}/verify`;
}

export function getCertificateVerificationUrl(verificationTokenOrNumber) {
  const baseUrl = getVerificationBaseUrl();
  if (!verificationTokenOrNumber) {
    return baseUrl;
  }
  return `${baseUrl}/${encodeURIComponent(String(verificationTokenOrNumber).trim())}`;
}

export default BRAND_CONFIG;
