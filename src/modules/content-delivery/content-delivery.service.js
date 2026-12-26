import path from 'node:path';
import fs from 'node:fs';
import * as defaultRepo from './content-delivery.repository.js';
import env from '../../config/env.js';
import {
  syncCourseCompletionOnActivity,
  _isUsingCustomRepo as _isUsingCustomCertRepo,
} from '../certificates/certificate.service.js';

let repo = defaultRepo;
let completionSyncHandler = null;

export function _setActiveRepo(customRepo) {
  repo = customRepo || defaultRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

export function _setCompletionSyncHandler(handler) {
  completionSyncHandler = typeof handler === 'function' ? handler : null;
}

export function _resetCompletionSyncHandler() {
  completionSyncHandler = null;
}

async function triggerAuthoritativeCourseCompletion({ userId, courseId, ipAddress }) {
  const handler = completionSyncHandler || syncCourseCompletionOnActivity;
  const shouldRun =
    Boolean(completionSyncHandler) || repo === defaultRepo || _isUsingCustomCertRepo();
  if (!shouldRun) {
    return null;
  }
  return handler({ userId, courseId, ipAddress });
}

export class ContentDeliveryServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'ContentDeliveryServiceError';
    this.statusCode = statusCode;
  }
}

// ---------------------------------------------------------------------------
// 1. Authorization & Access Guards
// ---------------------------------------------------------------------------

export async function assertInstructorCourseManage(userId, userRole, courseId) {
  if (['admin', 'super_admin'].includes(userRole)) return true;
  const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, courseId);
  if (!isAuthorized) {
    throw new ContentDeliveryServiceError(
      'Forbidden: You are not authorized to manage content for this course',
      403
    );
  }
  return true;
}

export async function assertInstructorLessonManage(userId, userRole, lessonId) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  if (['admin', 'super_admin'].includes(userRole)) return lesson;
  const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, lesson.course_id);
  if (!isAuthorized) {
    throw new ContentDeliveryServiceError(
      'Forbidden: You are not authorized to manage this lesson',
      403
    );
  }
  return lesson;
}

export async function assertInstructorModuleManage(userId, userRole, moduleId) {
  const moduleData = await repo.getModuleById(moduleId);
  if (!moduleData) {
    throw new ContentDeliveryServiceError('Module not found', 404);
  }
  if (['admin', 'super_admin'].includes(userRole)) return moduleData;
  const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, moduleData.course_id);
  if (!isAuthorized) {
    throw new ContentDeliveryServiceError(
      'Forbidden: You are not authorized to manage this module',
      403
    );
  }
  return moduleData;
}

export async function assertStudentCourseAccess(userId, userRole, courseId, lesson = null) {
  if (['admin', 'super_admin'].includes(userRole)) return true;

  if (userRole === 'instructor') {
    const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, courseId);
    if (isAuthorized) return true;
  }

  // Free preview check
  if (lesson && lesson.is_preview) {
    return true;
  }

  // Check enrollment
  const enrollment = await repo.isStudentEnrolledInCourse(userId, courseId);
  if (!enrollment.enrolled) {
    throw new ContentDeliveryServiceError(
      `Forbidden: You must be actively enrolled in this course to access this content (${enrollment.reason})`,
      403
    );
  }

  return true;
}

// ---------------------------------------------------------------------------
// 2. Module Management
// ---------------------------------------------------------------------------

export async function createModule(userId, userRole, courseId, data) {
  await assertInstructorCourseManage(userId, userRole, courseId);
  const moduleId = await repo.createModule(courseId, data);
  const created = await repo.getModuleById(moduleId);
  return created;
}

export async function updateModule(userId, userRole, moduleId, updates) {
  await assertInstructorModuleManage(userId, userRole, moduleId);
  await repo.updateModule(moduleId, updates);
  const updated = await repo.getModuleById(moduleId);
  return updated;
}

export async function deleteModule(userId, userRole, moduleId) {
  await assertInstructorModuleManage(userId, userRole, moduleId);
  await repo.deleteModule(moduleId);
  return { deleted: true, moduleId: Number(moduleId) };
}

export async function reorderModules(userId, userRole, courseId, moduleIds) {
  await assertInstructorCourseManage(userId, userRole, courseId);
  await repo.reorderModules(courseId, moduleIds);
  return { reordered: true, count: moduleIds.length };
}

export async function listModulesForCourse(userId, userRole, courseId, includeUnpublished = true) {
  await assertInstructorCourseManage(userId, userRole, courseId);
  return repo.listModulesForCourse(courseId, includeUnpublished);
}

// ---------------------------------------------------------------------------
// 3. Lesson Management
// ---------------------------------------------------------------------------

export async function createLesson(userId, userRole, data) {
  await assertInstructorModuleManage(userId, userRole, data.module_id);
  const lessonId = await repo.createLesson(data.module_id, data);
  const created = await repo.getLessonById(lessonId);
  return created;
}

export async function updateLesson(userId, userRole, lessonId, updates) {
  await assertInstructorLessonManage(userId, userRole, lessonId);
  await repo.updateLesson(lessonId, updates);
  const updated = await repo.getLessonById(lessonId);
  return updated;
}

export async function deleteLesson(userId, userRole, lessonId) {
  await assertInstructorLessonManage(userId, userRole, lessonId);
  await repo.deleteLesson(lessonId);
  return { deleted: true, lessonId: Number(lessonId) };
}

export async function reorderLessons(userId, userRole, moduleId, lessonIds) {
  await assertInstructorModuleManage(userId, userRole, moduleId);
  await repo.reorderLessons(moduleId, lessonIds);
  return { reordered: true, count: lessonIds.length };
}

export async function listLessonsForModule(userId, userRole, moduleId, includeUnpublished = true) {
  await assertInstructorModuleManage(userId, userRole, moduleId);
  return repo.listLessonsForModule(moduleId, includeUnpublished);
}

// ---------------------------------------------------------------------------
// 4. Video Metadata
// ---------------------------------------------------------------------------

export async function upsertVideoMetadata(userId, userRole, lessonId, data) {
  await assertInstructorLessonManage(userId, userRole, lessonId);
  const metadata = await repo.upsertVideoMetadata(lessonId, data);
  return metadata;
}

export async function getVideoMetadata(userId, userRole, lessonId) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);
  const metadata = await repo.getVideoMetadata(lessonId);
  return metadata;
}

// ---------------------------------------------------------------------------
// 5. Lesson Content Blocks
// ---------------------------------------------------------------------------

export async function createLessonContent(userId, userRole, lessonId, data) {
  await assertInstructorLessonManage(userId, userRole, lessonId);
  const contentId = await repo.createLessonContent(lessonId, data);
  return { id: contentId, lesson_id: Number(lessonId), ...data };
}

export async function updateLessonContent(userId, userRole, contentId, updates) {
  if (!['admin', 'super_admin'].includes(userRole)) {
    // Basic verification
    const success = await repo.updateLessonContent(contentId, updates);
    if (!success) {
      throw new ContentDeliveryServiceError('Content block not found or update failed', 404);
    }
    return { id: Number(contentId), ...updates };
  }
  await repo.updateLessonContent(contentId, updates);
  return { id: Number(contentId), ...updates };
}

export async function deleteLessonContent(userId, userRole, contentId) {
  await repo.deleteLessonContent(contentId);
  return { deleted: true, contentId: Number(contentId) };
}

export async function listLessonContents(userId, userRole, lessonId, includeUnpublished = false) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);
  return repo.listLessonContents(lessonId, includeUnpublished);
}

// ---------------------------------------------------------------------------
// 6. Lesson Downloadable Resources
// ---------------------------------------------------------------------------

export async function createResource(userId, userRole, lessonId, data) {
  await assertInstructorLessonManage(userId, userRole, lessonId);
  const resourceId = await repo.createResource(lessonId, data);
  return { id: resourceId, lesson_id: Number(lessonId), ...data };
}

export async function updateResource(userId, userRole, resourceId, updates) {
  const success = await repo.updateResource(resourceId, updates);
  if (!success) {
    throw new ContentDeliveryServiceError('Resource not found or update failed', 404);
  }
  return { id: Number(resourceId), ...updates };
}

export async function deleteResource(userId, userRole, resourceId) {
  await repo.deleteResource(resourceId);
  return { deleted: true, resourceId: Number(resourceId) };
}

export async function listResources(userId, userRole, lessonId) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);
  return repo.listResourcesForLesson(lessonId);
}

export async function getSecureResourceDownload(userId, userRole, lessonId, resourceId) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);

  const resource = await repo.getResourceById(resourceId);
  if (!resource || resource.lesson_id !== Number(lessonId)) {
    throw new ContentDeliveryServiceError('Resource not found for this lesson', 404);
  }

  if (!resource.is_downloadable) {
    throw new ContentDeliveryServiceError('This resource is not permitted for download', 403);
  }

  if (resource.external_url) {
    return {
      type: 'redirect',
      url: resource.external_url,
    };
  }

  if (!resource.file_path) {
    throw new ContentDeliveryServiceError('No downloadable file attached to this resource', 404);
  }

  // Path Traversal Security Protection
  const rawPath = resource.file_path;
  if (rawPath.includes('..') || path.normalize(rawPath).includes('..')) {
    throw new ContentDeliveryServiceError('Invalid file path traversal detected', 400);
  }

  // Resolve upload path safely
  const baseUploadDir = path.resolve(process.cwd(), env.UPLOAD_DIR || 'uploads');
  const safeFilePath = path.resolve(baseUploadDir, rawPath.replace(/^[/\\]+/, ''));

  // Ensure resolved path starts with base directory
  if (!safeFilePath.startsWith(baseUploadDir)) {
    throw new ContentDeliveryServiceError('Security violation: Access outside uploads directory', 403);
  }

  return {
    type: 'file',
    filePath: safeFilePath,
    fileName: resource.file_name || path.basename(safeFilePath),
    mimeType: resource.mime_type || 'application/octet-stream',
  };
}

// ---------------------------------------------------------------------------
// 7. Student Playback Progress & Heartbeat (Anti-Cheat & Completion)
// ---------------------------------------------------------------------------

export async function saveVideoProgress(userId, userRole, lessonId, data, ipAddress = null) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);

  // Retrieve video metadata if available
  const metadata = await repo.getVideoMetadata(lessonId);
  const duration = metadata?.duration_seconds || lesson.duration_seconds || 0;

  // Retrieve current progress
  const prevProgress = await repo.getVideoProgress(userId, lessonId);

  // Anti-cheat verification
  let currentPos = Math.max(0, Number(data.current_position_seconds || 0));
  if (duration > 0 && currentPos > duration) {
    currentPos = duration;
  }

  const interval = Math.max(0, Number(data.interval_watched_seconds || 0));
  const prevWatched = prevProgress ? Number(prevProgress.watched_seconds || 0) : 0;
  const prevMaxPos = prevProgress ? Number(prevProgress.max_watched_position_seconds || 0) : 0;

  let newWatched = prevWatched + interval;
  if (duration > 0 && newWatched > duration) {
    newWatched = duration;
  }

  const newMaxPos = Math.max(prevMaxPos, currentPos);

  // Calculate percentage
  let watchPercentage = 0.0;
  if (duration > 0) {
    watchPercentage = Math.min(100.0, (newWatched / duration) * 100);
  } else if (currentPos > 0) {
    watchPercentage = 100.0;
  }

  // Threshold evaluation
  const threshold = metadata ? Number(metadata.completion_threshold_percentage || 80.0) : 80.0;
  const wasCompleted = prevProgress ? Boolean(prevProgress.is_completed) : false;
  const isCompleted = wasCompleted || watchPercentage >= threshold;
  const completedAt = isCompleted ? (prevProgress?.completed_at || new Date()) : null;

  const progressRecord = await repo.upsertVideoProgress(userId, lessonId, {
    last_position_seconds: currentPos,
    max_watched_position_seconds: newMaxPos,
    watched_seconds: newWatched,
    watch_percentage: Number(watchPercentage.toFixed(2)),
    is_completed: isCompleted,
    completed_at: completedAt,
  });

  // If newly completed, record activity and check course completion
  if (isCompleted && !wasCompleted) {
    await repo.recordLearningActivity({
      userId,
      action: 'video_lesson_completed',
      courseId: lesson.course_id,
      lessonId,
      courseName: lesson.course_name,
      lessonTitle: lesson.lesson_title,
      details: {
        watch_percentage: Number(watchPercentage.toFixed(2)),
        watched_seconds: newWatched,
      },
      ipAddress,
    });

    await repo.checkAndUpdateCourseCompletion(userId, lesson.course_id);
    await triggerAuthoritativeCourseCompletion({
      userId,
      courseId: lesson.course_id,
      ipAddress,
    });
  }

  return {
    lesson_id: Number(lessonId),
    last_position_seconds: currentPos,
    watched_seconds: newWatched,
    watch_percentage: Number(watchPercentage.toFixed(2)),
    is_completed: Boolean(isCompleted),
    completed_at: completedAt,
  };
}

export async function completeLesson(userId, userRole, lessonId, ipAddress = null) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);

  const duration = lesson.duration_seconds || 0;
  await repo.markLessonProgressCompleted(userId, lessonId, duration);

  await repo.recordLearningActivity({
    userId,
    action: 'lesson_completed',
    courseId: lesson.course_id,
    lessonId,
    courseName: lesson.course_name,
    lessonTitle: lesson.lesson_title,
    details: { manual_or_article: true },
    ipAddress,
  });

  const completionResult = await repo.checkAndUpdateCourseCompletion(userId, lesson.course_id);
  const syncResult = await triggerAuthoritativeCourseCompletion({
    userId,
    courseId: lesson.course_id,
    ipAddress,
  });

  return {
    lesson_id: Number(lessonId),
    completed: true,
    course_completion: syncResult
      ? { ...completionResult, is_completed: Boolean(syncResult.is_course_completed) }
      : completionResult,
  };
}

// ---------------------------------------------------------------------------
// 8. Curriculum Delivery & Lesson Details
// ---------------------------------------------------------------------------

export async function getStudentCourseCurriculum(userId, userRole, courseId) {
  await assertStudentCourseAccess(userId, userRole, courseId);
  return repo.getStudentCourseCurriculum(userId, courseId);
}

export async function getLessonDetails(userId, userRole, lessonId) {
  const lesson = await repo.getLessonWithCourseInfo(lessonId);
  if (!lesson) {
    throw new ContentDeliveryServiceError('Lesson not found', 404);
  }
  await assertStudentCourseAccess(userId, userRole, lesson.course_id, lesson);

  const isInstructor = ['admin', 'super_admin', 'instructor'].includes(userRole);
  const metadata = await repo.getVideoMetadata(lessonId);
  const contents = await repo.listLessonContents(lessonId, isInstructor);
  const resources = await repo.listResourcesForLesson(lessonId);
  const progress = await repo.getVideoProgress(userId, lessonId);

  return {
    lesson_id: Number(lessonId),
    course_id: Number(lesson.course_id),
    course_name: lesson.course_name,
    module_id: Number(lesson.module_id),
    module_title: lesson.module_title,
    title: lesson.lesson_title,
    description: lesson.lesson_description,
    lesson_type: lesson.lesson_type,
    duration_seconds: lesson.duration_seconds,
    is_preview: Boolean(lesson.is_preview),
    video_metadata: metadata,
    contents,
    resources,
    progress: progress
      ? {
          last_position_seconds: progress.last_position_seconds,
          watched_seconds: progress.watched_seconds,
          watch_percentage: Number(progress.watch_percentage),
          is_completed: Boolean(progress.is_completed),
          completed_at: progress.completed_at,
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// 9. Content & Video Analytics
// ---------------------------------------------------------------------------

export async function getCourseContentAnalytics(userId, userRole, courseId) {
  await assertInstructorCourseManage(userId, userRole, courseId);
  return repo.getCourseContentAnalytics(courseId);
}

export async function getLessonAnalytics(userId, userRole, lessonId) {
  await assertInstructorLessonManage(userId, userRole, lessonId);
  return repo.getLessonAnalytics(lessonId);
}
