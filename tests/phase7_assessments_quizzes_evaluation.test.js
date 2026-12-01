import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  assessmentIdParamSchema,
  questionIdParamSchema,
  attemptIdParamSchema,
  courseIdParamSchema,
  attemptAndQuestionParamSchema,
  createQuestionSchema,
  updateQuestionSchema,
  createAssessmentSchema,
  updateAssessmentSchema,
  assignQuestionsSchema,
  reorderQuestionsSchema,
  saveAnswerSchema,
  submitAttemptSchema,
  manualEvaluateSchema,
  assessmentQuerySchema,
  questionQuerySchema,
  attemptQuerySchema,
} from '../src/modules/assessments/assessment.validation.js';
import {
  evaluateQuestionAnswer,
  sanitizeQuestionForStudent,
  createQuestion,
  getQuestions,
  getQuestionById,
  updateQuestion,
  archiveQuestion,
  createAssessment,
  getAssessments,
  getAssessmentById,
  updateAssessment,
  archiveAssessment,
  assignQuestionsToAssessment,
  removeQuestionFromAssessment,
  reorderAssessmentQuestions,
  getCourseAssessments,
  getAssessmentStudentDetails,
  startAssessmentAttempt,
  saveStudentAnswer,
  submitAssessmentAttempt,
  getAttemptResult,
  manuallyGradeAnswer,
  getStudentAssessmentsHistory,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/assessments/assessment.service.js';
import * as controller from '../src/modules/assessments/assessment.controller.js';

describe('Phase 7: Assessments, Quizzes, Tests & Learning Evaluation System Test Suite', () => {

  // Mock State Fixtures
  let mockEnrollments = {};
  let mockQuestions = [];
  let mockAssessments = [];
  let mockAssessmentQuestions = [];
  let mockAttempts = [];
  let mockStudentAnswers = [];
  let nextQuestionId = 100;
  let nextAssessmentId = 200;
  let nextAttemptId = 300;
  let nextAnswerId = 400;

  function resetMockState() {
    // Enrollments: User 10 active in Course 1, User 10 completed Course 2, User 10 cancelled Course 3
    // User 20 active in Course 1 only
    mockEnrollments = {
      '10:1': { id: 1, user_id: 10, course_id: 1, enrollment_status: 'active' },
      '10:2': { id: 2, user_id: 10, course_id: 2, enrollment_status: 'completed' },
      '10:3': { id: 3, user_id: 10, course_id: 3, enrollment_status: 'cancelled' },
      '20:1': { id: 4, user_id: 20, course_id: 1, enrollment_status: 'active' },
    };

    // Preloaded Questions
    mockQuestions = [
      {
        id: 1,
        course_id: 1,
        module_id: null,
        question_text: 'What is the typeof null in JavaScript?',
        question_type: 'single_choice',
        options: [
          { id: 'opt_1', text: 'object' },
          { id: 'opt_2', text: 'null' },
          { id: 'opt_3', text: 'undefined' },
        ],
        correct_answer: 'opt_1',
        marks: 2.00,
        explanation: 'In JavaScript, typeof null returns "object" due to a legacy bug preserved for backward compatibility.',
        difficulty: 'easy',
        status: 'active',
        created_by: 1,
      },
      {
        id: 2,
        course_id: 1,
        module_id: null,
        question_text: 'JavaScript is a statically typed language.',
        question_type: 'true_false',
        options: [
          { id: 'true', text: 'True' },
          { id: 'false', text: 'False' },
        ],
        correct_answer: false,
        marks: 1.00,
        explanation: 'JavaScript is dynamically typed; types are associated with values rather than variables.',
        difficulty: 'easy',
        status: 'active',
        created_by: 1,
      },
      {
        id: 3,
        course_id: 1,
        module_id: null,
        question_text: 'Which of the following are valid primitive types in JavaScript?',
        question_type: 'multiple_select',
        options: [
          { id: 'opt_a', text: 'string' },
          { id: 'opt_b', text: 'boolean' },
          { id: 'opt_c', text: 'symbol' },
          { id: 'opt_d', text: 'function' },
        ],
        correct_answer: ['opt_a', 'opt_b', 'opt_c'],
        marks: 3.00,
        explanation: 'Primitives in JS include string, number, bigint, boolean, undefined, symbol, and null. Function is an object.',
        difficulty: 'medium',
        status: 'active',
        created_by: 1,
      },
      {
        id: 4,
        course_id: 1,
        module_id: null,
        question_text: 'What keyword is used to declare a block-scoped variable in modern JS?',
        question_type: 'short_answer',
        options: null,
        correct_answer: 'let',
        marks: 2.00,
        explanation: 'The let and const keywords declare block-scoped variables in ES6+.',
        difficulty: 'medium',
        status: 'active',
        created_by: 1,
      },
      {
        id: 5,
        course_id: 1,
        module_id: null,
        question_text: 'Describe the event loop in Node.js.',
        question_type: 'short_answer',
        options: null,
        correct_answer: 'event loop offloads operations',
        marks: 5.00,
        explanation: 'Node.js event loop handles asynchronous non-blocking I/O operations through phases like timers, poll, and check.',
        difficulty: 'hard',
        status: 'active',
        created_by: 1,
      },
    ];

    // Preloaded Assessment
    mockAssessments = [
      {
        id: 10,
        course_id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        module_id: null,
        lesson_id: null,
        title: 'JavaScript Fundamentals Quiz',
        description: 'Test your understanding of JS primitives and runtime behavior.',
        assessment_type: 'quiz',
        time_limit_minutes: 15,
        passing_percentage: 60.00,
        max_attempts: 3,
        is_randomized: false,
        questions_count: 3,
        total_marks: 6.00,
        show_results_immediately: true,
        show_correct_answers: true,
        show_explanations: true,
        status: 'published',
        created_by: 1,
      },
      {
        id: 11,
        course_id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        module_id: null,
        lesson_id: null,
        title: 'Draft Final Exam',
        description: 'Comprehensive course final exam in draft status.',
        assessment_type: 'final_assessment',
        time_limit_minutes: 60,
        passing_percentage: 75.00,
        max_attempts: 1,
        is_randomized: true,
        questions_count: 0,
        total_marks: 0.00,
        show_results_immediately: false,
        show_correct_answers: false,
        show_explanations: false,
        status: 'draft',
        created_by: 1,
      },
      {
        id: 12,
        course_id: 1,
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        module_id: null,
        lesson_id: null,
        title: 'Archived Midterm Test',
        description: 'Old midterm test.',
        assessment_type: 'module_test',
        time_limit_minutes: 30,
        passing_percentage: 50.00,
        max_attempts: 2,
        is_randomized: false,
        questions_count: 0,
        total_marks: 0.00,
        show_results_immediately: true,
        show_correct_answers: true,
        show_explanations: true,
        status: 'archived',
        created_by: 1,
      },
    ];

    // Assigned Assessment Questions (Assessment 10 has questions 1, 2, 3)
    mockAssessmentQuestions = [
      { assessment_id: 10, question_id: 1, display_order: 1, marks: 2.00 },
      { assessment_id: 10, question_id: 2, display_order: 2, marks: 1.00 },
      { assessment_id: 10, question_id: 3, display_order: 3, marks: 3.00 },
    ];

    mockAttempts = [];
    mockStudentAnswers = [];
    nextQuestionId = 100;
    nextAssessmentId = 200;
    nextAttemptId = 300;
    nextAnswerId = 400;
  }

  // Create Mock Repository
  const mockRepo = {
    checkUserEnrollment: async (userId, courseId) => {
      return mockEnrollments[`${userId}:${courseId}`] || null;
    },

    createAssessment: async (data) => {
      const id = nextAssessmentId++;
      const item = {
        id,
        course_id: data.course_id,
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        module_id: data.module_id || null,
        lesson_id: data.lesson_id || null,
        title: data.title,
        description: data.description || null,
        assessment_type: data.assessment_type || 'quiz',
        time_limit_minutes: data.time_limit_minutes ?? null,
        passing_percentage: data.passing_percentage ?? 50.00,
        max_attempts: data.max_attempts ?? null,
        is_randomized: !!data.is_randomized,
        questions_count: 0,
        total_marks: 0.00,
        show_results_immediately: data.show_results_immediately !== false,
        show_correct_answers: data.show_correct_answers !== false,
        show_explanations: data.show_explanations !== false,
        status: data.status || 'draft',
        created_by: data.created_by || null,
        created_at: new Date().toISOString(),
      };
      mockAssessments.push(item);
      return item;
    },

    findAssessmentById: async (id) => {
      return mockAssessments.find(a => a.id === Number(id)) || null;
    },

    findAssessments: async (filters = {}) => {
      let filtered = [...mockAssessments];
      if (filters.course_id) filtered = filtered.filter(a => a.course_id === Number(filters.course_id));
      if (filters.status) filtered = filtered.filter(a => a.status === filters.status);
      if (filters.assessment_type) filtered = filtered.filter(a => a.assessment_type === filters.assessment_type);
      return {
        items: filtered,
        total: filtered.length,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 20,
      };
    },

    updateAssessment: async (id, data) => {
      const ass = mockAssessments.find(a => a.id === Number(id));
      if (ass) {
        Object.assign(ass, data);
      }
      return ass || null;
    },

    updateAssessmentStats: async (id) => {
      const ass = mockAssessments.find(a => a.id === Number(id));
      if (ass) {
        const assigned = mockAssessmentQuestions.filter(aq => aq.assessment_id === Number(id));
        ass.questions_count = assigned.length;
        ass.total_marks = assigned.reduce((sum, aq) => {
          const q = mockQuestions.find(x => x.id === aq.question_id);
          return sum + Number(aq.marks !== null && aq.marks !== undefined ? aq.marks : (q ? q.marks : 0));
        }, 0);
      }
      return ass;
    },

    archiveAssessment: async (id) => {
      const ass = mockAssessments.find(a => a.id === Number(id));
      if (ass) ass.status = 'archived';
      return ass;
    },

    createQuestion: async (data) => {
      const id = nextQuestionId++;
      const item = {
        id,
        course_id: data.course_id || null,
        module_id: data.module_id || null,
        question_text: data.question_text,
        question_type: data.question_type,
        options: data.options || null,
        correct_answer: data.correct_answer,
        marks: data.marks !== undefined ? Number(data.marks) : 1.00,
        explanation: data.explanation || null,
        difficulty: data.difficulty || 'medium',
        status: data.status || 'active',
        created_by: data.created_by || null,
        created_at: new Date().toISOString(),
      };
      mockQuestions.push(item);
      return item;
    },

    findQuestionById: async (id) => {
      return mockQuestions.find(q => q.id === Number(id)) || null;
    },

    findQuestions: async (filters = {}) => {
      let filtered = [...mockQuestions];
      if (filters.course_id) filtered = filtered.filter(q => q.course_id === Number(filters.course_id));
      if (filters.question_type) filtered = filtered.filter(q => q.question_type === filters.question_type);
      if (filters.difficulty) filtered = filtered.filter(q => q.difficulty === filters.difficulty);
      if (filters.status) filtered = filtered.filter(q => q.status === filters.status);
      if (filters.search) {
        const s = filters.search.toLowerCase();
        filtered = filtered.filter(q => q.question_text.toLowerCase().includes(s));
      }
      return {
        items: filtered,
        total: filtered.length,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 50,
      };
    },

    updateQuestion: async (id, data) => {
      const q = mockQuestions.find(x => x.id === Number(id));
      if (q) Object.assign(q, data);
      return q || null;
    },

    archiveQuestion: async (id) => {
      const q = mockQuestions.find(x => x.id === Number(id));
      if (q) q.status = 'archived';
      return q;
    },

    assignQuestionsToAssessment: async (assessmentId, questionsList) => {
      for (const item of questionsList) {
        const existingIdx = mockAssessmentQuestions.findIndex(
          aq => aq.assessment_id === Number(assessmentId) && aq.question_id === Number(item.question_id)
        );
        const record = {
          assessment_id: Number(assessmentId),
          question_id: Number(item.question_id),
          display_order: item.display_order ? Number(item.display_order) : 1,
          marks: item.marks !== undefined && item.marks !== null ? Number(item.marks) : null,
        };
        if (existingIdx >= 0) {
          mockAssessmentQuestions[existingIdx] = record;
        } else {
          mockAssessmentQuestions.push(record);
        }
      }
      await mockRepo.updateAssessmentStats(assessmentId);
      return mockRepo.getAssessmentQuestions(assessmentId);
    },

    removeQuestionFromAssessment: async (assessmentId, questionId) => {
      mockAssessmentQuestions = mockAssessmentQuestions.filter(
        aq => !(aq.assessment_id === Number(assessmentId) && aq.question_id === Number(questionId))
      );
      await mockRepo.updateAssessmentStats(assessmentId);
      return true;
    },

    getAssessmentQuestions: async (assessmentId, options = {}) => {
      const links = mockAssessmentQuestions.filter(aq => aq.assessment_id === Number(assessmentId));
      links.sort((a, b) => a.display_order - b.display_order);
      const items = [];
      for (const link of links) {
        const q = mockQuestions.find(x => x.id === link.question_id && x.status === 'active');
        if (q) {
          items.push({
            question_id: q.id,
            course_id: q.course_id,
            module_id: q.module_id,
            question_text: q.question_text,
            question_type: q.question_type,
            options: q.options,
            correct_answer: q.correct_answer,
            explanation: q.explanation,
            difficulty: q.difficulty,
            status: q.status,
            marks: link.marks !== null && link.marks !== undefined ? Number(link.marks) : Number(q.marks),
            display_order: link.display_order,
          });
        }
      }
      return items;
    },

    reorderAssessmentQuestions: async (assessmentId, orderList) => {
      for (const ord of orderList) {
        const aq = mockAssessmentQuestions.find(
          x => x.assessment_id === Number(assessmentId) && x.question_id === Number(ord.question_id)
        );
        if (aq) aq.display_order = Number(ord.display_order);
      }
      return mockRepo.getAssessmentQuestions(assessmentId);
    },

    findActiveAttempt: async (userId, assessmentId) => {
      return mockAttempts.find(
        att => att.user_id === Number(userId) && att.assessment_id === Number(assessmentId) && att.status === 'in_progress'
      ) || null;
    },

    countUserAttempts: async (userId, assessmentId) => {
      return mockAttempts.filter(
        att => att.user_id === Number(userId) && att.assessment_id === Number(assessmentId) && att.status !== 'abandoned'
      ).length;
    },

    createAttempt: async (data) => {
      const id = nextAttemptId++;
      const item = {
        id,
        assessment_id: Number(data.assessment_id),
        user_id: Number(data.user_id),
        attempt_number: Number(data.attempt_number) || 1,
        status: data.status || 'in_progress',
        started_at: data.started_at,
        expires_at: data.expires_at || null,
        submitted_at: null,
        total_marks: Number(data.total_marks) || 0.00,
        passing_marks: Number(data.passing_marks) || 0.00,
        score_obtained: 0.00,
        percentage: 0.00,
        is_passed: false,
        created_at: new Date().toISOString(),
      };
      mockAttempts.push(item);
      return mockRepo.findAttemptById(id);
    },

    findAttemptById: async (attemptId) => {
      const att = mockAttempts.find(a => a.id === Number(attemptId));
      if (!att) return null;
      const ass = mockAssessments.find(a => a.id === att.assessment_id);
      return {
        ...att,
        assessment_title: ass?.title || 'Assessment',
        assessment_type: ass?.assessment_type || 'quiz',
        time_limit_minutes: ass?.time_limit_minutes || null,
        passing_percentage: ass?.passing_percentage || 50.00,
        show_results_immediately: ass?.show_results_immediately !== false,
        show_correct_answers: ass?.show_correct_answers !== false,
        show_explanations: ass?.show_explanations !== false,
        course_id: ass?.course_id || 1,
        course_name: ass?.course_name || 'Course Name',
        course_slug: ass?.course_slug || 'course-slug',
      };
    },

    updateAttemptStatus: async (attemptId, updateData) => {
      const att = mockAttempts.find(a => a.id === Number(attemptId));
      if (att) Object.assign(att, updateData);
      return mockRepo.findAttemptById(attemptId);
    },

    findUserAttempts: async (userId, filters = {}) => {
      let filtered = mockAttempts.filter(a => a.user_id === Number(userId));
      if (filters.assessment_id) filtered = filtered.filter(a => a.assessment_id === Number(filters.assessment_id));
      if (filters.status) filtered = filtered.filter(a => a.status === filters.status);
      const items = filtered.map(att => {
        const ass = mockAssessments.find(a => a.id === att.assessment_id);
        return {
          ...att,
          assessment_title: ass?.title || 'Assessment',
          assessment_type: ass?.assessment_type || 'quiz',
          time_limit_minutes: ass?.time_limit_minutes || null,
          passing_percentage: ass?.passing_percentage || 50.00,
          course_id: ass?.course_id || 1,
          course_name: ass?.course_name || 'Course Name',
          course_slug: ass?.course_slug || 'course-slug',
        };
      });
      return {
        items,
        total: items.length,
        page: Number(filters.page) || 1,
        limit: Number(filters.limit) || 20,
      };
    },

    saveStudentAnswer: async (attemptId, questionId, studentAnswer) => {
      const existingIdx = mockStudentAnswers.findIndex(
        sa => sa.attempt_id === Number(attemptId) && sa.question_id === Number(questionId)
      );
      if (existingIdx >= 0) {
        mockStudentAnswers[existingIdx].student_answer = studentAnswer;
      } else {
        mockStudentAnswers.push({
          id: nextAnswerId++,
          attempt_id: Number(attemptId),
          question_id: Number(questionId),
          student_answer: studentAnswer,
          is_evaluated: false,
          is_correct: null,
          marks_awarded: 0.00,
          instructor_feedback: null,
          evaluated_by: null,
          evaluated_at: null,
        });
      }
      return true;
    },

    getAttemptAnswers: async (attemptId) => {
      const answers = mockStudentAnswers.filter(sa => sa.attempt_id === Number(attemptId));
      return answers.map(sa => {
        const q = mockQuestions.find(x => x.id === sa.question_id);
        const aq = mockAssessmentQuestions.find(x => x.question_id === sa.question_id);
        return {
          ...sa,
          question_text: q?.question_text,
          question_type: q?.question_type,
          options: q?.options,
          correct_answer: q?.correct_answer,
          explanation: q?.explanation,
          question_marks: aq?.marks !== null && aq?.marks !== undefined ? Number(aq.marks) : Number(q?.marks || 1),
        };
      });
    },

    recordAnswerEvaluation: async (attemptId, questionId, evalData) => {
      const sa = mockStudentAnswers.find(
        x => x.attempt_id === Number(attemptId) && x.question_id === Number(questionId)
      );
      if (sa) {
        Object.assign(sa, evalData);
      } else {
        mockStudentAnswers.push({
          id: nextAnswerId++,
          attempt_id: Number(attemptId),
          question_id: Number(questionId),
          student_answer: null,
          ...evalData,
        });
      }
      return true;
    },
  };

  beforeEach(() => {
    resetMockState();
    _setActiveRepo(mockRepo);
  });

  afterEach(() => {
    _resetRepo();
  });

  // -------------------------------------------------------------------------
  // 1. Zod Validation Schemas
  // -------------------------------------------------------------------------
  describe('1. Zod Validation Schemas (assessment.validation.js)', () => {

    it('1.1 assessmentIdParamSchema & questionIdParamSchema validate positive integer IDs', () => {
      assert.equal(assessmentIdParamSchema.parse({ assessmentId: '12' }).assessmentId, 12);
      assert.throws(() => assessmentIdParamSchema.parse({ assessmentId: '-5' }));
      assert.throws(() => assessmentIdParamSchema.parse({ assessmentId: 'abc' }));

      assert.equal(questionIdParamSchema.parse({ questionId: '45' }).questionId, 45);
      assert.throws(() => questionIdParamSchema.parse({ questionId: '0' }));
    });

    it('1.2 createQuestionSchema: validates single_choice and requires matching correct_answer option', () => {
      const validPayload = {
        course_id: 1,
        question_text: 'What does CSS stand for?',
        question_type: 'single_choice',
        options: [
          { id: 'opt_1', text: 'Cascading Style Sheets' },
          { id: 'opt_2', text: 'Computer Style Syntax' },
        ],
        correct_answer: 'opt_1',
        marks: 2.0,
      };
      const parsed = createQuestionSchema.parse(validPayload);
      assert.equal(parsed.question_type, 'single_choice');
      assert.equal(parsed.correct_answer, 'opt_1');

      // Invalid: correct_answer not in options
      assert.throws(() => {
        createQuestionSchema.parse({
          ...validPayload,
          correct_answer: 'opt_999',
        });
      });

      // Invalid: less than 2 options
      assert.throws(() => {
        createQuestionSchema.parse({
          ...validPayload,
          options: [{ id: 'opt_1', text: 'Only one' }],
        });
      });
    });

    it('1.3 createQuestionSchema: validates multiple_select with array of option IDs', () => {
      const validPayload = {
        course_id: 1,
        question_text: 'Select the HTTP verbs',
        question_type: 'multiple_select',
        options: [
          { id: 'get', text: 'GET' },
          { id: 'post', text: 'POST' },
          { id: 'jump', text: 'JUMP' },
        ],
        correct_answer: ['get', 'post'],
        marks: 2.0,
      };
      const parsed = createQuestionSchema.parse(validPayload);
      assert.deepEqual(parsed.correct_answer, ['get', 'post']);

      // Invalid: non-existent option ID in array
      assert.throws(() => {
        createQuestionSchema.parse({
          ...validPayload,
          correct_answer: ['get', 'nonexistent'],
        });
      });
    });

    it('1.4 createQuestionSchema: validates true_false questions', () => {
      const valid = createQuestionSchema.parse({
        question_text: 'Node.js is single threaded for JS execution.',
        question_type: 'true_false',
        correct_answer: true,
      });
      assert.equal(valid.correct_answer, true);

      assert.throws(() => {
        createQuestionSchema.parse({
          question_text: 'Invalid boolean question',
          question_type: 'true_false',
          correct_answer: 'maybe',
        });
      });
    });

    it('1.5 createAssessmentSchema: validates configuration defaults and boundary values', () => {
      const valid = createAssessmentSchema.parse({
        course_id: 1,
        title: 'Midterm Assessment',
        assessment_type: 'module_test',
        time_limit_minutes: 45,
        passing_percentage: 65,
        max_attempts: 2,
      });
      assert.equal(valid.title, 'Midterm Assessment');
      assert.equal(valid.passing_percentage, 65);
      assert.equal(valid.max_attempts, 2);
      assert.equal(valid.status, 'draft'); // default

      // Rejects passing percentage > 100
      assert.throws(() => {
        createAssessmentSchema.parse({
          course_id: 1,
          title: 'Too hard exam',
          passing_percentage: 150,
        });
      });
    });

    it('1.6 assignQuestionsSchema: validates array of question ids and display orders', () => {
      const valid = assignQuestionsSchema.parse({
        questions: [
          { question_id: 1, display_order: 1, marks: 2 },
          { question_id: 2, display_order: 2, marks: 3 },
        ],
      });
      assert.equal(valid.questions.length, 2);

      // Rejects empty question list
      assert.throws(() => assignQuestionsSchema.parse({ questions: [] }));
    });
  });

  // -------------------------------------------------------------------------
  // 2. Question Bank Operations & Filtering
  // -------------------------------------------------------------------------
  describe('2. Question Bank Operations & Difficulty Filtering', () => {

    it('2.1 creates question in question bank with author user id', async () => {
      const q = await createQuestion(
        {
          course_id: 1,
          question_text: 'What is the closure in JavaScript?',
          question_type: 'short_answer',
          correct_answer: 'function bundled with its lexical environment',
          marks: 3.0,
          difficulty: 'hard',
        },
        99 // instructor ID
      );

      assert.ok(q.id);
      assert.equal(q.created_by, 99);
      assert.equal(q.marks, 3.0);
      assert.equal(q.difficulty, 'hard');
    });

    it('2.2 queries questions by difficulty, type, and search keyword', async () => {
      const easyQuestions = await getQuestions({ difficulty: 'easy' });
      assert.equal(easyQuestions.items.length, 2);

      const searchResult = await getQuestions({ search: 'typeof null' });
      assert.equal(searchResult.items.length, 1);
      assert.equal(searchResult.items[0].id, 1);
    });

    it('2.3 updates question content and marks', async () => {
      const updated = await updateQuestion(1, {
        marks: 4.0,
        difficulty: 'medium',
      });
      assert.equal(updated.marks, 4.0);
      assert.equal(updated.difficulty, 'medium');
    });

    it('2.4 archives question safely without deleting history', async () => {
      const archived = await archiveQuestion(2);
      assert.equal(archived.status, 'archived');

      // Verifies it is flagged as archived
      const retrieved = await getQuestionById(2);
      assert.equal(retrieved.status, 'archived');
    });
  });

  // -------------------------------------------------------------------------
  // 3. Assessment Configuration & Question Association
  // -------------------------------------------------------------------------
  describe('3. Assessment Configuration & Question Association', () => {

    it('3.1 creates new assessment with initial 0 questions count and 0 marks', async () => {
      const ass = await createAssessment(
        {
          course_id: 1,
          title: 'React Components Quiz',
          assessment_type: 'quiz',
          time_limit_minutes: 20,
          passing_percentage: 70,
        },
        10
      );

      assert.ok(ass.id);
      assert.equal(ass.title, 'React Components Quiz');
      assert.equal(ass.questions_count, 0);
      assert.equal(ass.total_marks, 0);
      assert.equal(ass.status, 'draft');
    });

    it('3.2 assigns questions to assessment and dynamically calculates total marks', async () => {
      const ass = await createAssessment(
        { course_id: 1, title: 'Calculated Quiz' },
        10
      );

      // Assign Question 1 (marks 2.0) and Question 2 (marks 1.0)
      await assignQuestionsToAssessment(ass.id, [
        { question_id: 1, display_order: 1 },
        { question_id: 2, display_order: 2, marks: 5.0 }, // Overrides question 2 marks to 5.0
      ]);

      const fetched = await getAssessmentById(ass.id, 'admin');
      assert.equal(fetched.questions_count, 2);
      assert.equal(fetched.total_marks, 7.0); // 2.0 + 5.0
    });

    it('3.3 reorders assessment questions display order', async () => {
      const reordered = await reorderAssessmentQuestions(10, [
        { question_id: 1, display_order: 2 },
        { question_id: 2, display_order: 1 },
      ]);

      assert.equal(reordered[0].question_id, 2);
      assert.equal(reordered[1].question_id, 1);
    });

    it('3.4 removes question from assessment and updates totals', async () => {
      await removeQuestionFromAssessment(10, 1);
      const ass = await getAssessmentById(10, 'admin');
      assert.equal(ass.questions_count, 2);
      assert.equal(ass.total_marks, 4.0); // was 6.0 - 2.0 = 4.0
    });

    it('3.5 updates assessment settings and status', async () => {
      const updated = await updateAssessment(10, {
        title: 'Updated JS Mastery Quiz',
        passing_percentage: 65.0,
      });
      assert.equal(updated.title, 'Updated JS Mastery Quiz');
      assert.equal(updated.passing_percentage, 65.0);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Student Enrollment Access Control & Discovery
  // -------------------------------------------------------------------------
  describe('4. Student Enrollment Access Control & Discovery', () => {

    it('4.1 active enrolled student can discover published course assessments', async () => {
      const list = await getCourseAssessments(1, 10); // User 10 enrolled in Course 1
      assert.ok(Array.isArray(list));
      assert.equal(list.length, 1); // Assessment 10 is published; 11 is draft; 12 is archived
      assert.equal(list[0].id, 10);
      assert.equal(list[0].can_attempt, true);
    });

    it('4.2 completed enrolled student can access assessment for review', async () => {
      // Create published assessment in Course 2
      const assCourse2 = await createAssessment(
        { course_id: 2, title: 'Python Exit Exam', status: 'published' },
        1
      );
      const list = await getCourseAssessments(2, 10); // User 10 completed Course 2
      assert.equal(list.length, 1);
      assert.equal(list[0].id, assCourse2.id);
    });

    it('4.3 non-enrolled student is rejected with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await getCourseAssessments(999, 10); // User 10 NOT enrolled in Course 999
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /actively enrolled/);
          return true;
        }
      );
    });

    it('4.4 student with cancelled enrollment is rejected with 403 Forbidden', async () => {
      await assert.rejects(
        async () => {
          await getCourseAssessments(3, 10); // Course 3 enrollment is 'cancelled'
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('4.5 student querying draft assessment receives 404 Not Found', async () => {
      await assert.rejects(
        async () => {
          await getAssessmentStudentDetails(11, 10); // Assessment 11 is 'draft'
        },
        (err) => {
          assert.equal(err.statusCode, 404);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 5. Student Attempt Lifecycle & Question Sanitization (Privacy)
  // -------------------------------------------------------------------------
  describe('5. Student Attempt Lifecycle & Answer Privacy (Sanitization)', () => {

    it('5.1 startAssessmentAttempt initializes in_progress attempt and returns questions', async () => {
      const result = await startAssessmentAttempt(10, 10);

      assert.ok(result.attempt.id);
      assert.equal(result.attempt.status, 'in_progress');
      assert.equal(result.attempt.attempt_number, 1);
      assert.equal(result.attempt.is_resumed, false);
      assert.equal(result.questions.length, 3);
      assert.equal(result.attempt.total_marks, 6.00);
      assert.equal(result.attempt.passing_marks, 3.60); // 60% of 6.0
    });

    it('5.2 CRITICAL PRIVACY: questions delivered to student NEVER contain correct_answer or explanation', async () => {
      const result = await startAssessmentAttempt(10, 10);

      for (const q of result.questions) {
        assert.equal(q.correct_answer, undefined, 'Student payload must NEVER leak correct_answer');
        assert.equal(q.explanation, undefined, 'Student payload must NEVER leak explanation before submission');
        assert.ok(q.question_text);
        assert.ok(q.question_type);
        assert.ok(q.marks);
      }
    });

    it('5.3 resuming an in-progress attempt returns the active attempt without incrementing attempt_number', async () => {
      // First call starts attempt
      const first = await startAssessmentAttempt(10, 10);
      assert.equal(first.attempt.attempt_number, 1);
      assert.equal(first.attempt.is_resumed, false);

      // Student calls start again (e.g. browser refresh)
      const second = await startAssessmentAttempt(10, 10);
      assert.equal(second.attempt.id, first.attempt.id);
      assert.equal(second.attempt.attempt_number, 1);
      assert.equal(second.attempt.is_resumed, true);
      assert.ok(second.attempt.remaining_seconds > 0);
    });

    it('5.4 enforces max_attempts and blocks student when attempt limit is exhausted', async () => {
      // Assessment 10 has max_attempts = 3
      // Simulate 3 completed attempts for User 20
      mockAttempts.push(
        { id: 101, assessment_id: 10, user_id: 20, attempt_number: 1, status: 'evaluated' },
        { id: 102, assessment_id: 10, user_id: 20, attempt_number: 2, status: 'evaluated' },
        { id: 103, assessment_id: 10, user_id: 20, attempt_number: 3, status: 'evaluated' }
      );

      await assert.rejects(
        async () => {
          await startAssessmentAttempt(10, 20);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Maximum attempt limit reached/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 6. In-Progress Answer Saving & Server-Side Expiration
  // -------------------------------------------------------------------------
  describe('6. In-Progress Answer Saving & Server-Side Expiration', () => {

    it('6.1 saves student answer in real-time during active attempt', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);

      const saveRes = await saveStudentAnswer(attempt.id, 1, 'opt_1', 10);
      assert.equal(saveRes.success, true);

      // Verify answer was persisted
      const answers = await mockRepo.getAttemptAnswers(attempt.id);
      assert.equal(answers.length, 1);
      assert.equal(answers[0].student_answer, 'opt_1');
    });

    it('6.2 rejects saving answer for another user\'s attempt with 403 Forbidden', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);

      await assert.rejects(
        async () => {
          await saveStudentAnswer(attempt.id, 1, 'opt_1', 20); // User 20 trying to save User 10's attempt
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /do not own this attempt/);
          return true;
        }
      );
    });

    it('6.3 rejects saving answer on an already submitted attempt', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);
      await submitAssessmentAttempt(attempt.id, 10);

      await assert.rejects(
        async () => {
          await saveStudentAnswer(attempt.id, 1, 'opt_1', 10);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Cannot save answer/);
          return true;
        }
      );
    });

    it('6.4 enforces server-side time expiration: marks attempt expired and rejects late answer', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);

      // Manually set expires_at in past (beyond 30s grace period)
      const pastDate = new Date(Date.now() - 60000); // 1 minute ago
      const attRecord = mockAttempts.find(a => a.id === attempt.id);
      attRecord.expires_at = pastDate;

      await assert.rejects(
        async () => {
          await saveStudentAnswer(attempt.id, 1, 'opt_1', 10);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /time limit expired/);
          return true;
        }
      );

      // Verify attempt status changed to 'expired'
      assert.equal(attRecord.status, 'expired');
    });
  });

  // -------------------------------------------------------------------------
  // 7. Auto-Evaluation Engine (All Question Types)
  // -------------------------------------------------------------------------
  describe('7. Submission & Auto-Evaluation Engine (Single Choice, True/False, Multiple Select, Short Answer)', () => {

    it('7.1 evaluates Single Choice: correct option awards full marks, wrong option awards 0', () => {
      const q = mockQuestions.find(x => x.id === 1); // marks: 2.0, correct: 'opt_1'

      const correctEval = evaluateQuestionAnswer(q, 'opt_1');
      assert.equal(correctEval.is_correct, true);
      assert.equal(correctEval.marks_awarded, 2.0);

      const wrongEval = evaluateQuestionAnswer(q, 'opt_2');
      assert.equal(wrongEval.is_correct, false);
      assert.equal(wrongEval.marks_awarded, 0.0);
    });

    it('7.2 evaluates True/False: supports boolean and string variations', () => {
      const q = mockQuestions.find(x => x.id === 2); // marks: 1.0, correct: false

      assert.equal(evaluateQuestionAnswer(q, false).is_correct, true);
      assert.equal(evaluateQuestionAnswer(q, 'false').is_correct, true);
      assert.equal(evaluateQuestionAnswer(q, true).is_correct, false);
    });

    it('7.3 evaluates Multiple Select: exact match awards full marks, partial or extra awards 0', () => {
      const q = mockQuestions.find(x => x.id === 3); // marks: 3.0, correct: ['opt_a', 'opt_b', 'opt_c']

      // Exact match (order independent)
      const exact = evaluateQuestionAnswer(q, ['opt_c', 'opt_a', 'opt_b']);
      assert.equal(exact.is_correct, true);
      assert.equal(exact.marks_awarded, 3.0);

      // Partial match (missing 'opt_c')
      const partial = evaluateQuestionAnswer(q, ['opt_a', 'opt_b']);
      assert.equal(partial.is_correct, false);
      assert.equal(partial.marks_awarded, 0.0);

      // Extra incorrect option selected ('opt_d')
      const extra = evaluateQuestionAnswer(q, ['opt_a', 'opt_b', 'opt_c', 'opt_d']);
      assert.equal(extra.is_correct, false);
      assert.equal(extra.marks_awarded, 0.0);
    });

    it('7.4 evaluates Short Answer: exact match auto-evaluates, subjective answer flags for manual grading', () => {
      const q = mockQuestions.find(x => x.id === 4); // marks: 2.0, correct: 'let'

      // Exact match with whitespace and casing tolerance
      const match = evaluateQuestionAnswer(q, '  LET  ');
      assert.equal(match.is_evaluated, true);
      assert.equal(match.is_correct, true);
      assert.equal(match.marks_awarded, 2.0);

      // Subjective question
      const qSubjective = mockQuestions.find(x => x.id === 5); // marks: 5.0
      const subjective = evaluateQuestionAnswer(qSubjective, 'It uses libuv threadpool for async operations.');
      assert.equal(subjective.is_evaluated, false); // Pending instructor review
      assert.equal(subjective.marks_awarded, 0.0);
    });

    it('7.5 full attempt submission: scores 100% and sets is_passed = true', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);

      // Submit all correct answers:
      // Q1: opt_1 (2 marks), Q2: false (1 mark), Q3: ['opt_a', 'opt_b', 'opt_c'] (3 marks)
      const result = await submitAssessmentAttempt(attempt.id, 10, [
        { question_id: 1, student_answer: 'opt_1' },
        { question_id: 2, student_answer: false },
        { question_id: 3, student_answer: ['opt_a', 'opt_b', 'opt_c'] },
      ]);

      assert.equal(result.attempt.status, 'evaluated');
      assert.equal(result.attempt.score_obtained, 6.00);
      assert.equal(result.attempt.percentage, 100.00);
      assert.equal(result.attempt.is_passed, true);
      assert.equal(result.performance.correct_answers_count, 3);
      assert.equal(result.performance.incorrect_answers_count, 0);
      assert.equal(result.performance.unanswered_count, 0);
    });

    it('7.6 full attempt submission with failing score: sets is_passed = false', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);

      // Q1: opt_2 (wrong), Q2: false (correct 1 mark), Q3: unanswered (0 mark)
      const result = await submitAssessmentAttempt(attempt.id, 10, [
        { question_id: 1, student_answer: 'opt_2' },
        { question_id: 2, student_answer: false },
      ]);

      assert.equal(result.attempt.status, 'evaluated');
      assert.equal(result.attempt.score_obtained, 1.00);
      assert.equal(result.attempt.percentage, 16.67);
      assert.equal(result.attempt.is_passed, false); // passing threshold is 60%
      assert.equal(result.performance.correct_answers_count, 1);
      assert.equal(result.performance.incorrect_answers_count, 1);
      assert.equal(result.performance.unanswered_count, 1);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Results & Privacy Visibility Toggles
  // -------------------------------------------------------------------------
  describe('8. Results & Privacy Visibility Toggles', () => {

    it('8.1 when show_correct_answers = false, correct answers are hidden from student review', async () => {
      // Create assessment with show_correct_answers = false
      const ass = await createAssessment(
        {
          course_id: 1,
          title: 'Blind Assessment',
          show_results_immediately: true,
          show_correct_answers: false,
          show_explanations: false,
          status: 'published',
        },
        1
      );
      await assignQuestionsToAssessment(ass.id, [{ question_id: 1, display_order: 1 }]);

      const { attempt } = await startAssessmentAttempt(ass.id, 10);
      await submitAssessmentAttempt(attempt.id, 10, [{ question_id: 1, student_answer: 'opt_2' }]);

      const studentReview = await getAttemptResult(attempt.id, 10, 'student');
      assert.equal(studentReview.questions[0].correct_answer, undefined);
      assert.equal(studentReview.questions[0].explanation, undefined);
      assert.equal(studentReview.attempt.score_obtained, 0);

      // Instructor review still sees all correct answers and explanations
      const adminReview = await getAttemptResult(attempt.id, 99, 'instructor');
      assert.equal(adminReview.questions[0].correct_answer, 'opt_1');
      assert.ok(adminReview.questions[0].explanation);
    });

    it('8.2 when show_results_immediately = false, student score and percentage are masked', async () => {
      const ass = await createAssessment(
        {
          course_id: 1,
          title: 'Proctored Final Exam',
          show_results_immediately: false,
          status: 'published',
        },
        1
      );
      await assignQuestionsToAssessment(ass.id, [{ question_id: 1, display_order: 1 }]);

      const { attempt } = await startAssessmentAttempt(ass.id, 10);
      await submitAssessmentAttempt(attempt.id, 10, [{ question_id: 1, student_answer: 'opt_1' }]);

      const studentReview = await getAttemptResult(attempt.id, 10, 'student');
      assert.equal(studentReview.attempt.score_obtained, null);
      assert.equal(studentReview.attempt.percentage, null);
      assert.equal(studentReview.attempt.is_passed, null);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Instructor Manual Evaluation & Bounds
  // -------------------------------------------------------------------------
  describe('9. Instructor Manual Evaluation & Grading Bounds', () => {

    it('9.1 instructor manually grades subjective short answer and recalculates totals', async () => {
      const ass = await createAssessment(
        { course_id: 1, title: 'Essay Test', status: 'published', passing_percentage: 50 },
        1
      );
      await assignQuestionsToAssessment(ass.id, [{ question_id: 5, display_order: 1 }]); // Q5 marks: 5.0

      const { attempt } = await startAssessmentAttempt(ass.id, 10);
      await submitAssessmentAttempt(attempt.id, 10, [
        { question_id: 5, student_answer: 'Event loop processes microtasks and macrotasks.' },
      ]);

      // Manually grade with 4.5 marks out of 5
      const graded = await manuallyGradeAnswer(
        attempt.id,
        5,
        {
          marks_awarded: 4.5,
          instructor_feedback: 'Well explained, good mention of microtasks.',
          is_correct: true,
        },
        99 // instructor ID
      );

      assert.equal(graded.attempt.status, 'evaluated');
      assert.equal(graded.attempt.score_obtained, 4.5);
      assert.equal(graded.attempt.percentage, 90.0);
      assert.equal(graded.attempt.is_passed, true);
      assert.equal(graded.questions[0].instructor_feedback, 'Well explained, good mention of microtasks.');
    });

    it('9.2 rejects instructor grading with negative marks or exceeding max marks', async () => {
      const ass = await createAssessment(
        { course_id: 1, title: 'Essay Test', status: 'published' },
        1
      );
      await assignQuestionsToAssessment(ass.id, [{ question_id: 5, display_order: 1 }]); // max marks = 5.0

      const { attempt } = await startAssessmentAttempt(ass.id, 10);
      await submitAssessmentAttempt(attempt.id, 10);

      // Rejects negative marks
      await assert.rejects(
        async () => {
          await manuallyGradeAnswer(attempt.id, 5, { marks_awarded: -1 }, 99);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          return true;
        }
      );

      // Rejects marks exceeding max marks (e.g. 10 > 5.0)
      await assert.rejects(
        async () => {
          await manuallyGradeAnswer(attempt.id, 5, { marks_awarded: 10 }, 99);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /maximum question marks/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 10. Student Assessment History, Statistics & User Isolation
  // -------------------------------------------------------------------------
  describe('10. Student Assessment History, Statistics & User Isolation', () => {

    it('10.1 aggregates student attempts history, pass rate, and average percentage', async () => {
      // Populate 2 evaluated attempts for User 10
      mockAttempts.push(
        {
          id: 501,
          assessment_id: 10,
          user_id: 10,
          attempt_number: 1,
          status: 'evaluated',
          total_marks: 6.0,
          score_obtained: 6.0,
          percentage: 100.0,
          is_passed: true,
          started_at: '2026-03-01T10:00:00Z',
          submitted_at: '2026-03-01T10:15:00Z',
        },
        {
          id: 502,
          assessment_id: 10,
          user_id: 10,
          attempt_number: 2,
          status: 'evaluated',
          total_marks: 6.0,
          score_obtained: 3.0,
          percentage: 50.0,
          is_passed: false,
          started_at: '2026-03-02T10:00:00Z',
          submitted_at: '2026-03-02T10:15:00Z',
        }
      );

      const history = await getStudentAssessmentsHistory(10);
      assert.equal(history.summary.total_attempts, 2);
      assert.equal(history.summary.total_passed, 1);
      assert.equal(history.summary.total_failed, 1);
      assert.equal(history.summary.average_percentage, 75.0);
    });

    it('10.2 enforces strict user isolation: User 20 cannot view User 10 assessment attempt result', async () => {
      mockAttempts.push({
        id: 503,
        assessment_id: 10,
        user_id: 10,
        status: 'evaluated',
      });

      await assert.rejects(
        async () => {
          await getAttemptResult(503, 20, 'student'); // User 20 requesting User 10's attempt
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /do not own this attempt/);
          return true;
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 11. Controller Handlers & Error Handling Integration
  // -------------------------------------------------------------------------
  describe('11. Controller Handlers & Error Handling Integration', () => {

    function createMockRes() {
      const res = {};
      res.statusCode = 200;
      res.jsonData = null;
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (data) => {
        res.jsonData = data;
        return res;
      };
      return res;
    }

    it('11.1 createQuestion controller: returns 201 with success message', async () => {
      const req = {
        body: {
          course_id: 1,
          question_text: 'What is NaN in JavaScript?',
          question_type: 'single_choice',
          options: [
            { id: 'num', text: 'A number' },
            { id: 'str', text: 'A string' },
          ],
          correct_answer: 'num',
        },
        user: { id: 1, role: 'instructor' },
      };
      const res = createMockRes();

      await controller.createQuestion(req, res, () => {});
      assert.equal(res.statusCode, 201);
      assert.equal(res.jsonData.success, true);
      assert.equal(res.jsonData.data.question_text, 'What is NaN in JavaScript?');
    });

    it('11.2 createAssessment controller: returns 201 with created assessment', async () => {
      const req = {
        body: {
          course_id: 1,
          title: 'Controller Quiz Test',
          passing_percentage: 60,
        },
        user: { id: 1, role: 'admin' },
      };
      const res = createMockRes();

      await controller.createAssessment(req, res, () => {});
      assert.equal(res.statusCode, 201);
      assert.equal(res.jsonData.data.title, 'Controller Quiz Test');
    });

    it('11.3 startAssessmentAttempt controller: returns 201 for new attempt', async () => {
      const req = {
        params: { assessmentId: '10' },
        user: { id: 10, role: 'student' },
      };
      const res = createMockRes();

      await controller.startAssessmentAttempt(req, res, () => {});
      assert.equal(res.statusCode, 201);
      assert.equal(res.jsonData.data.attempt.status, 'in_progress');
    });

    it('11.4 saveStudentAnswer controller: returns 200 on successful answer save', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);
      const req = {
        params: { attemptId: String(attempt.id) },
        body: { question_id: 1, student_answer: 'opt_1' },
        user: { id: 10, role: 'student' },
      };
      const res = createMockRes();

      await controller.saveStudentAnswer(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.data.success, true);
    });

    it('11.5 submitAssessmentAttempt controller: returns 200 and evaluation result', async () => {
      const { attempt } = await startAssessmentAttempt(10, 10);
      const req = {
        params: { attemptId: String(attempt.id) },
        body: {
          answers: [{ question_id: 1, student_answer: 'opt_1' }],
        },
        user: { id: 10, role: 'student' },
      };
      const res = createMockRes();

      await controller.submitAssessmentAttempt(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonData.data.attempt.status, 'evaluated');
    });

    it('11.6 getStudentAssessmentsHistory controller: returns 200 with summary and list', async () => {
      const req = {
        query: { page: '1', limit: '10' },
        user: { id: 10, role: 'student' },
      };
      const res = createMockRes();

      await controller.getStudentAssessmentsHistory(req, res, () => {});
      assert.equal(res.statusCode, 200);
      assert.ok(res.jsonData.data.summary);
      assert.ok(Array.isArray(res.jsonData.data.attempts));
    });

    it('11.7 error response handling: unauthorized student attempt returns 403 error response', async () => {
      const req = {
        params: { assessmentId: '10' },
        user: { id: 999, role: 'student' }, // Not enrolled
      };
      const res = createMockRes();

      await controller.startAssessmentAttempt(req, res, () => {});
      assert.equal(res.statusCode, 403);
      assert.equal(res.jsonData.success, false);
      assert.match(res.jsonData.message, /actively enrolled/);
    });
  });

});
