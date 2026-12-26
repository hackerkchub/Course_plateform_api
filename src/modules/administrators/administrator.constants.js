export const ADMIN_PERMISSION_MODULES = [
  'dashboard',
  'courses',
  'blogs',
  'categories',
  'instructors',
  'counsellors',
  'enrollments',
  'contacts',
  'demo_leads',
  'eligibility',
  'certificates',
  'reviews',
  'whatsapp',
  'notifications',
  'media',
  'homepage',
  'system_health',
  'admin_management',
];

export const DEFAULT_ADMIN_PERMISSIONS = ADMIN_PERMISSION_MODULES.filter(
  (perm) => perm !== 'admin_management'
);

export const SUPER_ADMIN_PERMISSIONS = [...ADMIN_PERMISSION_MODULES];

export default {
  ADMIN_PERMISSION_MODULES,
  DEFAULT_ADMIN_PERMISSIONS,
  SUPER_ADMIN_PERMISSIONS,
};
