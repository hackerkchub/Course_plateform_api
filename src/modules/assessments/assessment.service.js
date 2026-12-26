import * as defaultRepo from './assessment.repository.js';
import {
  syncCourseCompletionOnActivity,
  _isUsingCustomRepo as _isUsingCustomCertRepo,
} from '../certificates/certificate.service.js';

let repo = defaultRepo;
let completionSyncHandler = null;

/**
 * Injection hook for unit and mock integration testing.
 * Allows tests to supply mock repositories without live DB connections.
 */
export function _setActiveRepo(customRepo) {
  repo = customRepo;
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

async function triggerAuthoritativeCourseCompletion({ userId, courseId, ipAddress = null }) {
  const handler = completionSyncHandler || syncCourseCompletionOnActivity;
  const shouldRun =
    Boolean(completionSyncHandler) || repo === defaultRepo || _isUsingCustomCertRepo();
  if (!shouldRun) {
    return null;
  }
  return handler({ userId, courseId, ipAddress });
}

// ---------------------------------------------------------------------------
// Helper Evaluation Functions
// ---------------------------------------------------------------------------

export function evaluateQuestionAnswer(question, studentAnswer) {
  const marks = Number(question.marks) || 1.00;
  const qType = question.question_type;

  // If answer is null, undefined, or empty string / empty array
  if (
    studentAnswer === null ||
    studentAnswer === undefined ||
    studentAnswer === '' ||
    (Array.isArray(studentAnswer) && studentAnswer.length === 0)
  ) {
    return {
      is_evaluated: true,
      is_correct: false,
      marks_awarded: 0.00,
    };
  }

  // 1. Single Choice (MCQ)
  if (qType === 'single_choice') {
    const rawTarget = Array.isArray(question.correct_answer)
      ? question.correct_answer[0]
      : question.correct_answer;
    const target = String(rawTarget || '').trim().toLowerCase();

    const rawGiven = Array.isArray(studentAnswer) ? studentAnswer[0] : studentAnswer;
    const given = String(rawGiven || '').trim().toLowerCase();

    const isMatch = target === given && target.length > 0;
    return {
      is_evaluated: true,
      is_correct: isMatch,
      marks_awarded: isMatch ? marks : 0.00,
    };
  }

  // 2. True / False
  if (qType === 'true_false') {
    const normalizeBool = (v) => {
      if (typeof v === 'boolean') return v;
      const s = String(v).trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'yes';
    };

    const target = normalizeBool(question.correct_answer);
    const given = normalizeBool(studentAnswer);
    const isMatch = target === given;

    return {
      is_evaluated: true,
      is_correct: isMatch,
      marks_awarded: isMatch ? marks : 0.00,
    };
  }

  // 3. Multiple Select
  if (qType === 'multiple_select') {
    const targetList = Array.isArray(question.correct_answer)
      ? question.correct_answer.map(x => String(x).trim().toLowerCase()).sort()
      : [String(question.correct_answer).trim().toLowerCase()];

    const givenList = Array.isArray(studentAnswer)
      ? [...new Set(studentAnswer.map(x => String(x).trim().toLowerCase()))].sort()
      : [String(studentAnswer).trim().toLowerCase()];

    const isMatch =
      targetList.length === givenList.length &&
      targetList.every((val, idx) => val === givenList[idx]);

    return {
      is_evaluated: true,
      is_correct: isMatch,
      marks_awarded: isMatch ? marks : 0.00,
    };
  }

  // 4. Short Answer
  if (qType === 'short_answer') {
    const given = String(studentAnswer).trim().toLowerCase();
    let isMatch = false;

    if (Array.isArray(question.correct_answer)) {
      isMatch = question.correct_answer.some(
        ans => String(ans).trim().toLowerCase() === given
      );
    } else if (question.correct_answer !== null && question.correct_answer !== undefined) {
      isMatch = String(question.correct_answer).trim().toLowerCase() === given;
    }

    // If matches expected exact keyword/phrase, auto-evaluate as correct
    if (isMatch) {
      return {
        is_evaluated: true,
        is_correct: true,
        marks_awarded: marks,
      };
    }

    // If not matching directly, flag for instructor manual evaluation
    return {
      is_evaluated: false,
      is_correct: false,
      marks_awarded: 0.00,
    };
  }

  return {
    is_evaluated: true,
    is_correct: false,
    marks_awarded: 0.00,
  };
}

export function sanitizeQuestionForStudent(q) {
  const { correct_answer, explanation, ...sanitized } = q;
  // Ensure options do not have correct indicators
  if (Array.isArray(sanitized.options)) {
    sanitized.options = sanitized.options.map(opt => ({
      id: opt.id,
      text: opt.text,
    }));
  }
  return sanitized;
}

// ---------------------------------------------------------------------------
// Question Bank Management (Admin / Instructor)
// ---------------------------------------------------------------------------

export async function createQuestion(data, userId) {
  const payload = {
    ...data,
    created_by: userId,
  };
  return repo.createQuestion(payload);
}

export async function getQuestions(filters = {}) {
  return repo.findQuestions(filters);
}

export async function getQuestionById(id) {
  const question = await repo.findQuestionById(id);
  if (!question) {
    const err = new Error('Question not found');
    err.statusCode = 404;
    throw err;
  }
  return question;
}

export async function updateQuestion(id, data) {
  await getQuestionById(id);
  return repo.updateQuestion(id, data);
}

export async function archiveQuestion(id) {
  await getQuestionById(id);
  return repo.archiveQuestion(id);
}

// ---------------------------------------------------------------------------
// Assessment Configuration & Management (Admin / Instructor)
// ---------------------------------------------------------------------------

export async function createAssessment(data, userId) {
  const payload = {
    ...data,
    created_by: userId,
  };
  return repo.createAssessment(payload);
}

export async function getAssessments(filters = {}) {
  return repo.findAssessments(filters);
}

export async function getAssessmentById(id, userRole = 'student') {
  const assessment = await repo.findAssessmentById(id);
  if (!assessment) {
    const err = new Error('Assessment not found');
    err.statusCode = 404;
    throw err;
  }

  // If student is querying, only allow published assessments
  if (userRole === 'student' && assessment.status !== 'published') {
    const err = new Error('Assessment is not currently published');
    err.statusCode = 404;
    throw err;
  }

  return assessment;
}

export async function updateAssessment(id, data) {
  await getAssessmentById(id, 'admin');
  const updated = await repo.updateAssessment(id, data);
  await repo.updateAssessmentStats(id);
  return updated;
}

export async function archiveAssessment(id) {
  await getAssessmentById(id, 'admin');
  return repo.archiveAssessment(id);
}

export async function assignQuestionsToAssessment(assessmentId, questionsList) {
  await getAssessmentById(assessmentId, 'admin');
  return repo.assignQuestionsToAssessment(assessmentId, questionsList);
}

export async function removeQuestionFromAssessment(assessmentId, questionId) {
  await getAssessmentById(assessmentId, 'admin');
  return repo.removeQuestionFromAssessment(assessmentId, questionId);
}

export async function reorderAssessmentQuestions(assessmentId, orderList) {
  await getAssessmentById(assessmentId, 'admin');
  return repo.reorderAssessmentQuestions(assessmentId, orderList);
}

// ---------------------------------------------------------------------------
// Student Assessment Discovery & Details
// ---------------------------------------------------------------------------

export async function getCourseAssessments(courseId, userId) {
  // 1. Verify student enrollment
  const enrollment = await repo.checkUserEnrollment(userId, courseId);
  if (!enrollment || !['active', 'completed'].includes(enrollment.enrollment_status)) {
    const err = new Error('You must be actively enrolled in this course to access assessments');
    err.statusCode = 403;
    throw err;
  }

  // 2. Fetch published assessments
  const { items: assessments } = await repo.findAssessments({
    course_id: courseId,
    status: 'published',
    limit: 100,
  });

  // 3. Attach student's attempts summary to each assessment
  const enriched = await Promise.all(
    assessments.map(async (ass) => {
      const attemptsCount = await repo.countUserAttempts(userId, ass.id);
      const activeAttempt = await repo.findActiveAttempt(userId, ass.id);
      const canAttempt =
        ass.max_attempts === null ||
        ass.max_attempts === undefined ||
        attemptsCount < ass.max_attempts;

      return {
        ...ass,
        user_attempts_count: attemptsCount,
        has_active_attempt: !!activeAttempt,
        can_attempt: canAttempt,
      };
    })
  );

  return enriched;
}

export async function getAssessmentStudentDetails(assessmentId, userId) {
  const assessment = await getAssessmentById(assessmentId, 'student');

  // Verify enrollment in course
  const enrollment = await repo.checkUserEnrollment(userId, assessment.course_id);
  if (!enrollment || !['active', 'completed'].includes(enrollment.enrollment_status)) {
    const err = new Error('You must be actively enrolled in this course to view this assessment');
    err.statusCode = 403;
    throw err;
  }

  const attemptsCount = await repo.countUserAttempts(userId, assessment.id);
  const activeAttempt = await repo.findActiveAttempt(userId, assessment.id);
  const canAttempt =
    assessment.max_attempts === null ||
    assessment.max_attempts === undefined ||
    attemptsCount < assessment.max_attempts;

  return {
    assessment: {
      id: assessment.id,
      course_id: assessment.course_id,
      course_name: assessment.course_name,
      title: assessment.title,
      description: assessment.description,
      assessment_type: assessment.assessment_type,
      time_limit_minutes: assessment.time_limit_minutes,
      passing_percentage: assessment.passing_percentage,
      max_attempts: assessment.max_attempts,
      questions_count: assessment.questions_count,
      total_marks: assessment.total_marks,
      show_results_immediately: assessment.show_results_immediately,
    },
    user_status: {
      attempts_count: attemptsCount,
      has_active_attempt: !!activeAttempt,
      active_attempt_id: activeAttempt ? activeAttempt.id : null,
      can_attempt: canAttempt,
    },
  };
}

// ---------------------------------------------------------------------------
// Student Assessment Attempt Lifecycle Engine
// ---------------------------------------------------------------------------

export async function startAssessmentAttempt(assessmentId, userId) {
  // 1. Fetch assessment
  const assessment = await getAssessmentById(assessmentId, 'student');

  // 2. Check course enrollment
  const enrollment = await repo.checkUserEnrollment(userId, assessment.course_id);
  if (!enrollment || !['active', 'completed'].includes(enrollment.enrollment_status)) {
    const err = new Error('You must be actively enrolled in this course to attempt this assessment');
    err.statusCode = 403;
    throw err;
  }

  // 3. Check for existing active attempt (Resume behavior)
  const existingActive = await repo.findActiveAttempt(userId, assessment.id);
  if (existingActive) {
    const now = Date.now();
    const expiresAtMs = existingActive.expires_at ? new Date(existingActive.expires_at).getTime() : null;

    // If attempt has expired past grace period (30s)
    if (expiresAtMs && now > expiresAtMs + 30000) {
      await autoEvaluateAndCloseAttempt(existingActive.id, 'expired');
    } else {
      // Resume existing active attempt
      const questions = await repo.getAssessmentQuestions(assessment.id, {
        shuffle: false, // Maintain order during active attempt
      });
      const savedAnswers = await repo.getAttemptAnswers(existingActive.id);
      const answerMap = {};
      for (const sa of savedAnswers) {
        answerMap[sa.question_id] = sa.student_answer;
      }

      const sanitizedQuestions = questions.map(q => ({
        ...sanitizeQuestionForStudent(q),
        saved_answer: answerMap[q.question_id] !== undefined ? answerMap[q.question_id] : null,
      }));

      const remainingSeconds = expiresAtMs
        ? Math.max(0, Math.floor((expiresAtMs - now) / 1000))
        : null;

      return {
        attempt: {
          id: existingActive.id,
          assessment_id: assessment.id,
          attempt_number: existingActive.attempt_number,
          status: 'in_progress',
          started_at: existingActive.started_at,
          expires_at: existingActive.expires_at,
          remaining_seconds: remainingSeconds,
          total_marks: existingActive.total_marks,
          passing_marks: existingActive.passing_marks,
          is_resumed: true,
        },
        assessment: {
          title: assessment.title,
          assessment_type: assessment.assessment_type,
          time_limit_minutes: assessment.time_limit_minutes,
        },
        questions: sanitizedQuestions,
      };
    }
  }

  // 4. Check maximum attempts limit
  const attemptsCount = await repo.countUserAttempts(userId, assessment.id);
  if (
    assessment.max_attempts !== null &&
    assessment.max_attempts !== undefined &&
    attemptsCount >= assessment.max_attempts
  ) {
    const err = new Error('Maximum attempt limit reached for this assessment');
    err.statusCode = 400;
    throw err;
  }

  // 5. Fetch questions
  const questions = await repo.getAssessmentQuestions(assessment.id, {
    shuffle: assessment.is_randomized,
  });

  if (!questions || questions.length === 0) {
    const err = new Error('This assessment has no questions configured');
    err.statusCode = 400;
    throw err;
  }

  // 6. Calculate total marks & passing marks
  const totalMarks = questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
  const passingMarks = Math.round((totalMarks * (Number(assessment.passing_percentage) / 100)) * 100) / 100;

  // 7. Timer configuration
  const startedAt = new Date();
  const timeLimit = Number(assessment.time_limit_minutes);
  const expiresAt = timeLimit > 0 ? new Date(startedAt.getTime() + timeLimit * 60 * 1000) : null;
  const remainingSeconds = timeLimit > 0 ? timeLimit * 60 : null;

  // 8. Create new attempt
  const attempt = await repo.createAttempt({
    assessment_id: assessment.id,
    user_id: userId,
    attempt_number: attemptsCount + 1,
    status: 'in_progress',
    started_at: startedAt,
    expires_at: expiresAt,
    total_marks: totalMarks,
    passing_marks: passingMarks,
  });

  // 9. Return sanitized attempt payload (NEVER leaks correct answers or explanations)
  const sanitizedQuestions = questions.map(q => ({
    ...sanitizeQuestionForStudent(q),
    saved_answer: null,
  }));

  return {
    attempt: {
      id: attempt.id,
      assessment_id: assessment.id,
      attempt_number: attempt.attempt_number,
      status: 'in_progress',
      started_at: attempt.started_at,
      expires_at: attempt.expires_at,
      remaining_seconds: remainingSeconds,
      total_marks: totalMarks,
      passing_marks: passingMarks,
      is_resumed: false,
    },
    assessment: {
      title: assessment.title,
      assessment_type: assessment.assessment_type,
      time_limit_minutes: assessment.time_limit_minutes,
    },
    questions: sanitizedQuestions,
  };
}

// ---------------------------------------------------------------------------
// Saving Answers in Real-Time
// ---------------------------------------------------------------------------

export async function saveStudentAnswer(attemptId, questionId, studentAnswer, userId) {
  const attempt = await repo.findAttemptById(attemptId);
  if (!attempt) {
    const err = new Error('Attempt not found');
    err.statusCode = 404;
    throw err;
  }

  if (Number(attempt.user_id) !== Number(userId)) {
    const err = new Error('Forbidden: You do not own this attempt');
    err.statusCode = 403;
    throw err;
  }

  if (attempt.status !== 'in_progress') {
    const err = new Error(`Cannot save answer: Attempt is already ${attempt.status}`);
    err.statusCode = 400;
    throw err;
  }

  // Check server-side time expiration
  if (attempt.expires_at) {
    const now = Date.now();
    const expiresAtMs = new Date(attempt.expires_at).getTime();
    if (now > expiresAtMs + 30000) {
      await autoEvaluateAndCloseAttempt(attempt.id, 'expired');
      const err = new Error('Assessment time limit expired. Attempt has been closed');
      err.statusCode = 400;
      throw err;
    }
  }

  await repo.saveStudentAnswer(attemptId, questionId, studentAnswer);
  return { success: true, attempt_id: attemptId, question_id: questionId };
}

// ---------------------------------------------------------------------------
// Attempt Submission & Auto-Evaluation
// ---------------------------------------------------------------------------

export async function submitAssessmentAttempt(attemptId, userId, batchAnswers = null) {
  const attempt = await repo.findAttemptById(attemptId);
  if (!attempt) {
    const err = new Error('Attempt not found');
    err.statusCode = 404;
    throw err;
  }

  if (Number(attempt.user_id) !== Number(userId)) {
    const err = new Error('Forbidden: You do not own this attempt');
    err.statusCode = 403;
    throw err;
  }

  // If already evaluated or submitted, return existing result
  if (attempt.status === 'evaluated' || attempt.status === 'submitted') {
    return getAttemptResult(attempt.id, userId, 'student');
  }

  if (attempt.status === 'expired' || attempt.status === 'abandoned') {
    const err = new Error(`Attempt cannot be submitted because it is ${attempt.status}`);
    err.statusCode = 400;
    throw err;
  }

  // Save batch answers if provided in submission payload
  if (batchAnswers && Array.isArray(batchAnswers)) {
    for (const ans of batchAnswers) {
      if (ans.question_id) {
        await repo.saveStudentAnswer(attempt.id, ans.question_id, ans.student_answer);
      }
    }
  }

  // Check server-side expiration (with 30s grace period)
  let isExpired = false;
  if (attempt.expires_at) {
    const now = Date.now();
    const expiresAtMs = new Date(attempt.expires_at).getTime();
    if (now > expiresAtMs + 30000) {
      isExpired = true;
    }
  }

  const finalStatus = isExpired ? 'expired' : 'submitted';
  return autoEvaluateAndCloseAttempt(attempt.id, finalStatus);
}

export async function autoEvaluateAndCloseAttempt(attemptId, targetStatus = 'submitted') {
  const attempt = await repo.findAttemptById(attemptId);
  if (!attempt) return null;

  const assessment = await repo.findAssessmentById(attempt.assessment_id);
  const questions = await repo.getAssessmentQuestions(assessment.id);
  const savedAnswers = await repo.getAttemptAnswers(attempt.id);

  const answerMap = {};
  for (const sa of savedAnswers) {
    answerMap[sa.question_id] = sa.student_answer;
  }

  let totalScore = 0;
  let allEvaluated = true;

  for (const q of questions) {
    const studentAnswer = answerMap[q.question_id] !== undefined ? answerMap[q.question_id] : null;
    const evalResult = evaluateQuestionAnswer(q, studentAnswer);

    await repo.recordAnswerEvaluation(attempt.id, q.question_id, {
      is_evaluated: evalResult.is_evaluated,
      is_correct: evalResult.is_correct,
      marks_awarded: evalResult.marks_awarded,
      evaluated_by: null,
      evaluated_at: new Date(),
    });

    totalScore += Number(evalResult.marks_awarded || 0);
    if (!evalResult.is_evaluated) {
      allEvaluated = false;
    }
  }

  const totalMarks = Number(attempt.total_marks) || questions.reduce((sum, q) => sum + Number(q.marks || 0), 0);
  const percentage = totalMarks > 0 ? (totalScore / totalMarks) * 100 : 0.00;
  const isPassed = percentage >= Number(assessment.passing_percentage);

  // If targetStatus was 'expired', status becomes 'expired'; otherwise 'evaluated' if all auto-evaluated, or 'submitted' if pending manual grading
  let statusToSet = targetStatus === 'expired' ? 'expired' : (allEvaluated ? 'evaluated' : 'submitted');

  await repo.updateAttemptStatus(attempt.id, {
    status: statusToSet,
    submitted_at: new Date(),
    score_obtained: totalScore,
    percentage: Math.round(percentage * 100) / 100,
    is_passed: isPassed,
  });

  if (statusToSet === 'evaluated' && isPassed && assessment?.course_id) {
    await triggerAuthoritativeCourseCompletion({
      userId: attempt.user_id,
      courseId: assessment.course_id,
    });
  }

  return getAttemptResult(attempt.id, attempt.user_id, 'student');
}

// ---------------------------------------------------------------------------
// Attempt Results & Review Mode
// ---------------------------------------------------------------------------

export async function getAttemptResult(attemptId, userId, userRole = 'student') {
  const attempt = await repo.findAttemptById(attemptId);
  if (!attempt) {
    const err = new Error('Attempt not found');
    err.statusCode = 404;
    throw err;
  }

  // Student authorization check
  if (userRole === 'student' && Number(attempt.user_id) !== Number(userId)) {
    const err = new Error('Forbidden: You do not own this attempt');
    err.statusCode = 403;
    throw err;
  }

  // Cannot view results for an in-progress attempt
  if (attempt.status === 'in_progress') {
    const err = new Error('Attempt is still in progress');
    err.statusCode = 400;
    throw err;
  }

  const assessment = await repo.findAssessmentById(attempt.assessment_id);
  const questions = await repo.getAssessmentQuestions(assessment.id);
  const studentAnswers = await repo.getAttemptAnswers(attempt.id);

  const answerMap = {};
  for (const sa of studentAnswers) {
    answerMap[sa.question_id] = sa;
  }

  const isAdminOrInstructor = ['admin', 'super_admin', 'instructor'].includes(userRole);
  const canShowCorrect = isAdminOrInstructor || assessment.show_correct_answers;
  const canShowExplanations = isAdminOrInstructor || assessment.show_explanations;
  const canShowResults = isAdminOrInstructor || assessment.show_results_immediately;

  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;

  const reviewQuestions = questions.map((q) => {
    const sa = answerMap[q.question_id];
    const isAnswered = sa && sa.student_answer !== null && sa.student_answer !== undefined && sa.student_answer !== '';

    if (!isAnswered) {
      unansweredCount++;
    } else if (sa.is_correct) {
      correctCount++;
    } else {
      incorrectCount++;
    }

    const item = {
      question_id: q.question_id,
      question_text: q.question_text,
      question_type: q.question_type,
      options: q.options,
      marks: q.marks,
      student_answer: sa ? sa.student_answer : null,
      is_evaluated: sa ? !!sa.is_evaluated : false,
      is_correct: sa ? sa.is_correct : false,
      marks_awarded: sa ? Number(sa.marks_awarded) : 0.00,
      instructor_feedback: sa ? sa.instructor_feedback : null,
    };

    if (canShowCorrect) {
      item.correct_answer = q.correct_answer;
    }
    if (canShowExplanations) {
      item.explanation = q.explanation;
    }

    return item;
  });

  return {
    attempt: {
      id: attempt.id,
      assessment_id: assessment.id,
      assessment_title: assessment.title,
      course_id: assessment.course_id,
      course_name: attempt.course_name,
      attempt_number: attempt.attempt_number,
      status: attempt.status,
      started_at: attempt.started_at,
      submitted_at: attempt.submitted_at,
      score_obtained: canShowResults ? Number(attempt.score_obtained) : null,
      total_marks: Number(attempt.total_marks),
      percentage: canShowResults ? Number(attempt.percentage) : null,
      passing_percentage: Number(assessment.passing_percentage),
      is_passed: canShowResults ? !!attempt.is_passed : null,
    },
    performance: {
      total_questions: questions.length,
      correct_answers_count: correctCount,
      incorrect_answers_count: incorrectCount,
      unanswered_count: unansweredCount,
    },
    questions: reviewQuestions,
  };
}

// ---------------------------------------------------------------------------
// Manual Instructor Evaluation
// ---------------------------------------------------------------------------

export async function manuallyGradeAnswer(attemptId, questionId, evalData, instructorId) {
  const attempt = await repo.findAttemptById(attemptId);
  if (!attempt) {
    const err = new Error('Attempt not found');
    err.statusCode = 404;
    throw err;
  }

  const question = await repo.findQuestionById(questionId);
  if (!question) {
    const err = new Error('Question not found');
    err.statusCode = 404;
    throw err;
  }

  const maxMarks = Number(question.marks) || 1.00;
  const marksAwarded = Number(evalData.marks_awarded);
  if (marksAwarded < 0 || marksAwarded > maxMarks) {
    const err = new Error(`Marks awarded must be between 0 and maximum question marks (${maxMarks})`);
    err.statusCode = 400;
    throw err;
  }

  const isCorrect = evalData.is_correct !== undefined ? evalData.is_correct : marksAwarded === maxMarks;

  await repo.recordAnswerEvaluation(attempt.id, question.id, {
    is_evaluated: true,
    is_correct: isCorrect,
    marks_awarded: marksAwarded,
    instructor_feedback: evalData.instructor_feedback || null,
    evaluated_by: instructorId,
    evaluated_at: new Date(),
  });

  // Recompute attempt stats
  const questions = await repo.getAssessmentQuestions(attempt.assessment_id);
  const answers = await repo.getAttemptAnswers(attempt.id);
  const answerMap = {};
  for (const a of answers) answerMap[a.question_id] = a;

  let totalScore = 0;
  let allEvaluated = true;
  for (const q of questions) {
    const a = answerMap[q.question_id];
    if (a) {
      totalScore += Number(a.marks_awarded || 0);
      if (!a.is_evaluated) allEvaluated = false;
    } else {
      allEvaluated = false;
    }
  }

  const totalMarks = Number(attempt.total_marks);
  const percentage = totalMarks > 0 ? (totalScore / totalMarks) * 100 : 0.00;
  const assessment = await repo.findAssessmentById(attempt.assessment_id);
  const isPassed = percentage >= Number(assessment.passing_percentage);

  await repo.updateAttemptStatus(attempt.id, {
    status: allEvaluated ? 'evaluated' : 'submitted',
    score_obtained: totalScore,
    percentage: Math.round(percentage * 100) / 100,
    is_passed: isPassed,
  });

  if (allEvaluated && isPassed && assessment?.course_id) {
    await triggerAuthoritativeCourseCompletion({
      userId: attempt.user_id,
      courseId: assessment.course_id,
    });
  }

  return getAttemptResult(attempt.id, attempt.user_id, 'admin');
}

// ---------------------------------------------------------------------------
// Student Assessment History & Dashboard
// ---------------------------------------------------------------------------

export async function getStudentAssessmentsHistory(userId, filters = {}) {
  const result = await repo.findUserAttempts(userId, filters);

  let totalPassed = 0;
  let totalFailed = 0;
  let totalScoreSum = 0;
  let evaluatedCount = 0;

  for (const att of result.items) {
    if (att.status === 'evaluated' || att.status === 'submitted') {
      evaluatedCount++;
      totalScoreSum += Number(att.percentage || 0);
      if (att.is_passed) {
        totalPassed++;
      } else {
        totalFailed++;
      }
    }
  }

  const averagePercentage = evaluatedCount > 0 ? Math.round((totalScoreSum / evaluatedCount) * 100) / 100 : 0.00;

  return {
    summary: {
      total_attempts: result.total,
      total_passed: totalPassed,
      total_failed: totalFailed,
      average_percentage: averagePercentage,
    },
    attempts: result.items,
    pagination: {
      page: result.page,
      limit: result.limit,
      total: result.total,
    },
  };
}
