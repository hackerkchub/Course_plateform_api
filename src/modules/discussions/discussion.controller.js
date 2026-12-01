import * as service from './discussion.service.js';
import { sendSuccess, sendPaginated } from '../../utils/response.js';

// ---------------------------------------------------------------------------
// 1. Thread Controllers
// ---------------------------------------------------------------------------

export async function createThread(req, res, next) {
  try {
    const thread = await service.createThread(req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Discussion thread created successfully', thread, 201);
  } catch (err) {
    next(err);
  }
}

export async function getThreadDetails(req, res, next) {
  try {
    const data = await service.getThreadDetails(req.params.threadId, req.user.id, req.user.role);
    return sendSuccess(res, 'Discussion thread retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}

export async function listThreads(req, res, next) {
  try {
    const result = await service.listThreads(req.user.id, req.user.role, req.query);
    return sendPaginated(res, result.threads, result.page, result.limit, result.total, 200);
  } catch (err) {
    next(err);
  }
}

export async function updateThread(req, res, next) {
  try {
    const thread = await service.updateThread(req.params.threadId, req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Discussion thread updated successfully', thread, 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteThread(req, res, next) {
  try {
    const result = await service.deleteThread(req.params.threadId, req.user.id, req.user.role);
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

export async function pinThread(req, res, next) {
  try {
    const result = await service.pinThread(req.params.threadId, req.user.id, req.user.role, req.body.is_pinned);
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

export async function updateThreadStatus(req, res, next) {
  try {
    const thread = await service.updateThreadStatus(req.params.threadId, req.user.id, req.user.role, req.body.status);
    return sendSuccess(res, 'Thread status updated successfully', thread, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 2. Reply Controllers
// ---------------------------------------------------------------------------

export async function createReply(req, res, next) {
  try {
    const reply = await service.createReply(req.params.threadId, req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Reply added successfully', reply, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateReply(req, res, next) {
  try {
    const reply = await service.updateReply(req.params.replyId, req.user.id, req.user.role, req.body);
    return sendSuccess(res, 'Reply updated successfully', reply, 200);
  } catch (err) {
    next(err);
  }
}

export async function deleteReply(req, res, next) {
  try {
    const result = await service.deleteReply(req.params.replyId, req.user.id, req.user.role);
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 3. Accepted Answer & Reopen Controllers
// ---------------------------------------------------------------------------

export async function acceptAnswer(req, res, next) {
  try {
    const result = await service.acceptAnswer(req.params.threadId, req.body.reply_id, req.user.id, req.user.role);
    return sendSuccess(res, result.message, result, 200);
  } catch (err) {
    next(err);
  }
}

export async function reopenThread(req, res, next) {
  try {
    const result = await service.reopenThread(req.params.threadId, req.user.id, req.user.role, req.body.reason);
    return sendSuccess(res, result.message, result, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 4. Upvote Controllers
// ---------------------------------------------------------------------------

export async function toggleThreadUpvote(req, res, next) {
  try {
    const result = await service.toggleThreadUpvote(req.params.threadId, req.user.id, req.user.role);
    return sendSuccess(res, result.message, result, 200);
  } catch (err) {
    next(err);
  }
}

export async function toggleReplyUpvote(req, res, next) {
  try {
    const result = await service.toggleReplyUpvote(req.params.replyId, req.user.id, req.user.role);
    return sendSuccess(res, result.message, result, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 5. Reporting & Moderation Controllers
// ---------------------------------------------------------------------------

export async function reportContent(req, res, next) {
  try {
    const result = await service.reportContent(req.user.id, req.body);
    return sendSuccess(res, result.message, result, 201);
  } catch (err) {
    next(err);
  }
}

export async function moderateThread(req, res, next) {
  try {
    const result = await service.moderateThread(
      req.params.threadId,
      req.user.id,
      req.user.role,
      req.body.moderation_status,
      req.body.reason
    );
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

export async function moderateReply(req, res, next) {
  try {
    const result = await service.moderateReply(
      req.params.replyId,
      req.user.id,
      req.user.role,
      req.body.moderation_status,
      req.body.reason
    );
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

export async function listReports(req, res, next) {
  try {
    const result = await service.listReports(req.user.role, req.query);
    return sendPaginated(res, result.reports, result.page, result.limit, result.total, 200);
  } catch (err) {
    next(err);
  }
}

export async function reviewReport(req, res, next) {
  try {
    const result = await service.reviewReport(
      req.params.reportId,
      req.user.id,
      req.user.role,
      req.body.status,
      req.body.notes
    );
    return sendSuccess(res, result.message, {}, 200);
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// 6. Analytics Controllers
// ---------------------------------------------------------------------------

export async function getCourseAnalytics(req, res, next) {
  try {
    const data = await service.getCourseDiscussionAnalytics(req.params.courseId, req.user.id, req.user.role);
    return sendSuccess(res, 'Course discussion analytics retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}

export async function getInstructorAnalytics(req, res, next) {
  try {
    const data = await service.getInstructorDiscussionAnalytics(req.user.id, req.user.id, req.user.role);
    return sendSuccess(res, 'Instructor discussion analytics retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}

export async function getStudentAnalytics(req, res, next) {
  try {
    const data = await service.getStudentDiscussionAnalytics(req.user.id, req.user.id, req.user.role);
    return sendSuccess(res, 'Student discussion analytics retrieved successfully', data, 200);
  } catch (err) {
    next(err);
  }
}
