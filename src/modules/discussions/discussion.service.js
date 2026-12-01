import * as defaultRepo from './discussion.repository.js';
import * as notificationRepo from '../notifications/notification.repository.js';

let repo = defaultRepo;

export function _setActiveRepo(customRepo) {
  repo = customRepo || defaultRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

export class DiscussionServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'DiscussionServiceError';
    this.statusCode = statusCode;
  }
}

// ---------------------------------------------------------------------------
// 1. Authorization & Relationship Guards
// ---------------------------------------------------------------------------

export async function assertCoursePublishedOrEnrolled(userId, userRole, courseId) {
  const courseCheck = await repo.isCoursePublished(courseId);
  if (!courseCheck || !courseCheck.exists) {
    throw new DiscussionServiceError('Course not found', 404);
  }

  // Admins have universal access
  if (['admin', 'super_admin'].includes(userRole)) {
    return true;
  }

  // Instructors must be authorized for this course
  if (userRole === 'instructor') {
    const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, courseId);
    if (!isAuthorized) {
      throw new DiscussionServiceError('Forbidden: You are not an instructor for this course', 403);
    }
    return true;
  }

  // Students must be enrolled in the course
  if (!courseCheck.published) {
    throw new DiscussionServiceError('Forbidden: This course is not published', 403);
  }

  const enrollment = await repo.isStudentEnrolledInCourse(userId, courseId);
  if (!enrollment.enrolled) {
    throw new DiscussionServiceError(
      `Forbidden: You must be actively enrolled in this course to access discussions (${enrollment.reason})`,
      403
    );
  }

  return true;
}

export async function assertInstructorCourseManage(userId, userRole, courseId) {
  if (['admin', 'super_admin'].includes(userRole)) return true;
  const isAuthorized = await repo.isInstructorAuthorizedForCourse(userId, userRole, courseId);
  if (!isAuthorized) {
    throw new DiscussionServiceError('Forbidden: You are not authorized to manage discussions for this course', 403);
  }
  return true;
}

// ---------------------------------------------------------------------------
// 2. Notification Dispatch Helpers (Resilient)
// ---------------------------------------------------------------------------

async function safeQueueNotification(data) {
  try {
    if (typeof notificationRepo.queueNotification === 'function') {
      await notificationRepo.queueNotification(data);
    }
  } catch (err) {
    // Non-blocking: log and continue
    // Primary discussion operations must never fail due to notification dispatch
  }
}

// ---------------------------------------------------------------------------
// 3. Discussion Thread Services
// ---------------------------------------------------------------------------

export async function createThread(userId, userRole, data) {
  await assertCoursePublishedOrEnrolled(userId, userRole, data.course_id);

  if (data.lesson_id) {
    const lessonValid = await repo.isLessonInCourse(data.lesson_id, data.course_id);
    if (!lessonValid) {
      throw new DiscussionServiceError('Invalid lesson_id: Lesson does not belong to this course', 400);
    }
  }

  if (data.assignment_id) {
    const assignmentValid = await repo.isAssignmentInCourse(data.assignment_id, data.course_id);
    if (!assignmentValid) {
      throw new DiscussionServiceError('Invalid assignment_id: Assignment does not belong to this course', 400);
    }
  }

  const threadId = await repo.createThread({
    course_id: data.course_id,
    module_id: data.module_id || null,
    lesson_id: data.lesson_id || null,
    assignment_id: data.assignment_id || null,
    user_id: userId,
    thread_type: data.thread_type || 'doubt',
    title: data.title,
    body: data.body,
    tags: data.tags || [],
    status: 'open',
    is_pinned: false,
    is_locked: false,
  });

  const createdThread = await repo.getThreadById(threadId);

  // Notify course instructors about new doubt asynchronously
  safeQueueNotification({
    type: 'in_app',
    event_type: 'discussion.doubt_created',
    event_id: String(threadId),
    payload: {
      thread_id: threadId,
      course_id: data.course_id,
      title: data.title,
      creator_id: userId,
    },
  });

  return createdThread;
}

export async function getThreadDetails(threadId, userId, userRole) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  // Hidden content protection
  if (thread.moderation_status === 'hidden') {
    const isOwner = Number(thread.user_id) === Number(userId);
    const isStaff = ['admin', 'super_admin'].includes(userRole);
    const isCourseInst =
      userRole === 'instructor' &&
      (await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id));

    if (!isOwner && !isStaff && !isCourseInst) {
      throw new DiscussionServiceError('This discussion thread has been hidden by moderators', 404);
    }
  }

  await assertCoursePublishedOrEnrolled(userId, userRole, thread.course_id);

  // Increment view count
  await repo.incrementViewCount(threadId);

  // List replies
  const isStaffOrInstructor =
    ['admin', 'super_admin'].includes(userRole) || userRole === 'instructor';
  const replies = await repo.listRepliesForThread(threadId, {
    exclude_hidden: !isStaffOrInstructor,
  });

  return {
    thread: {
      ...thread,
      view_count: Number(thread.view_count) + 1,
    },
    replies,
  };
}

export async function listThreads(userId, userRole, query = {}) {
  const filters = {
    course_id: query.courseId,
    lesson_id: query.lessonId,
    assignment_id: query.assignmentId,
    thread_type: query.threadType,
    status: query.status,
    unanswered_only: query.unansweredOnly,
    search: query.search,
    tag: query.tag,
    user_id: query.userId,
    sort: query.sort || 'recent',
    page: query.page || 1,
    limit: query.limit || 20,
    exclude_hidden: !['admin', 'super_admin'].includes(userRole) && userRole !== 'instructor',
  };

  // Scope verification based on role
  if (query.courseId) {
    await assertCoursePublishedOrEnrolled(userId, userRole, query.courseId);
  } else if (userRole === 'student') {
    const enrolledIds = await repo.getStudentEnrolledCourseIds(userId);
    if (!enrolledIds || enrolledIds.length === 0) {
      return { threads: [], total: 0, page: filters.page, limit: filters.limit };
    }
    filters.course_ids = enrolledIds;
  } else if (userRole === 'instructor') {
    const assignedIds = await repo.getInstructorAssignedCourseIds(userId);
    if (!assignedIds || assignedIds.length === 0) {
      return { threads: [], total: 0, page: filters.page, limit: filters.limit };
    }
    filters.course_ids = assignedIds;
  }
  // Admins with no courseId query see global threads across all courses

  const [threads, total] = await Promise.all([
    repo.listThreads(filters),
    repo.countThreads(filters),
  ]);

  return {
    threads,
    total,
    page: filters.page,
    limit: filters.limit,
  };
}

export async function updateThread(threadId, userId, userRole, updates) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  const isOwner = Number(thread.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);

  if (!isOwner && !isAdmin) {
    throw new DiscussionServiceError('Forbidden: You can only edit your own discussion threads', 403);
  }

  if (thread.is_locked) {
    throw new DiscussionServiceError('Cannot edit a locked discussion thread', 400);
  }

  await repo.updateThread(threadId, updates);
  return repo.getThreadById(threadId);
}

export async function deleteThread(threadId, userId, userRole) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  const isOwner = Number(thread.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);
  const isCourseInst =
    userRole === 'instructor' &&
    (await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id));

  if (!isOwner && !isAdmin && !isCourseInst) {
    throw new DiscussionServiceError('Forbidden: You are not authorized to delete this discussion thread', 403);
  }

  await repo.softDeleteThread(threadId);
  return { success: true, message: 'Discussion thread deleted successfully' };
}

export async function pinThread(threadId, userId, userRole, isPinned) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  await assertInstructorCourseManage(userId, userRole, thread.course_id);
  await repo.updateThread(threadId, { is_pinned: isPinned ? 1 : 0 });

  return { success: true, message: `Thread ${isPinned ? 'pinned' : 'unpinned'} successfully` };
}

export async function updateThreadStatus(threadId, userId, userRole, status) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  const isOwner = Number(thread.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);
  const isCourseInst =
    userRole === 'instructor' &&
    (await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id));

  if (!isOwner && !isAdmin && !isCourseInst) {
    throw new DiscussionServiceError('Forbidden: You are not authorized to update this thread status', 403);
  }

  // If status is changed away from resolved, clear accepted reply
  if (status !== 'resolved' && thread.accepted_reply_id) {
    await repo.clearAcceptedAnswer(threadId, status);
  } else {
    await repo.updateThread(threadId, { status });
  }

  return repo.getThreadById(threadId);
}

// ---------------------------------------------------------------------------
// 4. Discussion Reply Services
// ---------------------------------------------------------------------------

export async function createReply(threadId, userId, userRole, data) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  if (thread.is_locked || thread.status === 'closed') {
    throw new DiscussionServiceError('Cannot reply to a closed or locked discussion thread', 400);
  }

  await assertCoursePublishedOrEnrolled(userId, userRole, thread.course_id);

  // Check if replier is instructor or admin for this course
  const isInstructor = await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id);

  const replyId = await repo.createReply({
    thread_id: threadId,
    user_id: userId,
    body: data.body,
    is_instructor_reply: isInstructor,
  });

  // Auto-transition thread status: If thread was open and instructor replied -> answered
  if (isInstructor && thread.status === 'open') {
    await repo.updateThread(threadId, { status: 'answered' });
  }

  // Queue notification for thread creator asynchronously
  if (Number(thread.user_id) !== Number(userId)) {
    safeQueueNotification({
      type: 'in_app',
      event_type: 'discussion.reply_posted',
      event_id: String(replyId),
      payload: {
        thread_id: threadId,
        reply_id: replyId,
        thread_title: thread.title,
        recipient_id: thread.user_id,
        is_instructor: isInstructor,
      },
    });
  }

  return repo.getReplyById(replyId);
}

export async function updateReply(replyId, userId, userRole, updates) {
  const reply = await repo.getReplyById(replyId);
  if (!reply) {
    throw new DiscussionServiceError('Reply not found', 404);
  }

  const isOwner = Number(reply.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);

  if (!isOwner && !isAdmin) {
    throw new DiscussionServiceError('Forbidden: You can only edit your own replies', 403);
  }

  await repo.updateReply(replyId, updates);
  return repo.getReplyById(replyId);
}

export async function deleteReply(replyId, userId, userRole) {
  const reply = await repo.getReplyById(replyId);
  if (!reply) {
    throw new DiscussionServiceError('Reply not found', 404);
  }

  const thread = await repo.getThreadById(reply.thread_id);
  const isOwner = Number(reply.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);
  const isCourseInst =
    thread &&
    userRole === 'instructor' &&
    (await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id));

  if (!isOwner && !isAdmin && !isCourseInst) {
    throw new DiscussionServiceError('Forbidden: You are not authorized to delete this reply', 403);
  }

  await repo.softDeleteReply(replyId, reply.thread_id);
  return { success: true, message: 'Reply deleted successfully' };
}

// ---------------------------------------------------------------------------
// 5. Accepted Answer Services
// ---------------------------------------------------------------------------

export async function acceptAnswer(threadId, replyId, userId, userRole) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  const reply = await repo.getReplyById(replyId);
  if (!reply) {
    throw new DiscussionServiceError('Reply not found', 404);
  }

  if (Number(reply.thread_id) !== Number(threadId)) {
    throw new DiscussionServiceError('This reply does not belong to the specified thread', 400);
  }

  if (reply.moderation_status === 'hidden') {
    throw new DiscussionServiceError('Cannot accept a hidden reply as answer', 400);
  }

  // Permission: Thread creator, course instructor, or admin
  const isOwner = Number(thread.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);
  const isCourseInst =
    userRole === 'instructor' &&
    (await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id));

  if (!isOwner && !isAdmin && !isCourseInst) {
    throw new DiscussionServiceError('Forbidden: Only the thread creator or course instructor can accept an answer', 403);
  }

  await repo.setAcceptedAnswer(threadId, replyId);

  // Notify reply author asynchronously
  if (Number(reply.user_id) !== Number(userId)) {
    safeQueueNotification({
      type: 'in_app',
      event_type: 'discussion.answer_accepted',
      event_id: String(replyId),
      payload: {
        thread_id: threadId,
        reply_id: replyId,
        recipient_id: reply.user_id,
      },
    });
  }

  return {
    success: true,
    message: 'Reply marked as accepted answer and thread marked as resolved',
    accepted_reply_id: Number(replyId),
  };
}

export async function reopenThread(threadId, userId, userRole, reason = null) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  const isOwner = Number(thread.user_id) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);
  const isCourseInst =
    userRole === 'instructor' &&
    (await repo.isInstructorAuthorizedForCourse(userId, userRole, thread.course_id));

  if (!isOwner && !isAdmin && !isCourseInst) {
    throw new DiscussionServiceError('Forbidden: You are not authorized to reopen this discussion thread', 403);
  }

  await repo.clearAcceptedAnswer(threadId, 'reopened');
  return { success: true, message: 'Discussion thread reopened successfully', status: 'reopened' };
}

// ---------------------------------------------------------------------------
// 6. Upvote / Helpful Services
// ---------------------------------------------------------------------------

export async function toggleThreadUpvote(threadId, userId, userRole) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  await assertCoursePublishedOrEnrolled(userId, userRole, thread.course_id);
  const result = await repo.toggleThreadUpvote(userId, threadId);
  return {
    success: true,
    upvoted: result.upvoted,
    message: result.upvoted ? 'Upvote added' : 'Upvote removed',
  };
}

export async function toggleReplyUpvote(replyId, userId, userRole) {
  const reply = await repo.getReplyById(replyId);
  if (!reply) {
    throw new DiscussionServiceError('Reply not found', 404);
  }

  const thread = await repo.getThreadById(reply.thread_id);
  if (!thread) {
    throw new DiscussionServiceError('Parent thread not found', 404);
  }

  await assertCoursePublishedOrEnrolled(userId, userRole, thread.course_id);
  const result = await repo.toggleReplyUpvote(userId, replyId);
  return {
    success: true,
    upvoted: result.upvoted,
    message: result.upvoted ? 'Upvote added' : 'Upvote removed',
  };
}

// ---------------------------------------------------------------------------
// 7. Moderation & Reporting Services
// ---------------------------------------------------------------------------

export async function reportContent(reporterId, data) {
  const { thread_id, reply_id, reason, details } = data;

  if (!thread_id && !reply_id) {
    throw new DiscussionServiceError('Must report either a thread or a reply', 400);
  }

  if (thread_id) {
    const thread = await repo.getThreadById(thread_id);
    if (!thread) throw new DiscussionServiceError('Thread not found', 404);
  }

  if (reply_id) {
    const reply = await repo.getReplyById(reply_id);
    if (!reply) throw new DiscussionServiceError('Reply not found', 404);
  }

  const existing = await repo.getExistingReport(reporterId, thread_id, reply_id);
  if (existing) {
    throw new DiscussionServiceError('You have already submitted a report for this content', 409);
  }

  const reportId = await repo.createReport({
    reporter_id: reporterId,
    thread_id,
    reply_id,
    reason,
    details,
  });

  return { success: true, message: 'Report submitted successfully for moderation review', report_id: reportId };
}

export async function moderateThread(threadId, moderatorId, moderatorRole, moderationStatus, reason = null) {
  const thread = await repo.getThreadById(threadId);
  if (!thread) {
    throw new DiscussionServiceError('Discussion thread not found', 404);
  }

  await assertInstructorCourseManage(moderatorId, moderatorRole, thread.course_id);
  await repo.moderateThread(threadId, moderationStatus, moderatorId, reason);

  return { success: true, message: `Thread moderation updated to ${moderationStatus}` };
}

export async function moderateReply(replyId, moderatorId, moderatorRole, moderationStatus, reason = null) {
  const reply = await repo.getReplyById(replyId);
  if (!reply) {
    throw new DiscussionServiceError('Reply not found', 404);
  }

  const thread = await repo.getThreadById(reply.thread_id);
  if (!thread) {
    throw new DiscussionServiceError('Parent thread not found', 404);
  }

  await assertInstructorCourseManage(moderatorId, moderatorRole, thread.course_id);
  await repo.moderateReply(replyId, moderationStatus, moderatorId, reason);

  return { success: true, message: `Reply moderation updated to ${moderationStatus}` };
}

export async function listReports(userRole, query = {}) {
  if (!['admin', 'super_admin'].includes(userRole)) {
    throw new DiscussionServiceError('Forbidden: Only admins can access the moderation reports queue', 403);
  }

  const filters = {
    status: query.status,
    reason: query.reason,
    page: query.page || 1,
    limit: query.limit || 20,
  };

  const [reports, total] = await Promise.all([
    repo.listReports(filters),
    repo.countReports(filters),
  ]);

  return { reports, total, page: filters.page, limit: filters.limit };
}

export async function reviewReport(reportId, reviewerId, userRole, status, notes = null) {
  if (!['admin', 'super_admin'].includes(userRole)) {
    throw new DiscussionServiceError('Forbidden: Only admins can review reports', 403);
  }

  const report = await repo.getReportById(reportId);
  if (!report) {
    throw new DiscussionServiceError('Report not found', 404);
  }

  await repo.updateReportStatus(reportId, status, reviewerId, notes);
  return { success: true, message: `Report status updated to ${status}` };
}

// ---------------------------------------------------------------------------
// 8. Analytics Services
// ---------------------------------------------------------------------------

export async function getCourseDiscussionAnalytics(courseId, userId, userRole) {
  await assertCoursePublishedOrEnrolled(userId, userRole, courseId);
  return repo.getCourseDiscussionAnalytics(courseId);
}

export async function getInstructorDiscussionAnalytics(instructorId, userId, userRole) {
  const isSelf = Number(instructorId) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);

  if (!isSelf && !isAdmin) {
    throw new DiscussionServiceError('Forbidden: You can only view your own instructor discussion analytics', 403);
  }

  const assignedIds = await repo.getInstructorAssignedCourseIds(instructorId);
  return repo.getInstructorDiscussionAnalytics(instructorId, assignedIds);
}

export async function getStudentDiscussionAnalytics(studentId, userId, userRole) {
  const isSelf = Number(studentId) === Number(userId);
  const isAdmin = ['admin', 'super_admin'].includes(userRole);

  if (!isSelf && !isAdmin) {
    throw new DiscussionServiceError('Forbidden: You can only view your own discussion analytics', 403);
  }

  return repo.getStudentDiscussionAnalytics(studentId);
}

export default {
  _setActiveRepo,
  _resetRepo,
  createThread,
  getThreadDetails,
  listThreads,
  updateThread,
  deleteThread,
  pinThread,
  updateThreadStatus,
  createReply,
  updateReply,
  deleteReply,
  acceptAnswer,
  reopenThread,
  toggleThreadUpvote,
  toggleReplyUpvote,
  reportContent,
  moderateThread,
  moderateReply,
  listReports,
  reviewReport,
  getCourseDiscussionAnalytics,
  getInstructorDiscussionAnalytics,
  getStudentDiscussionAnalytics,
};
