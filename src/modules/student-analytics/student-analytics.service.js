import * as defaultRepo from './student-analytics.repository.js';
import { evaluateCourseCompletionEligibility } from '../certificates/certificate.service.js';

let repo = defaultRepo;

/**
 * Injection hook for unit and mock testing.
 * @param {object|null} customRepo
 */
export function _setActiveRepo(customRepo) {
  repo = customRepo || defaultRepo;
}

export function _resetRepo() {
  repo = defaultRepo;
}

export class StudentAnalyticsServiceError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'StudentAnalyticsServiceError';
    this.statusCode = statusCode;
  }
}

// ---------------------------------------------------------------------------
// Authorization Guard
// ---------------------------------------------------------------------------

/**
 * Asserts that the student is legitimately enrolled in the course.
 * @param {number} userId
 * @param {number} courseId
 * @returns {Promise<object>} enrollment record
 */
export async function assertStudentCourseAccess(userId, courseId) {
  const enrollment = await repo.getStudentEnrollment(userId, courseId);
  if (!enrollment) {
    throw new StudentAnalyticsServiceError('You are not enrolled in this course', 403);
  }
  if (enrollment.enrollment_status === 'cancelled') {
    throw new StudentAnalyticsServiceError('Your enrollment in this course has been cancelled', 403);
  }
  if (
    enrollment.enrollment_status === 'expired' ||
    (enrollment.access_expires_at && new Date() > new Date(enrollment.access_expires_at))
  ) {
    throw new StudentAnalyticsServiceError('Your access to this course has expired', 403);
  }
  return enrollment;
}

// ---------------------------------------------------------------------------
// Mathematical & Trend Heuristics
// ---------------------------------------------------------------------------

/**
 * Deterministically analyzes chronological assessment scores to identify performance trends.
 * Requires at least 2 evaluated attempts.
 * @param {Array<object>} attempts - Evaluated attempts ordered chronologically ASC
 * @returns {object} trend analysis
 */
export function calculatePerformanceTrend(attempts = []) {
  if (!attempts || attempts.length < 2) {
    return {
      direction: 'insufficient_data',
      earlier_period_average: null,
      recent_period_average: null,
      score_difference: null,
      percentage_change: null,
      attempts_analyzed: attempts ? attempts.length : 0,
      explanation: 'At least 2 evaluated assessment attempts are required to analyze performance trends.',
    };
  }

  const midpoint = Math.floor(attempts.length / 2);
  const earlier = attempts.slice(0, midpoint);
  const recent = attempts.slice(midpoint);

  const earlierAvg =
    earlier.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / earlier.length;
  const recentAvg =
    recent.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / recent.length;

  const scoreDiff = Math.round((recentAvg - earlierAvg) * 100) / 100;
  const pctChange =
    earlierAvg > 0
      ? Math.round(((recentAvg - earlierAvg) / earlierAvg) * 10000) / 100
      : (recentAvg > 0 ? 100.0 : 0.0);

  let direction = 'stable';
  let explanation = 'Your assessment scores have remained steady across attempts.';

  if (scoreDiff >= 3.0) {
    direction = 'improving';
    explanation = `Your performance has improved by ${scoreDiff >= 0 ? '+' : ''}${scoreDiff}% across recent assessments.`;
  } else if (scoreDiff <= -3.0) {
    direction = 'declining';
    explanation = `Your recent scores have dipped by ${Math.abs(scoreDiff)}%. Reviewing earlier lessons will help reinforce concepts.`;
  }

  return {
    direction,
    earlier_period_average: Math.round(earlierAvg * 100) / 100,
    recent_period_average: Math.round(recentAvg * 100) / 100,
    score_difference: scoreDiff,
    percentage_change: pctChange,
    attempts_analyzed: attempts.length,
    explanation,
  };
}

/**
 * Calculates current and longest consecutive learning activity streaks.
 * @param {Array<string>} activityDates - Unique YYYY-MM-DD date strings sorted DESC
 * @param {Date} referenceDate - Baseline date (default: now)
 * @returns {object} { active_days_count, current_streak_days, longest_streak_days }
 */
export function calculateActivityStreaks(activityDates = [], referenceDate = new Date()) {
  if (!activityDates || activityDates.length === 0) {
    return {
      active_days_count: 0,
      current_streak_days: 0,
      longest_streak_days: 0,
    };
  }

  // Deduplicate and normalize sorted date strings
  const dates = [...new Set(activityDates)].sort().reverse();
  const activeDaysCount = dates.length;

  // Format YYYY-MM-DD for comparison
  const toDateString = (d) => d.toISOString().slice(0, 10);

  const todayStr = toDateString(referenceDate);
  const yesterday = new Date(referenceDate);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = toDateString(yesterday);

  // 1. Calculate Current Streak
  let currentStreak = 0;
  let checkDate = new Date(referenceDate);

  // If student did activity today, start from today; if not, check yesterday
  if (dates[0] === todayStr) {
    currentStreak = 1;
    checkDate.setDate(checkDate.getDate() - 1);
  } else if (dates[0] === yesterdayStr) {
    currentStreak = 1;
    checkDate = yesterday;
    checkDate.setDate(checkDate.getDate() - 1);
  } else {
    currentStreak = 0;
  }

  if (currentStreak > 0) {
    while (true) {
      const targetStr = toDateString(checkDate);
      if (dates.includes(targetStr)) {
        currentStreak += 1;
        checkDate.setDate(checkDate.getDate() - 1);
      } else {
        break;
      }
    }
  }

  // 2. Calculate Longest Streak
  const ascDates = [...dates].reverse().map((d) => new Date(d + 'T00:00:00Z'));
  let longestStreak = 0;
  let runningStreak = 0;

  for (let i = 0; i < ascDates.length; i++) {
    if (i === 0) {
      runningStreak = 1;
    } else {
      const diffMs = ascDates[i].getTime() - ascDates[i - 1].getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays === 1) {
        runningStreak += 1;
      } else if (diffDays > 1) {
        runningStreak = 1;
      }
    }
    if (runningStreak > longestStreak) {
      longestStreak = runningStreak;
    }
  }

  return {
    active_days_count: activeDaysCount,
    current_streak_days: currentStreak,
    longest_streak_days: longestStreak,
  };
}

/**
 * Deterministically evaluates milestone progress and achievements from verified student metrics.
 * @param {object} stats - { lessonsCompleted, assessmentsAttempted, assessmentsPassed, coursesCompleted, streakDays, certificatesEarned }
 * @returns {object} Milestones grouped by status
 */
export function evaluateStudentMilestones(stats = {}) {
  const {
    lessonsCompleted = 0,
    assessmentsAttempted = 0,
    assessmentsPassed = 0,
    coursesCompleted = 0,
    streakDays = 0,
    certificatesEarned = 0,
  } = stats;

  const milestoneSpecs = [
    // Lesson Milestones
    {
      id: 'lesson_first',
      title: 'First Step',
      description: 'Complete your first lesson',
      badge_category: 'lessons',
      target: 1,
      current: lessonsCompleted,
    },
    {
      id: 'lesson_5',
      title: 'Curious Mind',
      description: 'Complete 5 lessons',
      badge_category: 'lessons',
      target: 5,
      current: lessonsCompleted,
    },
    {
      id: 'lesson_10',
      title: 'Knowledge Seeker',
      description: 'Complete 10 lessons',
      badge_category: 'lessons',
      target: 10,
      current: lessonsCompleted,
    },
    {
      id: 'lesson_25',
      title: 'Dedicated Scholar',
      description: 'Complete 25 lessons',
      badge_category: 'lessons',
      target: 25,
      current: lessonsCompleted,
    },
    // Assessment Milestones
    {
      id: 'quiz_first_attempt',
      title: 'Trial Runner',
      description: 'Attempt your first quiz or assessment',
      badge_category: 'assessments',
      target: 1,
      current: assessmentsAttempted,
    },
    {
      id: 'quiz_first_pass',
      title: 'Quiz Ace',
      description: 'Pass your first assessment',
      badge_category: 'assessments',
      target: 1,
      current: assessmentsPassed,
    },
    {
      id: 'quiz_5_passed',
      title: 'Master of Tests',
      description: 'Pass 5 assessments',
      badge_category: 'assessments',
      target: 5,
      current: assessmentsPassed,
    },
    // Course Milestones
    {
      id: 'course_first_complete',
      title: 'Course Graduate',
      description: 'Complete your first course',
      badge_category: 'courses',
      target: 1,
      current: coursesCompleted,
    },
    {
      id: 'course_multi_complete',
      title: 'Polymath',
      description: 'Complete 2 or more courses',
      badge_category: 'courses',
      target: 2,
      current: coursesCompleted,
    },
    // Consistency Milestones
    {
      id: 'streak_3',
      title: 'Consistent Learner',
      description: 'Achieve a 3-day learning streak',
      badge_category: 'consistency',
      target: 3,
      current: streakDays,
    },
    {
      id: 'streak_7',
      title: 'Unstoppable Habit',
      description: 'Achieve a 7-day learning streak',
      badge_category: 'consistency',
      target: 7,
      current: streakDays,
    },
    // Certificate Milestones
    {
      id: 'cert_first',
      title: 'Certified Pro',
      description: 'Earn your first verified course certificate',
      badge_category: 'certificates',
      target: 1,
      current: certificatesEarned,
    },
  ];

  const achieved = [];
  const inProgress = [];
  const upcoming = [];

  for (const m of milestoneSpecs) {
    const isAchieved = m.current >= m.target;
    const progressPct = Math.min(100, Math.round((m.current / m.target) * 100));

    const item = {
      id: m.id,
      title: m.title,
      description: m.description,
      badge_category: m.badge_category,
      target_value: m.target,
      current_value: m.current,
      progress_percentage: progressPct,
      status: isAchieved ? 'achieved' : (m.current > 0 ? 'in_progress' : 'locked'),
    };

    if (isAchieved) {
      achieved.push(item);
    } else if (m.current > 0) {
      inProgress.push(item);
    } else {
      upcoming.push(item);
    }
  }

  const total = milestoneSpecs.length;
  const achievedCount = achieved.length;
  const completionPercentage = total > 0 ? Math.round((achievedCount / total) * 100) : 0;

  return {
    achieved,
    in_progress: inProgress,
    upcoming,
    stats: {
      total_milestones: total,
      achieved_count: achievedCount,
      completion_percentage: completionPercentage,
    },
  };
}

/**
 * Deterministically generates prioritized, personalized next-step learning recommendations.
 * @param {object} context
 * @returns {Array<object>} list of recommendations
 */
export function generateRecommendations(context = {}) {
  const {
    enrolledCourses = [],
    weakTopics = [],
    courseAssessments = [],
    certificates = [],
  } = context;

  const recs = [];

  // 1. Certificate Claim / Finalization (Highest Priority if course complete but cert unclaimed)
  for (const c of enrolledCourses) {
    if (c.is_completed && !c.has_certificate) {
      recs.push({
        type: 'claim_certificate',
        title: `Claim Your Certificate for ${c.course_name}`,
        description: 'You have completed all requirements! Claim your verified certificate.',
        reason: 'Course completed; certificate is available to claim.',
        priority: 'urgent',
        target_type: 'course',
        target_id: c.course_id,
        course_id: c.course_id,
        course_name: c.course_name,
      });
    }
  }

  // 2. Resume In-Progress Lesson
  for (const c of enrolledCourses) {
    if (!c.is_completed && c.last_lesson_title) {
      recs.push({
        type: 'resume_lesson',
        title: `Resume ${c.last_lesson_title}`,
        description: `Continue learning in ${c.course_name} right where you left off.`,
        reason: 'You recently touched this lesson. Keep your momentum going.',
        priority: 'high',
        target_type: 'course',
        target_id: c.course_id,
        course_id: c.course_id,
        course_name: c.course_name,
      });
      break; // Recommend top recent one
    }
  }

  // 3. Retry Failed Assessment (if retries allowed)
  for (const a of courseAssessments) {
    if (!a.is_passed && a.attempts_count > 0 && a.can_retry) {
      recs.push({
        type: 'retry_assessment',
        title: `Retake ${a.title}`,
        description: `Boost your score on this assessment (current best: ${a.highest_score}%).`,
        reason: 'You have attempts remaining and can improve your passing score.',
        priority: 'high',
        target_type: 'assessment',
        target_id: a.id,
        course_id: a.course_id,
        course_name: a.course_name,
      });
    }
  }

  // 4. Revise Identified Weak Topics
  for (const wt of weakTopics) {
    if (wt.accuracy_percentage < 50 && wt.total_questions_answered >= 2) {
      recs.push({
        type: 'revise_topic',
        title: `Review ${wt.topic_name}`,
        description: `Your accuracy in this topic is ${wt.accuracy_percentage}%. Reviewing key lessons will solidify your understanding.`,
        reason: 'Recommended for revision based on question performance.',
        priority: 'medium',
        target_type: 'topic',
        target_id: wt.module_id,
        course_id: wt.course_id,
        course_name: wt.course_name,
      });
    }
  }

  // 5. Complete Course Close to Finish Line
  for (const c of enrolledCourses) {
    if (!c.is_completed && c.progress_percentage >= 75) {
      recs.push({
        type: 'complete_course',
        title: `Finish ${c.course_name}`,
        description: `You are at ${c.progress_percentage}%! Complete the remaining ${c.remaining_lessons} lessons to finish the course.`,
        reason: 'Course is almost complete. Finish strong to earn your certificate.',
        priority: 'medium',
        target_type: 'course',
        target_id: c.course_id,
        course_id: c.course_id,
        course_name: c.course_name,
      });
    }
  }

  // 6. Continue Active Enrolled Course
  for (const c of enrolledCourses) {
    if (!c.is_completed && c.progress_percentage < 75) {
      recs.push({
        type: 'continue_course',
        title: `Continue ${c.course_name}`,
        description: `Advance your skills (${c.completed_lessons}/${c.total_lessons} lessons completed).`,
        reason: 'Keep progressing steadily through your curriculum.',
        priority: 'low',
        target_type: 'course',
        target_id: c.course_id,
        course_id: c.course_id,
        course_name: c.course_name,
      });
    }
  }

  // Deduplicate recommendations by type and target
  const seen = new Set();
  const deduped = [];
  for (const r of recs) {
    const key = `${r.type}_${r.target_type}_${r.target_id}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(r);
    }
  }

  return deduped;
}

/**
 * Generates concise, data-driven, constructive learning insights.
 * @param {object} context
 * @returns {Array<object>} insights list
 */
export function generateLearningInsights(context = {}) {
  const {
    enrolledCourses = [],
    overallProgress = 0,
    assessmentSummary = {},
    trend = {},
    streak = {},
    weakTopics = [],
  } = context;

  const insights = [];

  // 1. Completion & Progress Insights
  const completedCourses = enrolledCourses.filter((c) => c.is_completed);
  if (completedCourses.length > 0) {
    insights.push({
      category: 'achievement',
      title: 'Course Graduate',
      message: `You have successfully completed ${completedCourses.length} course${completedCourses.length > 1 ? 's' : ''}! Great job mastering the curriculum.`,
      actionable: false,
    });
  } else if (overallProgress > 0) {
    insights.push({
      category: 'progress',
      title: 'Steady Progress',
      message: `You have achieved ${overallProgress}% overall completion across your enrolled courses.`,
      actionable: true,
    });
  }

  // 2. Learning Habit & Consistency
  if (streak.current_streak_days >= 3) {
    insights.push({
      category: 'consistency',
      title: 'Awesome Learning Streak',
      message: `You are on a ${streak.current_streak_days}-day learning streak! Consistency is the key to deep retention.`,
      actionable: false,
    });
  } else if (streak.active_days_count > 0 && streak.current_streak_days === 0) {
    insights.push({
      category: 'consistency',
      title: 'Keep Up The Momentum',
      message: 'Jump back into a lesson today to restart your learning streak!',
      actionable: true,
    });
  }

  // 3. Assessment Performance & Trends
  if (trend.direction === 'improving') {
    insights.push({
      category: 'performance',
      title: 'Scores On The Rise',
      message: trend.explanation,
      actionable: false,
    });
  } else if (trend.direction === 'declining') {
    insights.push({
      category: 'performance',
      title: 'Review Recommended',
      message: trend.explanation,
      actionable: true,
    });
  } else if (assessmentSummary.total_attempts > 0 && assessmentSummary.pass_rate >= 80) {
    insights.push({
      category: 'performance',
      title: 'Strong Test Accuracy',
      message: `Your assessment pass rate is ${assessmentSummary.pass_rate}%, showing solid grasp of key topics.`,
      actionable: false,
    });
  }

  // 4. Topic Gap Notice
  const primaryWeakTopic = weakTopics.find((t) => t.accuracy_percentage < 50 && t.total_questions_answered >= 2);
  if (primaryWeakTopic) {
    insights.push({
      category: 'learning_gap',
      title: `Practice Opportunity: ${primaryWeakTopic.topic_name}`,
      message: `Your accuracy in ${primaryWeakTopic.topic_name} is ${primaryWeakTopic.accuracy_percentage}%. A quick review of this module's lessons will help.`,
      actionable: true,
    });
  }

  return insights;
}

// ---------------------------------------------------------------------------
// 1. Dashboard Overview Service
// ---------------------------------------------------------------------------

export async function getStudentDashboardAnalytics(userId) {
  // 1. Fetch courses with progress
  const courses = await repo.getStudentEnrollmentsWithProgress(userId);

  let totalAvailableLessons = 0;
  let totalCompletedLessons = 0;
  let activeCoursesCount = 0;
  let completedCoursesCount = 0;

  for (const c of courses) {
    totalAvailableLessons += c.total_lessons;
    totalCompletedLessons += c.completed_lessons;
    if (c.is_completed) {
      completedCoursesCount += 1;
    } else {
      activeCoursesCount += 1;
    }
  }

  const overallProgress =
    totalAvailableLessons > 0
      ? Math.min(100, Math.round((totalCompletedLessons / totalAvailableLessons) * 100))
      : 0;

  // 2. Fetch assessment performance
  const assessmentSummary = await repo.getStudentAssessmentPerformanceSummary(userId);

  // 3. Fetch activity dates & streaks
  const activityDates = await repo.getStudentLearningActivityDates(userId);
  const streaks = calculateActivityStreaks(activityDates);

  // 4. Fetch certificates
  const certificates = await repo.getStudentEarnedCertificates(userId);

  // 5. Milestones
  const milestones = evaluateStudentMilestones({
    lessonsCompleted: totalCompletedLessons,
    assessmentsAttempted: assessmentSummary.total_assessments_attempted,
    assessmentsPassed: assessmentSummary.assessments_passed,
    coursesCompleted: completedCoursesCount,
    streakDays: streaks.current_streak_days,
    certificatesEarned: certificates.length,
  });

  // 6. Recent activity (top 5)
  const activityLog = await repo.getStudentActivityLog(userId, { limit: 5 });

  // 7. Topic accuracy & recommendations
  const weakTopics = await repo.getStudentTopicAccuracyAnalysis(userId);
  const recommendations = generateRecommendations({
    enrolledCourses: courses,
    weakTopics,
    certificates,
  });

  // 8. Learning insights
  const insights = generateLearningInsights({
    enrolledCourses: courses,
    overallProgress,
    assessmentSummary,
    streak: streaks,
    weakTopics,
  });

  return {
    overview: {
      courses: {
        total_enrolled: courses.length,
        active_courses: activeCoursesCount,
        completed_courses: completedCoursesCount,
        overall_progress_percentage: overallProgress,
      },
      learning: {
        total_lessons_available: totalAvailableLessons,
        total_lessons_completed: totalCompletedLessons,
        completion_rate: overallProgress,
      },
      assessments: {
        total_attempted: assessmentSummary.total_assessments_attempted,
        total_passed: assessmentSummary.assessments_passed,
        average_score: assessmentSummary.average_score,
        pass_rate: assessmentSummary.pass_rate,
      },
      certificates: {
        certificates_earned: certificates.length,
        eligible_pending_claim: courses.filter((c) => c.is_completed && !c.has_certificate).length,
      },
      consistency: {
        current_streak_days: streaks.current_streak_days,
        longest_streak_days: streaks.longest_streak_days,
        active_learning_days: streaks.active_days_count,
      },
    },
    top_recommendations: recommendations.slice(0, 3),
    milestones_summary: {
      achieved_count: milestones.stats.achieved_count,
      total_milestones: milestones.stats.total_milestones,
      completion_percentage: milestones.stats.completion_percentage,
      next_milestone: milestones.in_progress[0] || milestones.upcoming[0] || null,
    },
    recent_activity: activityLog.items,
    learning_insights: insights.slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// 2. Course-Wise Analytics Service
// ---------------------------------------------------------------------------

export async function getStudentCoursesAnalytics(userId) {
  const courses = await repo.getStudentEnrollmentsWithProgress(userId);
  const courseWiseAssessments = await repo.getStudentCourseWiseAssessments(userId);

  return courses.map((c) => {
    const cAssessments = courseWiseAssessments.find((a) => a.course_id === c.course_id) || {
      total_assessments: 0,
      attempted_assessments: 0,
      passed_assessments: 0,
      average_score: 0.0,
    };

    return {
      course_id: c.course_id,
      course_name: c.course_name,
      slug: c.slug,
      thumbnail_url: c.thumbnail_url,
      level: c.level,
      enrollment_status: c.enrollment_status,
      enrolled_at: c.enrolled_at,
      completed_at: c.completed_at,
      access_expires_at: c.access_expires_at,
      progress_percentage: c.progress_percentage,
      total_lessons: c.total_lessons,
      completed_lessons: c.completed_lessons,
      remaining_lessons: c.remaining_lessons,
      is_completed: c.is_completed,
      last_activity_at: c.last_activity_at,
      last_lesson_title: c.last_lesson_title,
      assessments: {
        total_assessments: cAssessments.total_assessments,
        attempted_assessments: cAssessments.attempted_assessments,
        passed_assessments: cAssessments.passed_assessments,
        average_score: cAssessments.average_score,
      },
      certificate: {
        certificate_issued: c.has_certificate,
        certificate_number: c.certificate_number,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// 3. Single Course Detailed Analytics Service
// ---------------------------------------------------------------------------

export async function getStudentCourseDetailedAnalytics(userId, courseId) {
  // Authorization check
  const enrollment = await assertStudentCourseAccess(userId, courseId);

  // Curriculum breakdown
  const curr = await repo.getCourseCurriculumWithUserProgress(userId, courseId);

  const totalLessons = curr.total_lessons;
  const completedLessons = curr.completed_lessons;
  const remainingLessons = Math.max(0, totalLessons - completedLessons);
  const progressPercentage =
    totalLessons > 0 ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0;
  const isCompleted =
    enrollment.enrollment_status === 'completed' || (totalLessons > 0 && completedLessons >= totalLessons);

  // Assessment summary for this course
  const assessments = await repo.getCourseAssessmentsSummaryForStudent(userId, courseId);

  // Recent activity in this course
  const activityLog = await repo.getStudentActivityLog(userId, { courseId, limit: 10 });

  // Certificate eligibility from Phase 8 service
  let certificateEligibility = null;
  try {
    certificateEligibility = await evaluateCourseCompletionEligibility(userId, courseId);
  } catch {
    certificateEligibility = {
      is_course_completed: isCompleted,
      is_certificate_eligible: false,
      certificate_issued: Boolean(enrollment.certificate_number),
    };
  }

  // Recommended next action
  let nextAction = null;
  const inProgressLesson = curr.lessons.find((l) => l.status === 'in_progress');
  const firstUnstartedLesson = curr.lessons.find((l) => l.status === 'not_started');

  if (inProgressLesson) {
    nextAction = {
      type: 'resume_lesson',
      lesson_id: inProgressLesson.id,
      title: `Resume ${inProgressLesson.title}`,
      description: 'Continue where you left off in this lesson.',
    };
  } else if (firstUnstartedLesson) {
    nextAction = {
      type: 'start_lesson',
      lesson_id: firstUnstartedLesson.id,
      title: `Start ${firstUnstartedLesson.title}`,
      description: 'Begin the next lesson in the curriculum.',
    };
  } else if (isCompleted && certificateEligibility?.is_certificate_eligible && !certificateEligibility?.certificate_issued) {
    nextAction = {
      type: 'claim_certificate',
      title: 'Claim Your Certificate',
      description: 'All course requirements are met! Claim your certificate.',
    };
  }

  const completedLessonsList = curr.lessons.filter((l) => l.completed);
  const pendingLessonsList = curr.lessons.filter((l) => !l.completed);

  return {
    course: {
      id: Number(courseId),
      course_name: enrollment.course_name,
      slug: enrollment.course_slug,
      thumbnail_url: enrollment.thumbnail_url,
      level: enrollment.level,
      enrollment_status: enrollment.enrollment_status,
      enrolled_at: enrollment.enrolled_at,
      completed_at: enrollment.completed_at,
      access_expires_at: enrollment.access_expires_at,
      progress_percentage: progressPercentage,
      total_lessons: totalLessons,
      completed_lessons: completedLessons,
      remaining_lessons: remainingLessons,
      is_completed: isCompleted,
    },
    modules: curr.modules,
    lessons: curr.lessons,
    completed_lessons: completedLessonsList,
    pending_lessons: pendingLessonsList,
    assessments,
    recent_activity: activityLog.items,
    certificate_status: {
      is_eligible: Boolean(certificateEligibility?.is_certificate_eligible),
      certificate_issued: Boolean(certificateEligibility?.certificate_issued),
      certificate_number: certificateEligibility?.certificate_number || null,
      certificate_status: certificateEligibility?.certificate_status || null,
    },
    recommended_next_action: nextAction,
  };
}

// ---------------------------------------------------------------------------
// 4. Assessment Performance Analytics Service
// ---------------------------------------------------------------------------

export async function getStudentPerformanceAnalytics(userId, query = {}) {
  const courseId = query.courseId || null;

  if (courseId) {
    await assertStudentCourseAccess(userId, courseId);
  }

  const summary = await repo.getStudentAssessmentPerformanceSummary(userId, { courseId });
  const attemptHistory = await repo.getStudentAttemptHistory(userId, { courseId });
  const trend = calculatePerformanceTrend(attemptHistory);
  const courseWise = await repo.getStudentCourseWiseAssessments(userId);

  return {
    overview: summary,
    trend,
    course_wise_performance: courseWise,
    recent_attempts: [...attemptHistory].reverse().slice(0, 15),
  };
}

// ---------------------------------------------------------------------------
// 5. Weak Topics and Learning Gaps Service
// ---------------------------------------------------------------------------

export async function getStudentInsightsAnalytics(userId, query = {}) {
  const courseId = query.courseId || null;

  if (courseId) {
    await assertStudentCourseAccess(userId, courseId);
  }

  // Fetch topic accuracy breakdown
  const topicBreakdown = await repo.getStudentTopicAccuracyAnalysis(userId, courseId);

  // Filter weak topics: accuracy < 50% and questions answered >= 2 (or failed multiple attempts)
  const weakTopics = topicBreakdown
    .filter((t) => t.accuracy_percentage < 50.0 && t.total_questions_answered >= 2)
    .map((t) => ({
      module_id: t.module_id,
      topic_name: t.topic_name,
      course_id: t.course_id,
      course_name: t.course_name,
      questions_analyzed: t.total_questions_answered,
      correct_count: t.correct_answers,
      incorrect_count: t.incorrect_answers,
      accuracy_percentage: t.accuracy_percentage,
      recommendation: 'Recommended for revision',
      guidance: `Reviewing the lessons in "${t.topic_name}" will help reinforce concepts and improve future test scores.`,
    }));

  const strongTopics = topicBreakdown
    .filter((t) => t.accuracy_percentage >= 75.0 && t.total_questions_answered >= 2)
    .map((t) => ({
      module_id: t.module_id,
      topic_name: t.topic_name,
      course_id: t.course_id,
      course_name: t.course_name,
      accuracy_percentage: t.accuracy_percentage,
      status: 'Mastered',
    }));

  // Fetch contextual insights
  const enrolledCourses = await repo.getStudentEnrollmentsWithProgress(userId);
  const assessmentSummary = await repo.getStudentAssessmentPerformanceSummary(userId, { courseId });
  const attemptHistory = await repo.getStudentAttemptHistory(userId, { courseId });
  const trend = calculatePerformanceTrend(attemptHistory);
  const activityDates = await repo.getStudentLearningActivityDates(userId);
  const streak = calculateActivityStreaks(activityDates);

  const insights = generateLearningInsights({
    enrolledCourses,
    overallProgress: enrolledCourses.length > 0 ? enrolledCourses[0].progress_percentage : 0,
    assessmentSummary,
    trend,
    streak,
    weakTopics: topicBreakdown,
  });

  return {
    weak_topics: weakTopics,
    mastered_topics: strongTopics,
    all_topics: topicBreakdown,
    learning_insights: insights,
  };
}

// ---------------------------------------------------------------------------
// 6. Learning Activity & Streaks Service
// ---------------------------------------------------------------------------

export async function getStudentActivityAnalytics(userId, query = {}) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(Math.max(1, Number(query.limit) || 10), 50);
  const courseId = query.courseId || null;

  if (courseId) {
    await assertStudentCourseAccess(userId, courseId);
  }

  const { items, total } = await repo.getStudentActivityLog(userId, { page, limit, courseId });
  const activityDates = await repo.getStudentLearningActivityDates(userId);
  const streaks = calculateActivityStreaks(activityDates);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.ceil(total / limit) || 1,
    },
    summary: {
      active_learning_days: streaks.active_days_count,
      current_streak_days: streaks.current_streak_days,
      longest_streak_days: streaks.longest_streak_days,
      total_logged_activities: total,
    },
  };
}

// ---------------------------------------------------------------------------
// 7. Milestones Service
// ---------------------------------------------------------------------------

export async function getStudentMilestonesAnalytics(userId) {
  const courses = await repo.getStudentEnrollmentsWithProgress(userId);
  const assessmentSummary = await repo.getStudentAssessmentPerformanceSummary(userId);
  const activityDates = await repo.getStudentLearningActivityDates(userId);
  const streaks = calculateActivityStreaks(activityDates);
  const certificates = await repo.getStudentEarnedCertificates(userId);

  let totalCompletedLessons = 0;
  let completedCoursesCount = 0;

  for (const c of courses) {
    totalCompletedLessons += c.completed_lessons;
    if (c.is_completed) {
      completedCoursesCount += 1;
    }
  }

  return evaluateStudentMilestones({
    lessonsCompleted: totalCompletedLessons,
    assessmentsAttempted: assessmentSummary.total_assessments_attempted,
    assessmentsPassed: assessmentSummary.assessments_passed,
    coursesCompleted: completedCoursesCount,
    streakDays: streaks.current_streak_days,
    certificatesEarned: certificates.length,
  });
}

// ---------------------------------------------------------------------------
// 8. Recommendations Service
// ---------------------------------------------------------------------------

export async function getStudentRecommendations(userId) {
  const courses = await repo.getStudentEnrollmentsWithProgress(userId);
  const weakTopics = await repo.getStudentTopicAccuracyAnalysis(userId);
  const certificates = await repo.getStudentEarnedCertificates(userId);

  return generateRecommendations({
    enrolledCourses: courses,
    weakTopics,
    certificates,
  });
}
