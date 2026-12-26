import * as repo from './learning.repository.js';
import {
  syncCourseCompletionOnActivity,
  _isUsingCustomRepo as _isUsingCustomCertRepo,
} from '../certificates/certificate.service.js';

let activeRepo = repo;
let completionSyncHandler = null;

/**
 * Injects a custom/mock repository for testing.
 * @param {object|null} customRepo
 */
export function _setActiveRepo(customRepo) {
  activeRepo = customRepo || repo;
}

/**
 * Resets active repository to default.
 */
export function _resetRepo() {
  activeRepo = repo;
}

export function _setCompletionSyncHandler(handler) {
  completionSyncHandler = typeof handler === 'function' ? handler : null;
}

export function _resetCompletionSyncHandler() {
  completionSyncHandler = null;
}

async function triggerAuthoritativeCourseCompletion({ userId, courseId, ipAddress }) {
  const handler = completionSyncHandler || syncCourseCompletionOnActivity;
  const shouldRun = Boolean(completionSyncHandler) || activeRepo === repo || _isUsingCustomCertRepo();
  if (!shouldRun) {
    return null;
  }
  return handler({ userId, courseId, ipAddress });
}

export class LearningServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'LearningServiceError';
    this.statusCode = statusCode;
  }
}

/**
 * Helper to validate student course enrollment status.
 * @param {number} userId
 * @param {number} courseId
 * @returns {Promise<object>} enrollment record
 */
export async function assertEnrollmentAccess(userId, courseId) {
  const enrollment = await activeRepo.getStudentEnrollment(userId, courseId);
  if (!enrollment) {
    throw new LearningServiceError('You are not enrolled in this course', 403);
  }
  if (enrollment.enrollment_status === 'cancelled') {
    throw new LearningServiceError('Your enrollment in this course has been cancelled', 403);
  }
  if (
    enrollment.enrollment_status === 'expired' ||
    (enrollment.access_expires_at && new Date() > new Date(enrollment.access_expires_at))
  ) {
    throw new LearningServiceError('Your access to this course has expired', 403);
  }
  return enrollment;
}

/**
 * Helper to validate lesson and verify it belongs to the given course.
 * @param {number} lessonId
 * @param {number|null} expectedCourseId
 * @returns {Promise<object>}
 */
export async function assertLessonAccess(lessonId, expectedCourseId = null) {
  const lessonInfo = await activeRepo.getLessonWithCourseInfo(lessonId);
  if (!lessonInfo || !lessonInfo.lesson_is_published) {
    throw new LearningServiceError('Lesson not found or unavailable', 404);
  }
  if (!lessonInfo.module_is_published) {
    throw new LearningServiceError('Module containing this lesson is unavailable', 404);
  }
  if (expectedCourseId && Number(lessonInfo.course_id) !== Number(expectedCourseId)) {
    throw new LearningServiceError('Lesson does not belong to the specified course', 400);
  }
  return lessonInfo;
}

/**
 * Starts learning a lesson.
 * Records initial lesson start activity and initializes progress if not started.
 * @param {number} userId
 * @param {number|null} courseId
 * @param {number} lessonId
 * @param {object} options
 * @param {string|null} ipAddress
 * @returns {Promise<object>}
 */
export async function startLesson(userId, courseId, lessonId, options = {}, ipAddress = null) {
  const lessonInfo = await assertLessonAccess(lessonId, courseId);
  const resolvedCourseId = Number(courseId || lessonInfo.course_id);

  // Validate student enrollment
  await assertEnrollmentAccess(userId, resolvedCourseId);

  // Check existing progress
  const existingProgress = await activeRepo.getLessonProgress(userId, lessonId);
  const isFirstStart = !existingProgress;

  const initialPosition = options.initial_position_seconds || (existingProgress ? existingProgress.last_position_seconds : 0);

  // Upsert progress with position
  const progress = await activeRepo.upsertLessonProgress(userId, lessonId, {
    completed: existingProgress ? Boolean(existingProgress.completed) : false,
    last_position_seconds: initialPosition,
  });

  // Record activity
  if (isFirstStart) {
    await activeRepo.recordLearningActivity({
      userId,
      action: 'lesson_start',
      courseId: resolvedCourseId,
      lessonId,
      courseName: lessonInfo.course_name,
      lessonTitle: lessonInfo.lesson_title,
      details: { position_seconds: initialPosition },
      ipAddress,
    });
  }

  // Calculate current course progress
  const curr = await activeRepo.getCourseCurriculumWithProgress(userId, resolvedCourseId);
  const total = curr.total_lessons;
  const completed = curr.completed_lessons;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return {
    lesson_id: Number(lessonId),
    lesson_title: lessonInfo.lesson_title,
    course_id: resolvedCourseId,
    status: progress.completed ? 'completed' : 'in_progress',
    completed: Boolean(progress.completed),
    last_position_seconds: Number(progress.last_position_seconds || 0),
    progress_percentage: progressPct,
    started_at: progress.created_at,
    last_accessed_at: progress.updated_at,
  };
}

/**
 * Updates learning progress for a lesson.
 * @param {number} userId
 * @param {number|null} courseId
 * @param {number} lessonId
 * @param {object} body
 * @param {string|null} ipAddress
 * @returns {Promise<object>}
 */
export async function updateLessonProgress(userId, courseId, lessonId, body = {}, ipAddress = null) {
  const lessonInfo = await assertLessonAccess(lessonId, courseId);
  const resolvedCourseId = Number(courseId || lessonInfo.course_id);

  // Validate student enrollment
  await assertEnrollmentAccess(userId, resolvedCourseId);

  const rawPosition = Number(body.last_position_seconds !== undefined ? body.last_position_seconds : 0);
  if (isNaN(rawPosition) || rawPosition < 0) {
    throw new LearningServiceError('Position seconds cannot be negative', 400);
  }

  // If lesson duration is known and positive, cap position at duration
  let position = rawPosition;
  if (lessonInfo.duration_seconds && lessonInfo.duration_seconds > 0) {
    position = Math.min(position, lessonInfo.duration_seconds);
  }

  const completed = body.completed !== undefined ? Boolean(body.completed) : undefined;

  const progress = await activeRepo.upsertLessonProgress(userId, lessonId, {
    completed,
    last_position_seconds: position,
  });

  // Check course completion if completed flag was set
  let courseCompletion = { is_completed: false, total_lessons: 0, completed_lessons: 0 };
  if (completed) {
    courseCompletion = await activeRepo.checkAndUpdateCourseCompletion(userId, resolvedCourseId);
  } else {
    const curr = await activeRepo.getCourseCurriculumWithProgress(userId, resolvedCourseId);
    courseCompletion = {
      is_completed: curr.total_lessons > 0 && curr.completed_lessons >= curr.total_lessons,
      total_lessons: curr.total_lessons,
      completed_lessons: curr.completed_lessons,
    };
  }

  const progressPct =
    courseCompletion.total_lessons > 0
      ? Math.round((courseCompletion.completed_lessons / courseCompletion.total_lessons) * 100)
      : 0;

  // Record activity
  await activeRepo.recordLearningActivity({
    userId,
    action: completed ? 'lesson_complete' : 'lesson_progress',
    courseId: resolvedCourseId,
    lessonId,
    courseName: lessonInfo.course_name,
    lessonTitle: lessonInfo.lesson_title,
    details: {
      position_seconds: position,
      progress_percentage: progressPct,
      course_completed: courseCompletion.is_completed,
    },
    ipAddress,
  });

  if (completed && courseCompletion.is_completed) {
    await activeRepo.recordLearningActivity({
      userId,
      action: 'course_complete',
      courseId: resolvedCourseId,
      courseName: lessonInfo.course_name,
      details: { total_lessons: courseCompletion.total_lessons },
      ipAddress,
    });
  }

  let syncResult = null;
  if (completed) {
    syncResult = await triggerAuthoritativeCourseCompletion({
      userId,
      courseId: resolvedCourseId,
      ipAddress,
    });
  }

  const effectiveCompleted = syncResult ? Boolean(syncResult.is_course_completed) : courseCompletion.is_completed;

  return {
    lesson_id: Number(lessonId),
    completed: Boolean(progress.completed),
    last_position_seconds: Number(progress.last_position_seconds || 0),
    course_id: resolvedCourseId,
    course_completed: effectiveCompleted,
    progress_percentage: progressPct,
    completed_lessons: courseCompletion.completed_lessons,
    total_lessons: courseCompletion.total_lessons,
  };
}

/**
 * Explicitly marks a lesson as completed.
 * @param {number} userId
 * @param {number|null} courseId
 * @param {number} lessonId
 * @param {object} options
 * @param {string|null} ipAddress
 * @returns {Promise<object>}
 */
export async function completeLesson(userId, courseId, lessonId, options = {}, ipAddress = null) {
  const lessonInfo = await assertLessonAccess(lessonId, courseId);
  const resolvedCourseId = Number(courseId || lessonInfo.course_id);

  // Validate student enrollment
  await assertEnrollmentAccess(userId, resolvedCourseId);

  const existing = await activeRepo.getLessonProgress(userId, lessonId);
  const wasAlreadyCompleted = existing && Boolean(existing.completed);

  // Mark completed
  const progress = await activeRepo.upsertLessonProgress(userId, lessonId, {
    completed: true,
    last_position_seconds: existing ? existing.last_position_seconds : 0,
  });

  // Check and update course completion status
  const courseCompletion = await activeRepo.checkAndUpdateCourseCompletion(userId, resolvedCourseId);
  const progressPct =
    courseCompletion.total_lessons > 0
      ? Math.round((courseCompletion.completed_lessons / courseCompletion.total_lessons) * 100)
      : 0;

  // Record activity (only once per completion)
  if (!wasAlreadyCompleted) {
    await activeRepo.recordLearningActivity({
      userId,
      action: 'lesson_complete',
      courseId: resolvedCourseId,
      lessonId,
      courseName: lessonInfo.course_name,
      lessonTitle: lessonInfo.lesson_title,
      details: {
        progress_percentage: progressPct,
        course_completed: courseCompletion.is_completed,
      },
      ipAddress,
    });

    if (courseCompletion.is_completed) {
      await activeRepo.recordLearningActivity({
        userId,
        action: 'course_complete',
        courseId: resolvedCourseId,
        courseName: lessonInfo.course_name,
        details: { total_lessons: courseCompletion.total_lessons },
        ipAddress,
      });
    }
  }

  const syncResult = await triggerAuthoritativeCourseCompletion({
    userId,
    courseId: resolvedCourseId,
    ipAddress,
  });

  const effectiveCompleted = syncResult ? Boolean(syncResult.is_course_completed) : courseCompletion.is_completed;

  return {
    lesson_id: Number(lessonId),
    lesson_title: lessonInfo.lesson_title,
    course_id: resolvedCourseId,
    completed: true,
    course_completed: effectiveCompleted,
    progress_percentage: progressPct,
    completed_lessons: courseCompletion.completed_lessons,
    total_lessons: courseCompletion.total_lessons,
    completed_at: progress.updated_at,
  };
}

/**
 * Starts learning a course for the first time.
 * Initializes curriculum progress and identifies the first lesson.
 * @param {number} userId
 * @param {number} courseId
 * @param {string|null} ipAddress
 * @returns {Promise<object>}
 */
export async function startCourse(userId, courseId, ipAddress = null) {
  const enrollment = await assertEnrollmentAccess(userId, courseId);
  const curr = await activeRepo.getCourseCurriculumWithProgress(userId, courseId);

  if (curr.total_lessons === 0) {
    throw new LearningServiceError('This course does not have any available lessons yet', 400);
  }

  // Find first lesson in curriculum
  let firstLesson = null;
  for (const mod of curr.modules) {
    if (mod.lessons && mod.lessons.length > 0) {
      firstLesson = mod.lessons[0];
      break;
    }
  }

  if (!firstLesson) {
    throw new LearningServiceError('No lessons found in this course', 400);
  }

  // Initialize progress on first lesson if not already started
  if (!firstLesson.started_at) {
    await activeRepo.upsertLessonProgress(userId, firstLesson.id, {
      completed: false,
      last_position_seconds: 0,
    });
  }

  await activeRepo.recordLearningActivity({
    userId,
    action: 'course_start',
    courseId,
    lessonId: firstLesson.id,
    courseName: enrollment.course_name,
    lessonTitle: firstLesson.title,
    details: { total_lessons: curr.total_lessons },
    ipAddress,
  });

  return {
    course_id: Number(courseId),
    course_name: enrollment.course_name,
    status: 'in_progress',
    first_lesson: {
      id: firstLesson.id,
      title: firstLesson.title,
      lesson_type: firstLesson.lesson_type,
      duration_seconds: firstLesson.duration_seconds,
    },
    total_lessons: curr.total_lessons,
    completed_lessons: curr.completed_lessons,
    progress_percentage: curr.total_lessons > 0 ? Math.round((curr.completed_lessons / curr.total_lessons) * 100) : 0,
  };
}

/**
 * Retrieves comprehensive course progress breakdown including module and lesson statuses.
 * @param {number} userId
 * @param {number} courseId
 * @returns {Promise<object>}
 */
export async function getCourseProgress(userId, courseId) {
  const enrollment = await assertEnrollmentAccess(userId, courseId);
  const curr = await activeRepo.getCourseCurriculumWithProgress(userId, courseId);

  const totalLessons = curr.total_lessons;
  const completedLessons = curr.completed_lessons;

  let inProgressLessons = 0;
  let notStartedLessons = 0;
  let lastAccessedLesson = null;
  let latestAccessedTimestamp = null;

  for (const mod of curr.modules) {
    for (const l of mod.lessons) {
      if (l.status === 'in_progress') inProgressLessons += 1;
      if (l.status === 'not_started') notStartedLessons += 1;

      if (l.last_accessed_at) {
        const time = new Date(l.last_accessed_at).getTime();
        if (!latestAccessedTimestamp || time > latestAccessedTimestamp) {
          latestAccessedTimestamp = time;
          lastAccessedLesson = {
            id: l.id,
            title: l.title,
            module_id: mod.id,
            module_title: mod.title,
            last_position_seconds: l.last_position_seconds,
            last_accessed_at: l.last_accessed_at,
          };
        }
      }
    }
  }

  const progressPercentage = totalLessons > 0 ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0;
  const isCompleted = enrollment.enrollment_status === 'completed' || (totalLessons > 0 && completedLessons >= totalLessons);

  let courseStatus = 'not_started';
  if (isCompleted) {
    courseStatus = 'completed';
  } else if (completedLessons > 0 || inProgressLessons > 0) {
    courseStatus = 'in_progress';
  }

  return {
    course_id: Number(courseId),
    course_name: enrollment.course_name,
    slug: enrollment.course_slug,
    enrollment_status: enrollment.enrollment_status,
    course_status: courseStatus,
    is_completed: isCompleted,
    enrolled_at: enrollment.enrolled_at,
    completed_at: enrollment.completed_at,
    access_expires_at: enrollment.access_expires_at,
    total_lessons: totalLessons,
    completed_lessons: completedLessons,
    in_progress_lessons: inProgressLessons,
    not_started_lessons: notStartedLessons,
    progress_percentage: progressPercentage,
    last_accessed_at: latestAccessedTimestamp ? new Date(latestAccessedTimestamp).toISOString() : null,
    last_accessed_lesson: lastAccessedLesson,
    modules: curr.modules,
  };
}

/**
 * Resumes learning for a course.
 * Deterministically identifies the exact lesson the student should resume.
 * @param {number} userId
 * @param {number} courseId
 * @param {string|null} ipAddress
 * @returns {Promise<object>}
 */
export async function resumeCourseLearning(userId, courseId, ipAddress = null) {
  const enrollment = await assertEnrollmentAccess(userId, courseId);
  const curr = await activeRepo.getCourseCurriculumWithProgress(userId, courseId);

  if (curr.total_lessons === 0) {
    return {
      can_resume: false,
      message: 'No lessons available for this course',
      course_id: Number(courseId),
      course_name: enrollment.course_name,
    };
  }

  // Flatten lessons in sequential curriculum order
  const allLessons = [];
  for (const mod of curr.modules) {
    for (const l of mod.lessons) {
      allLessons.push({
        ...l,
        module_id: mod.id,
        module_title: mod.title,
      });
    }
  }

  // 1. Check if there's an in-progress lesson (touched recently but incomplete)
  let resumeLesson = null;
  let resumeIndex = -1;

  // Most recently accessed incomplete lesson
  let latestIncompleteTime = null;
  for (let i = 0; i < allLessons.length; i++) {
    const l = allLessons[i];
    if (!l.completed && l.last_accessed_at) {
      const time = new Date(l.last_accessed_at).getTime();
      if (!latestIncompleteTime || time > latestIncompleteTime) {
        latestIncompleteTime = time;
        resumeLesson = l;
        resumeIndex = i;
      }
    }
  }

  // 2. If no recently touched incomplete lesson, pick the first incomplete lesson in sequential order
  if (!resumeLesson) {
    for (let i = 0; i < allLessons.length; i++) {
      if (!allLessons[i].completed) {
        resumeLesson = allLessons[i];
        resumeIndex = i;
        break;
      }
    }
  }

  const isCompleted = curr.completed_lessons >= curr.total_lessons;

  // 3. If all lessons are completed, pick the first lesson for review
  if (!resumeLesson) {
    resumeLesson = allLessons[0];
    resumeIndex = 0;
  }

  const previousLesson = resumeIndex > 0 ? {
    id: allLessons[resumeIndex - 1].id,
    title: allLessons[resumeIndex - 1].title,
  } : null;

  const nextLesson = resumeIndex < allLessons.length - 1 ? {
    id: allLessons[resumeIndex + 1].id,
    title: allLessons[resumeIndex + 1].title,
  } : null;

  const progressPercentage = Math.round((curr.completed_lessons / curr.total_lessons) * 100);

  // Record activity
  await activeRepo.recordLearningActivity({
    userId,
    action: 'course_resume',
    courseId,
    lessonId: resumeLesson.id,
    courseName: enrollment.course_name,
    lessonTitle: resumeLesson.title,
    details: {
      position_seconds: resumeLesson.last_position_seconds,
      progress_percentage: progressPercentage,
    },
    ipAddress,
  });

  return {
    can_resume: true,
    course_id: Number(courseId),
    course_name: enrollment.course_name,
    slug: enrollment.course_slug,
    is_completed: isCompleted,
    progress_percentage: progressPercentage,
    completed_lessons: curr.completed_lessons,
    total_lessons: curr.total_lessons,
    resume_lesson: {
      id: resumeLesson.id,
      title: resumeLesson.title,
      description: resumeLesson.description,
      lesson_type: resumeLesson.lesson_type,
      content_url: resumeLesson.content_url,
      duration_seconds: resumeLesson.duration_seconds,
      module_id: resumeLesson.module_id,
      module_title: resumeLesson.module_title,
      last_position_seconds: resumeLesson.last_position_seconds,
      completed: resumeLesson.completed,
      status: resumeLesson.status,
    },
    previous_lesson: previousLesson,
    next_lesson: nextLesson,
  };
}

/**
 * Retrieves student learning dashboard overview.
 * @param {number} userId
 * @param {object} options
 * @returns {Promise<object>}
 */
export async function getStudentLearningDashboard(userId, options = {}) {
  return activeRepo.getStudentDashboardData(userId, options);
}

/**
 * Retrieves paginated learning activity history.
 * @param {number} userId
 * @param {object} query
 * @returns {Promise<object>}
 */
export async function getStudentLearningHistory(userId, query = {}) {
  const result = await activeRepo.getStudentLearningHistory(userId, query);
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 10, 1), 50);
  const total = Number(result.total || 0);

  return {
    items: result.items,
    total,
    page,
    limit,
    total_pages: Math.ceil(total / limit) || 1,
  };
}

export default {
  _setActiveRepo,
  _resetRepo,
  assertEnrollmentAccess,
  assertLessonAccess,
  startLesson,
  updateLessonProgress,
  completeLesson,
  startCourse,
  getCourseProgress,
  resumeCourseLearning,
  getStudentLearningDashboard,
  getStudentLearningHistory,
};
