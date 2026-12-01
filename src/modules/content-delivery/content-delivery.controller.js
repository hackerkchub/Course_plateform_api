import * as service from './content-delivery.service.js';
import { sendSuccess } from '../../utils/response.js';

// ---------------------------------------------------------------------------
// 1. Module Management Handlers
// ---------------------------------------------------------------------------

export async function createModule(req, res, next) {
  try {
    const moduleData = await service.createModule(
      req.user.id,
      req.user.role,
      req.params.courseId,
      req.body
    );
    return sendSuccess(res, 'Module created successfully', moduleData, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateModule(req, res, next) {
  try {
    const updated = await service.updateModule(
      req.user.id,
      req.user.role,
      req.params.moduleId,
      req.body
    );
    return sendSuccess(res, 'Module updated successfully', updated, 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteModule(req, res, next) {
  try {
    const result = await service.deleteModule(
      req.user.id,
      req.user.role,
      req.params.moduleId
    );
    return sendSuccess(res, 'Module deleted successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

export async function reorderModules(req, res, next) {
  try {
    const result = await service.reorderModules(
      req.user.id,
      req.user.role,
      req.params.courseId,
      req.body.module_ids
    );
    return sendSuccess(res, 'Modules reordered successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

export async function listModules(req, res, next) {
  try {
    const modules = await service.listModulesForCourse(
      req.user.id,
      req.user.role,
      req.params.courseId,
      true
    );
    return sendSuccess(res, 'Modules retrieved successfully', modules, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 2. Lesson Management Handlers
// ---------------------------------------------------------------------------

export async function createLesson(req, res, next) {
  try {
    const lesson = await service.createLesson(req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Lesson created successfully', lesson, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateLesson(req, res, next) {
  try {
    const updated = await service.updateLesson(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.body
    );
    return sendSuccess(res, 'Lesson updated successfully', updated, 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteLesson(req, res, next) {
  try {
    const result = await service.deleteLesson(
      req.user.id,
      req.user.role,
      req.params.lessonId
    );
    return sendSuccess(res, 'Lesson deleted successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

export async function reorderLessons(req, res, next) {
  try {
    const result = await service.reorderLessons(
      req.user.id,
      req.user.role,
      req.params.moduleId,
      req.body.lesson_ids
    );
    return sendSuccess(res, 'Lessons reordered successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

export async function listLessons(req, res, next) {
  try {
    const lessons = await service.listLessonsForModule(
      req.user.id,
      req.user.role,
      req.params.moduleId,
      true
    );
    return sendSuccess(res, 'Lessons retrieved successfully', lessons, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 3. Video Metadata Handlers
// ---------------------------------------------------------------------------

export async function upsertVideoMetadata(req, res, next) {
  try {
    const metadata = await service.upsertVideoMetadata(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.body
    );
    return sendSuccess(res, 'Video metadata saved successfully', metadata, 200);
  } catch (err) {
    next(err);
  }
}

export async function getVideoMetadata(req, res, next) {
  try {
    const metadata = await service.getVideoMetadata(
      req.user.id,
      req.user.role,
      req.params.lessonId
    );
    return sendSuccess(res, 'Video metadata retrieved successfully', metadata, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 4. Content Blocks Handlers
// ---------------------------------------------------------------------------

export async function createLessonContent(req, res, next) {
  try {
    const content = await service.createLessonContent(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.body
    );
    return sendSuccess(res, 'Content block added successfully', content, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateLessonContent(req, res, next) {
  try {
    const updated = await service.updateLessonContent(
      req.user.id,
      req.user.role,
      req.params.contentId,
      req.body
    );
    return sendSuccess(res, 'Content block updated successfully', updated, 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteLessonContent(req, res, next) {
  try {
    const result = await service.deleteLessonContent(
      req.user.id,
      req.user.role,
      req.params.contentId
    );
    return sendSuccess(res, 'Content block deleted successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 5. Downloadable Resources Handlers
// ---------------------------------------------------------------------------

export async function createResource(req, res, next) {
  try {
    const resource = await service.createResource(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.body
    );
    return sendSuccess(res, 'Resource created successfully', resource, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateResource(req, res, next) {
  try {
    const updated = await service.updateResource(
      req.user.id,
      req.user.role,
      req.params.resourceId,
      req.body
    );
    return sendSuccess(res, 'Resource updated successfully', updated, 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteResource(req, res, next) {
  try {
    const result = await service.deleteResource(
      req.user.id,
      req.user.role,
      req.params.resourceId
    );
    return sendSuccess(res, 'Resource deleted successfully', result, 200);
  } catch (err) {
    next(err);
  }
}

export async function downloadResource(req, res, next) {
  try {
    const download = await service.getSecureResourceDownload(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.params.resourceId
    );
    if (download.type === 'redirect') {
      return res.redirect(download.url);
    }
    return res.download(download.filePath, download.fileName);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 6. Student Curriculum & Lesson Playback Handlers
// ---------------------------------------------------------------------------

export async function getStudentCourseCurriculum(req, res, next) {
  try {
    const curriculum = await service.getStudentCourseCurriculum(
      req.user.id,
      req.user.role,
      req.params.courseId
    );
    return sendSuccess(res, 'Curriculum retrieved successfully', curriculum, 200);
  } catch (err) {
    next(err);
  }
}

export async function getLessonDetails(req, res, next) {
  try {
    const details = await service.getLessonDetails(
      req.user.id,
      req.user.role,
      req.params.lessonId
    );
    return sendSuccess(res, 'Lesson details retrieved successfully', details, 200);
  } catch (err) {
    next(err);
  }
}

export async function saveVideoProgress(req, res, next) {
  try {
    const progress = await service.saveVideoProgress(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.body,
      req.ip
    );
    return sendSuccess(res, 'Video progress saved successfully', progress, 200);
  } catch (err) {
    next(err);
  }
}

export async function completeLesson(req, res, next) {
  try {
    const result = await service.completeLesson(
      req.user.id,
      req.user.role,
      req.params.lessonId,
      req.ip
    );
    return sendSuccess(res, 'Lesson marked as completed', result, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 7. Analytics Handlers
// ---------------------------------------------------------------------------

export async function getCourseContentAnalytics(req, res, next) {
  try {
    const analytics = await service.getCourseContentAnalytics(
      req.user.id,
      req.user.role,
      req.params.courseId
    );
    return sendSuccess(res, 'Course content analytics retrieved', analytics, 200);
  } catch (err) {
    next(err);
  }
}

export async function getLessonAnalytics(req, res, next) {
  try {
    const analytics = await service.getLessonAnalytics(
      req.user.id,
      req.user.role,
      req.params.lessonId
    );
    return sendSuccess(res, 'Lesson analytics retrieved', analytics, 200);
  } catch (err) {
    next(err);
  }
}
