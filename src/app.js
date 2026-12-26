import express from 'express';
import {
  helmetMiddleware,
  corsMiddleware,
  cookieParserMiddleware,
  generalRateLimiter,
} from './middleware/security.js';
import { errorHandler } from './middleware/errorHandler.js';
import notFoundHandler from './middleware/notFound.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import { categoryPublicRoutes, categoryAdminRoutes } from './modules/categories/category.routes.js';
import { subcategoryPublicRoutes, subcategoryAdminRoutes } from './modules/subcategories/subcategory.routes.js';
import { coursePublicRoutes, courseAdminRoutes, searchRoutes } from './modules/courses/course.routes.js';
import { instructorPublicRoutes, instructorAdminRoutes } from './modules/instructors/instructor.routes.js';
import {
  courseCurriculumAdminRoutes,
  moduleAdminRoutes,
  lessonAdminRoutes,
} from './modules/curriculum/curriculum.routes.js';
import {
  batchPublicRoutes,
  courseBatchAdminRoutes,
  batchAdminRoutes,
} from './modules/batches/batch.routes.js';
import fs from 'node:fs';
import path from 'node:path';
import env from './config/env.js';
import { courseContentAdminRoutes } from './modules/course-content/course-content.routes.js';
import { uploadAdminRoutes } from './modules/uploads/upload.routes.js';
import { resolveDirectorSignatureDiskPath } from './modules/uploads/upload.service.js';
import {
  materialPublicRoutes,
  courseMaterialAdminRoutes,
  materialAdminRoutes,
} from './modules/materials/material.routes.js';
import {
  demoPublicCourseRoutes,
  demoStudentRoutes,
  demoAdminCourseRoutes,
  demoAdminLeadsRoutes,
} from './modules/demo/demo.routes.js';
import {
  courseEligibilityRoutes,
  meEligibilityRoutes,
  adminCourseEligibilityRoutes,
} from './modules/eligibility/eligibility.routes.js';
import {
  enrollmentCourseRoutes,
  enrollmentStudentRoutes,
  enrollmentAdminRoutes,
} from './modules/enrollments/enrollment.routes.js';
import {
  wishlistCourseRoutes,
  wishlistStudentRoutes,
} from './modules/wishlist/wishlist.routes.js';
import {
  reviewCourseRoutes,
  reviewStudentRoutes,
  reviewAdminRoutes,
} from './modules/reviews/review.routes.js';
import {
  analyticsTrackRoutes,
  analyticsAdminCourseRoutes,
  analyticsAdminGeneralRoutes,
} from './modules/analytics/analytics.routes.js';
import { counsellorAdminRoutes } from './modules/counsellors/counsellor-admin.routes.js';
import { administratorAdminRoutes } from './modules/administrators/administrator.routes.js';
import studentAdminRoutes from './modules/students/student-admin.routes.js';
import instructorPortalRoutes from './modules/instructor-portal/instructor-portal.routes.js';
import { publicContactRouter, adminContactRouter } from './modules/contact/contact.routes.js';
import { notificationPublicRouter, notificationAdminRouter } from './modules/notifications/notification.routes.js';
import { adminWhatsAppRouter } from './modules/whatsapp/whatsapp.routes.js';
import { searchAnalyticsAdminRoutes } from './modules/search-telemetry/search-telemetry.routes.js';
import discoveryRoutes from './modules/discovery/discovery.routes.js';
import learningRoutes from './modules/learning/learning.routes.js';
import {
  studentAssessmentRoutes,
  studentMeAssessmentRoutes,
  adminQuestionRoutes,
  adminAssessmentRoutes,
  adminAttemptRoutes,
} from './modules/assessments/assessment.routes.js';
import {
  publicCertificateRoutes,
  studentCertificateRoutes,
  adminCertificateRoutes,
} from './modules/certificates/certificate.routes.js';
import instructorAnalyticsRoutes from './modules/instructor-analytics/instructor-analytics.routes.js';
import studentAnalyticsRoutes from './modules/student-analytics/student-analytics.routes.js';
import {
  instructorAssignmentRoutes,
  studentAssignmentRoutes,
  assignmentFileRoutes,
} from './modules/assignments/assignment.routes.js';
import {
  studentDiscussionRoutes,
  instructorDiscussionRoutes,
  adminDiscussionRoutes,
} from './modules/discussions/discussion.routes.js';
import {
  instructorLiveSessionRoutes,
  studentLiveSessionRoutes,
  adminLiveSessionRoutes,
} from './modules/live-sessions/live-session.routes.js';
import {
  instructorContentRoutes,
  studentContentRoutes,
} from './modules/content-delivery/content-delivery.routes.js';
import {
  blogPublicRoutes,
  blogInstructorRoutes,
  blogAdminRoutes,
} from './modules/blogs/blog.routes.js';
import { homepagePublicRoutes, homepageAdminRoutes } from './modules/homepage/homepage.routes.js';
import internalMigrationRoutes from './modules/internal/migrations.routes.js';


const app = express();

// Trust proxy for rate limiting behind reverse proxies
app.set('trust proxy', 1);

// Apply Security Middleware
app.use(helmetMiddleware);
app.use(corsMiddleware);
app.options('*', corsMiddleware);
app.use(cookieParserMiddleware);
app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf.toString('utf8');
  },
}));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Explicit dynamic handler for canonical reusable Director signature (PNG or JPEG) with no-store cache headers
app.get('/files/certificate-assets/system/director-signature', (_req, res) => {
  const resolved = resolveDirectorSignatureDiskPath();
  if (!resolved || !fs.existsSync(resolved.diskPath)) {
    return res.status(404).json({
      success: false,
      message: 'Director signature image has not been uploaded',
    });
  }
  res.setHeader('Content-Type', resolved.mime);
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  return res.sendFile(resolved.diskPath);
});

// Serve public uploads statically under /files (Section 12: uploads/public)
app.use('/files', express.static(path.resolve(process.cwd(), env.UPLOAD_DIR, 'public')));
// Fallback static route for bundled institutional certificate assets (/files/certificate-assets/system/*)
app.use('/files/certificate-assets/system', express.static(path.resolve(process.cwd(), 'src/assets/certificates')));

// Apply rate limiter to /api routes
app.use('/api', generalRateLimiter);

// Mount Health Endpoints under /api/health
app.use('/api/health', healthRoutes);

// Mount Internal Deployment Migration Endpoints (HMAC-SHA256 authenticated; must precede /api student routers using router.use(authenticate))
app.use('/api/internal/migrations', internalMigrationRoutes);

// Mount Auth Endpoints under /api/auth (Phase 4)
app.use('/api/auth', authRoutes);

// Mount Phase 5, 6 & 7 Catalog Hierarchy, Course Management, Curriculum, Batches, Content & Materials

// Public APIs
app.use('/api/categories/:catSlug/subcategories', subcategoryPublicRoutes);
app.use('/api/categories', categoryPublicRoutes);
app.use('/api/courses', batchPublicRoutes);
app.use('/api/courses', materialPublicRoutes);
app.use('/api/courses', demoPublicCourseRoutes);
app.use('/api/courses', courseEligibilityRoutes);
app.use('/api/courses', enrollmentCourseRoutes);
app.use('/api/courses', wishlistCourseRoutes);
app.use('/api/courses', reviewCourseRoutes);
app.use('/api/courses', analyticsTrackRoutes);
app.use('/api/courses', coursePublicRoutes);
app.use('/api/discovery', discoveryRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/instructors', instructorPublicRoutes);
app.use('/api/contact', publicContactRouter);
app.use('/api/notifications', notificationPublicRouter);
app.use('/api/certificates', publicCertificateRoutes);
app.use('/api/blogs', blogPublicRoutes);
app.use('/api/homepage', homepagePublicRoutes);

// Instructor Teaching Dashboard & Course Analytics APIs (Phase 9)
app.use('/api/instructor/analytics', instructorAnalyticsRoutes);

// Student Performance Analytics & Learning Insights APIs (Phase 10)
app.use('/api/student/analytics', studentAnalyticsRoutes);
app.use('/api/me/analytics', studentAnalyticsRoutes);

// Assignment Submission & Project Evaluation APIs (Phase 11)
app.use('/api/instructor/assignments', instructorAssignmentRoutes);
app.use('/api/student/assignments', studentAssignmentRoutes);
app.use('/api/assignments', assignmentFileRoutes);

// Discussion Forum & Doubt Management APIs (Phase 12)
app.use('/api/discussions', studentDiscussionRoutes);
app.use('/api/instructor/discussions', instructorDiscussionRoutes);

// Live Class & Session Management APIs (Phase 13)
app.use('/api/instructor/live-sessions', instructorLiveSessionRoutes);
app.use('/api/student/live-sessions', studentLiveSessionRoutes);

// Course Content Delivery & Video Learning APIs (Phase 14)
app.use('/api/instructor/content', instructorContentRoutes);
app.use('/api/student/content', studentContentRoutes);

// Instructor Portal APIs
app.use('/api/instructor/blogs', blogInstructorRoutes);
app.use('/api/instructor', instructorPortalRoutes);

// Student Me APIs
app.use('/api/me', demoStudentRoutes);
app.use('/api/me', meEligibilityRoutes);
app.use('/api/me', enrollmentStudentRoutes);
app.use('/api/me', learningRoutes);
app.use('/api/me/assessments', studentMeAssessmentRoutes);
app.use('/api/me', wishlistStudentRoutes);
app.use('/api/me', reviewStudentRoutes);

// Student Assessment & Quiz APIs
app.use('/api', studentAssessmentRoutes);

// Student Certificate APIs
app.use('/api/certificates', studentCertificateRoutes);

// Admin APIs
app.use('/api/admin/certificates', adminCertificateRoutes);
app.use('/api/admin/questions', adminQuestionRoutes);
app.use('/api/admin/assessments', adminAssessmentRoutes);
app.use('/api/admin/attempts', adminAttemptRoutes);
app.use('/api/admin/uploads', uploadAdminRoutes);
app.use('/api/admin/enrollments', enrollmentAdminRoutes);
app.use('/api/admin/reviews', reviewAdminRoutes);
app.use('/api/admin/demo-requests', demoAdminLeadsRoutes);
app.use('/api/admin/courses', analyticsAdminCourseRoutes);
app.use('/api/admin/courses', demoAdminCourseRoutes);
app.use('/api/admin/courses', adminCourseEligibilityRoutes);
app.use('/api/admin/categories', categoryAdminRoutes);
app.use('/api/admin/subcategories', subcategoryAdminRoutes);
app.use('/api/admin/courses', courseCurriculumAdminRoutes);
app.use('/api/admin/courses', courseBatchAdminRoutes);
app.use('/api/admin/courses', courseContentAdminRoutes);
app.use('/api/admin/courses', courseMaterialAdminRoutes);
app.use('/api/admin/courses', courseAdminRoutes);
app.use('/api/admin/modules', moduleAdminRoutes);
app.use('/api/admin/lessons', lessonAdminRoutes);
app.use('/api/admin/batches', batchAdminRoutes);
app.use('/api/admin/materials', materialAdminRoutes);
app.use('/api/admin/instructors', instructorAdminRoutes);
app.use('/api/admin/contacts', adminContactRouter);
app.use('/api/admin/notifications', notificationAdminRouter);
app.use('/api/admin/whatsapp', adminWhatsAppRouter);
app.use('/api/admin/users/counsellors', counsellorAdminRoutes);
app.use('/api/admin/administrators', administratorAdminRoutes);
app.use('/api/admin/users/students', studentAdminRoutes);
app.use('/api/admin/analytics/search', searchAnalyticsAdminRoutes);
app.use('/api/admin/discussions', adminDiscussionRoutes);
app.use('/api/admin/live-sessions', adminLiveSessionRoutes);
app.use('/api/admin/blogs', blogAdminRoutes);
app.use('/api/admin/homepage', homepageAdminRoutes);
app.use('/api/admin', analyticsAdminGeneralRoutes);

// Placeholder root API info route
app.get('/api', (req, res) => {
  res.json({
    success: true,
    message: 'Course Platform API v1.0',
    documentation: '/api/docs',
  });
});

// 404 handler for unmatched routes
app.use(notFoundHandler);

// Centralized error handler
app.use(errorHandler);

export { app };
export default app;

