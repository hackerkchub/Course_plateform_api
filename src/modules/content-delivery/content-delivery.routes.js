import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validateParams, validateBody } from '../../middleware/validate.js';
import {
  courseIdParamSchema,
  lessonIdParamSchema,
  moduleIdParamSchema,
  contentIdParamSchema,
  resourceIdParamSchema,
  lessonAndResourceParamSchema,
  createModuleSchema,
  updateModuleSchema,
  reorderModulesSchema,
  createLessonSchema,
  updateLessonSchema,
  reorderLessonsSchema,
  upsertVideoMetadataSchema,
  createLessonContentSchema,
  updateLessonContentSchema,
  createResourceSchema,
  updateResourceSchema,
  saveVideoProgressSchema,
} from './content-delivery.validation.js';
import * as controller from './content-delivery.controller.js';

// ---------------------------------------------------------------------------
// 1. Instructor Content Delivery Routes (/api/instructor/content)
// ---------------------------------------------------------------------------

export const instructorContentRoutes = Router();
instructorContentRoutes.use(authenticate, authorize('instructor', 'admin', 'super_admin'));

// Modules
instructorContentRoutes.post(
  '/courses/:courseId/modules',
  validateParams(courseIdParamSchema),
  validateBody(createModuleSchema),
  controller.createModule
);

instructorContentRoutes.get(
  '/courses/:courseId/modules',
  validateParams(courseIdParamSchema),
  controller.listModules
);

instructorContentRoutes.put(
  '/modules/:moduleId',
  validateParams(moduleIdParamSchema),
  validateBody(updateModuleSchema),
  controller.updateModule
);

instructorContentRoutes.delete(
  '/modules/:moduleId',
  validateParams(moduleIdParamSchema),
  controller.deleteModule
);

instructorContentRoutes.post(
  '/courses/:courseId/modules/reorder',
  validateParams(courseIdParamSchema),
  validateBody(reorderModulesSchema),
  controller.reorderModules
);

// Lessons
instructorContentRoutes.post(
  '/lessons',
  validateBody(createLessonSchema),
  controller.createLesson
);

instructorContentRoutes.get(
  '/modules/:moduleId/lessons',
  validateParams(moduleIdParamSchema),
  controller.listLessons
);

instructorContentRoutes.put(
  '/lessons/:lessonId',
  validateParams(lessonIdParamSchema),
  validateBody(updateLessonSchema),
  controller.updateLesson
);

instructorContentRoutes.delete(
  '/lessons/:lessonId',
  validateParams(lessonIdParamSchema),
  controller.deleteLesson
);

instructorContentRoutes.post(
  '/modules/:moduleId/lessons/reorder',
  validateParams(moduleIdParamSchema),
  validateBody(reorderLessonsSchema),
  controller.reorderLessons
);

// Video Metadata
instructorContentRoutes.put(
  '/lessons/:lessonId/video',
  validateParams(lessonIdParamSchema),
  validateBody(upsertVideoMetadataSchema),
  controller.upsertVideoMetadata
);

instructorContentRoutes.get(
  '/lessons/:lessonId/video',
  validateParams(lessonIdParamSchema),
  controller.getVideoMetadata
);

// Lesson Content Blocks
instructorContentRoutes.post(
  '/lessons/:lessonId/contents',
  validateParams(lessonIdParamSchema),
  validateBody(createLessonContentSchema),
  controller.createLessonContent
);

instructorContentRoutes.put(
  '/contents/:contentId',
  validateParams(contentIdParamSchema),
  validateBody(updateLessonContentSchema),
  controller.updateLessonContent
);

instructorContentRoutes.delete(
  '/contents/:contentId',
  validateParams(contentIdParamSchema),
  controller.deleteLessonContent
);

// Lesson Downloadable Resources
instructorContentRoutes.post(
  '/lessons/:lessonId/resources',
  validateParams(lessonIdParamSchema),
  validateBody(createResourceSchema),
  controller.createResource
);

instructorContentRoutes.put(
  '/resources/:resourceId',
  validateParams(resourceIdParamSchema),
  validateBody(updateResourceSchema),
  controller.updateResource
);

instructorContentRoutes.delete(
  '/resources/:resourceId',
  validateParams(resourceIdParamSchema),
  controller.deleteResource
);

// Analytics
instructorContentRoutes.get(
  '/courses/:courseId/analytics',
  validateParams(courseIdParamSchema),
  controller.getCourseContentAnalytics
);

instructorContentRoutes.get(
  '/lessons/:lessonId/analytics',
  validateParams(lessonIdParamSchema),
  controller.getLessonAnalytics
);

// ---------------------------------------------------------------------------
// 2. Student Content Delivery Routes (/api/student/content)
// ---------------------------------------------------------------------------

export const studentContentRoutes = Router();
studentContentRoutes.use(authenticate);

// Curriculum access
studentContentRoutes.get(
  '/courses/:courseId/curriculum',
  validateParams(courseIdParamSchema),
  controller.getStudentCourseCurriculum
);

// Lesson playback & details
studentContentRoutes.get(
  '/lessons/:lessonId',
  validateParams(lessonIdParamSchema),
  controller.getLessonDetails
);

// Playback heartbeat & progress tracking
studentContentRoutes.post(
  '/lessons/:lessonId/progress',
  validateParams(lessonIdParamSchema),
  validateBody(saveVideoProgressSchema),
  controller.saveVideoProgress
);

// Explicit lesson completion (articles/documents/manual)
studentContentRoutes.post(
  '/lessons/:lessonId/complete',
  validateParams(lessonIdParamSchema),
  controller.completeLesson
);

// Secure downloadable resource
studentContentRoutes.get(
  '/lessons/:lessonId/resources/:resourceId/download',
  validateParams(lessonAndResourceParamSchema),
  controller.downloadResource
);

export default {
  instructorContentRoutes,
  studentContentRoutes,
};
