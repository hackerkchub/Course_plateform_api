import * as service from './assessment.service.js';
import { sendSuccess, sendPaginated, sendError } from '../../utils/response.js';

// ---------------------------------------------------------------------------
// Question Bank Handlers (Admin / Instructor)
// ---------------------------------------------------------------------------

export async function createQuestion(req, res, next) {
  try {
    const question = await service.createQuestion(req.body, req.user.id);
    return sendSuccess(res, 'Question created successfully in question bank', question, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getQuestions(req, res, next) {
  try {
    const result = await service.getQuestions(req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getQuestionById(req, res, next) {
  try {
    const questionId = parseInt(req.params.questionId, 10);
    const question = await service.getQuestionById(questionId);
    return sendSuccess(res, 'Question details retrieved successfully', question, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function updateQuestion(req, res, next) {
  try {
    const questionId = parseInt(req.params.questionId, 10);
    const updated = await service.updateQuestion(questionId, req.body);
    return sendSuccess(res, 'Question updated successfully', updated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function archiveQuestion(req, res, next) {
  try {
    const questionId = parseInt(req.params.questionId, 10);
    const archived = await service.archiveQuestion(questionId);
    return sendSuccess(res, 'Question archived successfully', archived, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Assessment Configuration Handlers (Admin / Instructor)
// ---------------------------------------------------------------------------

export async function createAssessment(req, res, next) {
  try {
    const assessment = await service.createAssessment(req.body, req.user.id);
    return sendSuccess(res, 'Assessment created successfully', assessment, 201);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAssessments(req, res, next) {
  try {
    const result = await service.getAssessments(req.query);
    return sendPaginated(res, result.items, result.page, result.limit, result.total, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAssessmentAdmin(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const assessment = await service.getAssessmentById(assessmentId, req.user.role);
    return sendSuccess(res, 'Assessment configuration retrieved successfully', assessment, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function updateAssessment(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const updated = await service.updateAssessment(assessmentId, req.body);
    return sendSuccess(res, 'Assessment updated successfully', updated, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function archiveAssessment(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const archived = await service.archiveAssessment(assessmentId);
    return sendSuccess(res, 'Assessment archived successfully', archived, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function assignQuestions(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const questions = await service.assignQuestionsToAssessment(assessmentId, req.body.questions);
    return sendSuccess(res, 'Questions assigned to assessment successfully', questions, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function removeQuestion(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const questionId = parseInt(req.params.questionId, 10);
    await service.removeQuestionFromAssessment(assessmentId, questionId);
    return sendSuccess(res, 'Question removed from assessment successfully', { removed: true }, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function reorderQuestions(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const reordered = await service.reorderAssessmentQuestions(assessmentId, req.body.order);
    return sendSuccess(res, 'Assessment questions reordered successfully', reordered, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Student Assessment Discovery & Attempt Handlers
// ---------------------------------------------------------------------------

export async function getCourseAssessments(req, res, next) {
  try {
    const courseId = parseInt(req.params.courseId, 10);
    const assessments = await service.getCourseAssessments(courseId, req.user.id);
    return sendSuccess(res, 'Course assessments retrieved successfully', assessments, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAssessmentStudentDetails(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const details = await service.getAssessmentStudentDetails(assessmentId, req.user.id);
    return sendSuccess(res, 'Assessment details retrieved successfully', details, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function startAssessmentAttempt(req, res, next) {
  try {
    const assessmentId = parseInt(req.params.assessmentId, 10);
    const result = await service.startAssessmentAttempt(assessmentId, req.user.id);
    const statusCode = result.attempt.is_resumed ? 200 : 201;
    const message = result.attempt.is_resumed
      ? 'Active assessment attempt resumed'
      : 'Assessment attempt started successfully';
    return sendSuccess(res, message, result, statusCode);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function saveStudentAnswer(req, res, next) {
  try {
    const attemptId = parseInt(req.params.attemptId, 10);
    const { question_id, student_answer } = req.body;
    const result = await service.saveStudentAnswer(attemptId, question_id, student_answer, req.user.id);
    return sendSuccess(res, 'Answer saved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function submitAssessmentAttempt(req, res, next) {
  try {
    const attemptId = parseInt(req.params.attemptId, 10);
    const answers = req.body?.answers || null;
    const result = await service.submitAssessmentAttempt(attemptId, req.user.id, answers);
    return sendSuccess(res, 'Assessment submitted and evaluated successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAttemptResult(req, res, next) {
  try {
    const attemptId = parseInt(req.params.attemptId, 10);
    const result = await service.getAttemptResult(attemptId, req.user.id, req.user.role);
    return sendSuccess(res, 'Assessment results retrieved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getStudentAssessmentsHistory(req, res, next) {
  try {
    const result = await service.getStudentAssessmentsHistory(req.user.id, req.query);
    return sendSuccess(res, 'Student assessment history retrieved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Manual Instructor Evaluation Handlers
// ---------------------------------------------------------------------------

export async function manuallyGradeAnswer(req, res, next) {
  try {
    const attemptId = parseInt(req.params.attemptId, 10);
    const questionId = parseInt(req.params.questionId, 10);
    const result = await service.manuallyGradeAnswer(attemptId, questionId, req.body, req.user.id);
    return sendSuccess(res, 'Answer graded successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}

export async function getAttemptReviewAdmin(req, res, next) {
  try {
    const attemptId = parseInt(req.params.attemptId, 10);
    const result = await service.getAttemptResult(attemptId, req.user.id, req.user.role);
    return sendSuccess(res, 'Attempt evaluation review retrieved successfully', result, 200);
  } catch (err) {
    if (err.statusCode) return sendError(res, err.message, [], err.statusCode);
    next(err);
  }
}
