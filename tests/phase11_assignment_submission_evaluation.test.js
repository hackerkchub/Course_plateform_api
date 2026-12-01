import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignmentIdParamSchema,
  submissionIdParamSchema,
  createAssignmentSchema,
  createSubmissionSchema,
  evaluateSubmissionSchema,
} from '../src/modules/assignments/assignment.validation.js';
import {
  createAssignment,
  getInstructorAssignmentDetails,
  listInstructorAssignments,
  updateAssignment,
  publishAssignment,
  closeAssignment,
  archiveAssignment,
  listStudentAssignments,
  getStudentAssignmentDetails,
  submitAssignment,
  getStudentSubmissionDetails,
  listSubmissionsForAssignment,
  getInstructorSubmissionDetails,
  evaluateSubmission,
  getAssignmentAnalytics,
  getSecureSubmissionFileDownload,
  _setActiveRepo,
  _resetRepo,
} from '../src/modules/assignments/assignment.service.js';
import * as controller from '../src/modules/assignments/assignment.controller.js';

describe('Phase 11: Assignment Submission & Project Evaluation Test Suite', () => {

  // Mock Fixtures
  let mockAssignments = [];
  let mockRubrics = [];
  let mockSubmissions = [];
  let mockSubmissionFiles = [];
  let mockEvaluations = [];
  let mockEvaluationRubricScores = [];
  let mockCourses = [];
  let mockEnrollments = [];

  function resetMockState() {
    mockAssignments = [];
    mockRubrics = [];
    mockSubmissions = [];
    mockSubmissionFiles = [];
    mockEvaluations = [];
    mockEvaluationRubricScores = [];
    mockCourses = [];
    mockEnrollments = [];

    // Course 1: Owned by Instructor 50
    // Course 2: Owned by Instructor 60
    mockCourses = [
      { id: 1, course_name: 'Full Stack JavaScript Mastery', slug: 'full-stack-js-mastery', instructor_id: 50 },
      { id: 2, course_name: 'Python for Data Science', slug: 'python-data-science', instructor_id: 60 },
    ];

    // Enrollments:
    // Student 100 enrolled in Course 1 (active)
    // Student 200 enrolled in Course 1 (cancelled)
    // Student 100 enrolled in Course 2 (active)
    mockEnrollments = [
      { user_id: 100, course_id: 1, enrollment_status: 'active', access_expires_at: null },
      { user_id: 200, course_id: 1, enrollment_status: 'cancelled', access_expires_at: null },
      { user_id: 100, course_id: 2, enrollment_status: 'active', access_expires_at: null },
    ];

    // Assignment 1 in Course 1
    mockAssignments = [
      {
        id: 1,
        course_id: 1,
        module_id: 101,
        lesson_id: 11,
        title: 'Full Stack Capstone Project',
        description: 'Build a production-ready REST API with React frontend',
        instructions: 'Submit your GitHub repo and architecture documentation.',
        assignment_type: 'mixed',
        allowed_submission_types: ['file', 'github', 'live_url'],
        max_files: 2,
        allowed_file_extensions: ['.pdf', '.zip'],
        max_file_size_bytes: 10485760, // 10MB
        total_marks: 100.0,
        passing_marks: 60.0,
        due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(), // 7 days in future
        allow_late_submissions: true,
        late_penalty_percentage: 10.0, // 10% deduction
        max_attempts: 2,
        allow_resubmissions: true,
        status: 'published',
        created_by: 50,
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        primary_instructor_id: 50,
      },
      {
        id: 2,
        course_id: 1,
        module_id: 101,
        title: 'Draft Project Task',
        instructions: 'Work in progress assignment.',
        assignment_type: 'text_response',
        total_marks: 50.0,
        passing_marks: 25.0,
        status: 'draft',
        created_by: 50,
        course_name: 'Full Stack JavaScript Mastery',
        course_slug: 'full-stack-js-mastery',
        primary_instructor_id: 50,
      },
      {
        id: 3,
        course_id: 2,
        title: 'Python Data Pipeline',
        instructions: 'Build ETL pipeline with Pandas.',
        assignment_type: 'github_repository',
        total_marks: 100.0,
        passing_marks: 60.0,
        status: 'published',
        created_by: 60,
        course_name: 'Python for Data Science',
        course_slug: 'python-data-science',
        primary_instructor_id: 60,
      },
    ];

    // Rubrics for Assignment 1 (Total: 40 + 40 + 20 = 100.0)
    mockRubrics = [
      { id: 11, assignment_id: 1, criterion_name: 'API Architecture & REST Standards', max_score: 40.0, display_order: 1 },
      { id: 12, assignment_id: 1, criterion_name: 'Frontend UI/UX & State Management', max_score: 40.0, display_order: 2 },
      { id: 13, assignment_id: 1, criterion_name: 'Documentation & Test Coverage', max_score: 20.0, display_order: 3 },
    ];
  }

  // Mock Repository Implementation
  const mockRepo = {
    isInstructorAuthorizedForCourse: async (userId, userRole, courseId) => {
      if (['admin', 'super_admin'].includes(userRole)) return true;
      const c = mockCourses.find((x) => x.id === Number(courseId));
      return c && c.instructor_id === Number(userId);
    },

    isStudentEnrolledInCourse: async (userId, courseId) => {
      const enr = mockEnrollments.find((e) => e.user_id === Number(userId) && e.course_id === Number(courseId));
      if (!enr) return { enrolled: false, reason: 'not_enrolled' };
      if (enr.enrollment_status === 'cancelled') return { enrolled: false, reason: 'cancelled' };
      if (enr.enrollment_status === 'expired') return { enrolled: false, reason: 'expired' };
      return { enrolled: true, status: enr.enrollment_status };
    },

    createAssignment: async (assignmentData, rubrics = []) => {
      const id = mockAssignments.length + 1;
      const newAssignment = {
        id,
        ...assignmentData,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      mockAssignments.push(newAssignment);

      for (let i = 0; i < rubrics.length; i++) {
        mockRubrics.push({
          id: mockRubrics.length + 1,
          assignment_id: id,
          criterion_name: rubrics[i].criterion_name,
          max_score: rubrics[i].max_score,
          display_order: rubrics[i].display_order || i + 1,
        });
      }
      return id;
    },

    getAssignmentById: async (assignmentId) => {
      const a = mockAssignments.find((x) => x.id === Number(assignmentId));
      if (!a) return null;
      const rubrics = mockRubrics.filter((r) => r.assignment_id === a.id);
      return {
        ...a,
        rubrics,
      };
    },

    updateAssignment: async (assignmentId, updateData) => {
      const a = mockAssignments.find((x) => x.id === Number(assignmentId));
      if (!a) return false;
      Object.assign(a, updateData, { updated_at: new Date().toISOString() });
      return true;
    },

    updateAssignmentStatus: async (assignmentId, status) => {
      const a = mockAssignments.find((x) => x.id === Number(assignmentId));
      if (!a) return false;
      a.status = status;
      if (status === 'published') a.published_at = new Date().toISOString();
      return true;
    },

    listInstructorAssignments: async (courseIds, filters = {}) => {
      let items = mockAssignments.filter((a) => courseIds.includes(a.course_id));
      if (filters.courseId) items = items.filter((a) => a.course_id === Number(filters.courseId));
      if (filters.status && filters.status !== 'all') items = items.filter((a) => a.status === filters.status);
      return { items, total: items.length, page: 1, limit: 10 };
    },

    listStudentAssignments: async (userId, enrolledCourseIds, filters = {}) => {
      let items = mockAssignments.filter(
        (a) => enrolledCourseIds.includes(a.course_id) && ['published', 'closed'].includes(a.status)
      );
      if (filters.courseId) items = items.filter((a) => a.course_id === Number(filters.courseId));
      return { items, total: items.length, page: 1, limit: 10 };
    },

    createSubmission: async (submissionData, files = []) => {
      const id = mockSubmissions.length + 1;
      const newSub = {
        id,
        ...submissionData,
        submitted_at: new Date().toISOString(),
      };
      mockSubmissions.push(newSub);

      for (const f of files) {
        mockSubmissionFiles.push({
          id: mockSubmissionFiles.length + 1,
          submission_id: id,
          file_name: f.file_name,
          file_path: f.file_path,
          file_size_bytes: f.file_size_bytes,
          mime_type: f.mime_type,
        });
      }
      return id;
    },

    getSubmissionById: async (submissionId) => {
      const s = mockSubmissions.find((x) => x.id === Number(submissionId));
      if (!s) return null;
      const assignment = mockAssignments.find((a) => a.id === s.assignment_id);
      const files = mockSubmissionFiles.filter((f) => f.submission_id === s.id);
      const ev = mockEvaluations.find((e) => e.submission_id === s.id);

      let evaluation = null;
      if (ev) {
        const rubricScores = mockEvaluationRubricScores.filter((rs) => rs.evaluation_id === ev.id);
        evaluation = {
          ...ev,
          rubric_scores: rubricScores,
        };
      }

      return {
        ...s,
        course_id: assignment.course_id,
        assignment_title: assignment.title,
        total_marks: assignment.total_marks,
        passing_marks: assignment.passing_marks,
        due_date: assignment.due_date,
        files,
        evaluation,
      };
    },

    getStudentSubmissionsForAssignment: async (assignmentId, userId) => {
      return mockSubmissions
        .filter((s) => s.assignment_id === Number(assignmentId) && s.user_id === Number(userId))
        .map((s) => {
          const ev = mockEvaluations.find((e) => e.submission_id === s.id);
          return {
            ...s,
            final_score: ev ? ev.final_score : null,
            is_passed: ev ? ev.is_passed : null,
            evaluation_status: ev ? ev.evaluation_status : null,
          };
        });
    },

    listSubmissionsForAssignment: async (assignmentId, filters = {}) => {
      let items = mockSubmissions.filter((s) => s.assignment_id === Number(assignmentId));
      if (filters.status && filters.status !== 'all') items = items.filter((s) => s.status === filters.status);
      return { items, total: items.length, page: 1, limit: 20 };
    },

    getSubmissionFileById: async (fileId) => {
      const f = mockSubmissionFiles.find((x) => x.id === Number(fileId));
      if (!f) return null;
      const s = mockSubmissions.find((x) => x.id === f.submission_id);
      const a = mockAssignments.find((x) => x.id === s.assignment_id);
      return {
        ...f,
        submission_user_id: s.user_id,
        assignment_id: s.assignment_id,
        course_id: a.course_id,
      };
    },

    createOrUpdateEvaluation: async (evalData, rubricScores = []) => {
      const existingIdx = mockEvaluations.findIndex((e) => e.submission_id === evalData.submission_id);
      let id = existingIdx >= 0 ? mockEvaluations[existingIdx].id : mockEvaluations.length + 1;

      const record = {
        id,
        ...evalData,
        evaluated_at: new Date().toISOString(),
      };

      if (existingIdx >= 0) {
        mockEvaluations[existingIdx] = record;
      } else {
        mockEvaluations.push(record);
      }

      // Update submission status
      const sub = mockSubmissions.find((s) => s.id === evalData.submission_id);
      if (sub) {
        sub.status = evalData.revision_requested ? 'revision_requested' : 'evaluated';
      }

      for (const rs of rubricScores) {
        mockEvaluationRubricScores.push({
          id: mockEvaluationRubricScores.length + 1,
          evaluation_id: id,
          rubric_id: rs.rubric_id,
          score_awarded: rs.score_awarded,
          feedback: rs.feedback,
        });
      }
      return id;
    },

    getAssignmentAnalytics: async (assignmentId) => {
      const a = mockAssignments.find((x) => x.id === Number(assignmentId));
      if (!a) return null;
      const subs = mockSubmissions.filter((s) => s.assignment_id === a.id);
      const evals = mockEvaluations.filter((e) => subs.some((s) => s.id === e.submission_id));
      const passed = evals.filter((e) => e.is_passed === 1 || e.is_passed === true).length;
      const avg = evals.length > 0 ? evals.reduce((sum, e) => sum + e.final_score, 0) / evals.length : 0.0;

      return {
        assignment_id: a.id,
        title: a.title,
        enrolled_students: 4,
        submitted_students: subs.length,
        pending_students: 4 - subs.length,
        total_submissions: subs.length,
        late_submissions: subs.filter((s) => s.is_late).length,
        evaluated_submissions: evals.length,
        pending_evaluations: subs.length - evals.length,
        submission_completion_rate: (subs.length / 4) * 100,
        average_score: Math.round(avg * 100) / 100,
        pass_rate: evals.length > 0 ? Math.round((passed / evals.length) * 10000) / 100 : 0.0,
      };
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
  describe('1. Zod Validation Schemas (assignment.validation.js)', () => {

    it('1.1 assignmentIdParamSchema validates positive integer IDs and rejects invalid/negative values', () => {
      assert.equal(assignmentIdParamSchema.parse({ assignmentId: '10' }).assignmentId, 10);
      assert.throws(() => assignmentIdParamSchema.parse({ assignmentId: '0' }));
      assert.throws(() => assignmentIdParamSchema.parse({ assignmentId: '-5' }));
      assert.throws(() => assignmentIdParamSchema.parse({ assignmentId: 'xyz' }));
    });

    it('1.2 createAssignmentSchema validates required fields, rubric criteria and marks bounds', () => {
      const valid = createAssignmentSchema.parse({
        course_id: 1,
        title: 'React Components Assignment',
        instructions: 'Build reusable modal and button components.',
        total_marks: 100,
        passing_marks: 50,
      });
      assert.equal(valid.course_id, 1);
      assert.equal(valid.assignment_type, 'file_upload');

      assert.throws(() => createAssignmentSchema.parse({ course_id: 1, title: 'No' })); // title too short
    });

    it('1.3 createSubmissionSchema validates URLs and deliverable content', () => {
      const valid = createSubmissionSchema.parse({
        github_repo_url: 'https://github.com/student/react-project',
        live_project_url: 'https://student-app.vercel.app',
      });
      assert.equal(valid.github_repo_url, 'https://github.com/student/react-project');
      assert.throws(() => createSubmissionSchema.parse({ github_repo_url: 'not-a-url' }));
    });

    it('1.4 evaluateSubmissionSchema validates non-negative marks and rubric scores', () => {
      const valid = evaluateSubmissionSchema.parse({
        marks_obtained: 88.5,
        overall_feedback: 'Well-structured solution with clean modular code.',
      });
      assert.equal(valid.marks_obtained, 88.5);
      assert.throws(() => evaluateSubmissionSchema.parse({ marks_obtained: -10 }));
    });
  });

  // -------------------------------------------------------------------------
  // 2. Instructor Assignment Management & Lifecycle
  // -------------------------------------------------------------------------
  describe('2. Instructor Assignment Management & Lifecycle', () => {

    it('2.1 instructor creates assignment with rubric criteria whose max scores equal total marks', async () => {
      const assignment = await createAssignment(50, 'instructor', {
        course_id: 1,
        title: 'Node.js Express Microservice',
        instructions: 'Implement JWT authentication and rate limiting.',
        total_marks: 50.0,
        passing_marks: 25.0,
        rubrics: [
          { criterion_name: 'Authentication & Security', max_score: 30.0 },
          { criterion_name: 'Rate Limiting & Middlewares', max_score: 20.0 },
        ],
      });

      assert.ok(assignment.id);
      assert.equal(assignment.title, 'Node.js Express Microservice');
      assert.equal(assignment.status, 'draft');
      assert.equal(assignment.rubrics.length, 2);
    });

    it('2.2 rejects assignment creation when total rubric max scores do not equal assignment total marks', async () => {
      await assert.rejects(
        async () => {
          await createAssignment(50, 'instructor', {
            course_id: 1,
            title: 'Mismatched Rubric Assignment',
            instructions: 'Some instructions.',
            total_marks: 100.0,
            passing_marks: 50.0,
            rubrics: [
              { criterion_name: 'Crit 1', max_score: 40.0 }, // 40 !== 100
            ],
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Total rubric criteria marks (40) must equal assignment total marks (100)',
        }
      );
    });

    it('2.3 instructor publishes draft assignment, transitioning status to published', async () => {
      const published = await publishAssignment(50, 'instructor', 2);
      assert.equal(published.status, 'published');
    });

    it('2.4 instructor closes assignment, preventing further student submissions', async () => {
      const closed = await closeAssignment(50, 'instructor', 1);
      assert.equal(closed.status, 'closed');
    });

    it('2.5 cannot publish an archived assignment (invalid lifecycle transition)', async () => {
      await archiveAssignment(50, 'instructor', 2);
      await assert.rejects(
        async () => {
          await publishAssignment(50, 'instructor', 2);
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Cannot publish an archived assignment',
        }
      );
    });

    it('2.6 instructor cannot manage assignments for courses they do not teach (403 Forbidden)', async () => {
      // Instructor 50 attempts to update Assignment 3 (Course 2 owned by Instructor 60)
      await assert.rejects(
        async () => {
          await updateAssignment(50, 'instructor', 3, { title: 'Hacked Title' });
        },
        {
          statusCode: 403,
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 3. Student Assignment Discovery & Enrollment Authorization
  // -------------------------------------------------------------------------
  describe('3. Student Assignment Discovery & Enrollment Authorization', () => {

    it('3.1 enrolled student views published assignment details with rubrics and attempts status', async () => {
      const details = await getStudentAssignmentDetails(100, 1);
      assert.equal(details.assignment.id, 1);
      assert.equal(details.assignment.title, 'Full Stack Capstone Project');
      assert.equal(details.assignment.rubrics.length, 3);
      assert.equal(details.student_status.attempts_count, 0);
      assert.equal(details.student_status.can_submit, true);
    });

    it('3.2 student cannot access draft assignment not yet published (403 Forbidden)', async () => {
      await assert.rejects(
        async () => {
          await getStudentAssignmentDetails(100, 2); // Assignment 2 is draft
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 403,
          message: 'This assignment is not yet available to students',
        }
      );
    });

    it('3.3 non-enrolled student cannot access assignment details (403 Forbidden)', async () => {
      await assert.rejects(
        async () => {
          await getStudentAssignmentDetails(999, 1); // User 999 not enrolled
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 403,
          message: 'You are not enrolled in this course',
        }
      );
    });

    it('3.4 cancelled enrollment student cannot access assignment (403 Forbidden)', async () => {
      await assert.rejects(
        async () => {
          await getStudentAssignmentDetails(200, 1); // User 200 enrollment is cancelled
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 403,
          message: 'Your enrollment in this course has been cancelled',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 4. Student Submission System & Deliverable Types
  // -------------------------------------------------------------------------
  describe('4. Student Submission System & Deliverable Types', () => {

    it('4.1 student submits valid deliverables including files and github repo URL', async () => {
      const sub = await submitAssignment(100, 1, {
        github_repo_url: 'https://github.com/alice/capstone-project',
        live_project_url: 'https://alice-capstone.vercel.app',
        files: [
          {
            file_name: 'architecture_diagram.pdf',
            file_path: 'private/assignments/sub_1_arch.pdf',
            file_size_bytes: 204800,
            mime_type: 'application/pdf',
          },
        ],
      });

      assert.ok(sub.id);
      assert.equal(sub.user_id, 100);
      assert.equal(sub.attempt_number, 1);
      assert.equal(sub.is_late, false);
      assert.equal(sub.status, 'submitted');
      assert.equal(sub.files.length, 1);
    });

    it('4.2 rejects submission when file exceeds max_file_size_bytes', async () => {
      await assert.rejects(
        async () => {
          await submitAssignment(100, 1, {
            files: [
              {
                file_name: 'huge_archive.zip',
                file_path: 'private/assignments/huge.zip',
                file_size_bytes: 20 * 1024 * 1024, // 20MB exceeds 10MB limit
                mime_type: 'application/zip',
              },
            ],
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
        }
      );
    });

    it('4.3 rejects submission when file extension is not permitted', async () => {
      await assert.rejects(
        async () => {
          await submitAssignment(100, 1, {
            files: [
              {
                file_name: 'dangerous_script.exe',
                file_path: 'private/assignments/script.exe',
                file_size_bytes: 1024,
                mime_type: 'application/x-msdownload',
              },
            ],
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
        }
      );
    });

    it('4.4 rejects submission when number of files exceeds max_files', async () => {
      await assert.rejects(
        async () => {
          await submitAssignment(100, 1, {
            files: [
              { file_name: 'doc1.pdf', file_path: 'p1.pdf', file_size_bytes: 100, mime_type: 'application/pdf' },
              { file_name: 'doc2.pdf', file_path: 'p2.pdf', file_size_bytes: 100, mime_type: 'application/pdf' },
              { file_name: 'doc3.pdf', file_path: 'p3.pdf', file_size_bytes: 100, mime_type: 'application/pdf' }, // 3 files > max_files (2)
            ],
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Maximum allowed files is 2',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 5. Deadlines & Late Submissions
  // -------------------------------------------------------------------------
  describe('5. Deadlines & Late Submissions', () => {

    it('5.1 marks submission as is_late = true and status = late_submitted when submitted after deadline', async () => {
      // Set assignment due_date in past
      const a = mockAssignments.find((x) => x.id === 1);
      a.due_date = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(); // 2 days ago

      const sub = await submitAssignment(100, 1, {
        github_repo_url: 'https://github.com/alice/late-project',
      });

      assert.equal(sub.is_late, true);
      assert.equal(sub.status, 'late_submitted');
    });

    it('5.2 rejects submission when deadline has passed and allow_late_submissions is false', async () => {
      const a = mockAssignments.find((x) => x.id === 1);
      a.due_date = new Date(Date.now() - 1000).toISOString();
      a.allow_late_submissions = false;

      await assert.rejects(
        async () => {
          await submitAssignment(100, 1, {
            github_repo_url: 'https://github.com/alice/too-late-project',
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Submission deadline has passed and late submissions are not allowed',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 6. Resubmission & Revision Requests
  // -------------------------------------------------------------------------
  describe('6. Resubmission & Revision Requests', () => {

    it('6.1 allows resubmission when instructor requested revision, preserving previous version', async () => {
      // Setup initial submission
      const sub1 = await submitAssignment(100, 1, {
        github_repo_url: 'https://github.com/alice/v1',
      });

      // Instructor requests revision
      await evaluateSubmission(50, 'instructor', sub1.id, {
        marks_obtained: 40.0,
        revision_requested: true,
        revision_instructions: 'Please fix test coverage and add API documentation.',
      });

      // Student resubmits revised work
      const sub2 = await submitAssignment(100, 1, {
        github_repo_url: 'https://github.com/alice/v2-fixed',
      });

      assert.equal(sub2.attempt_number, 2);
      assert.equal(sub2.status, 'resubmitted');

      // Both versions remain preserved in history
      const history = await mockRepo.getStudentSubmissionsForAssignment(1, 100);
      assert.equal(history.length, 2);
      assert.equal(history[0].attempt_number, 1);
      assert.equal(history[1].attempt_number, 2);
    });

    it('6.2 blocks submission when max attempts reached and no revision requested', async () => {
      const a = mockAssignments.find((x) => x.id === 1);
      a.max_attempts = 1;

      await submitAssignment(100, 1, { github_repo_url: 'https://github.com/alice/single-attempt' });

      await assert.rejects(
        async () => {
          await submitAssignment(100, 1, { github_repo_url: 'https://github.com/alice/attempt-2' });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Maximum submission attempts reached for this assignment',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 7. Instructor Evaluation & Rubric Grading
  // -------------------------------------------------------------------------
  describe('7. Instructor Evaluation & Rubric Grading', () => {

    it('7.1 evaluates submission with rubric scores and automatically deducts late penalty', async () => {
      // Submit a late submission
      const sub = await mockRepo.createSubmission({
        assignment_id: 1,
        user_id: 100,
        attempt_number: 1,
        github_repo_url: 'https://github.com/alice/project',
        is_late: true, // 10% penalty
      });

      const evaluated = await evaluateSubmission(50, 'instructor', sub, {
        marks_obtained: 90.0,
        overall_feedback: 'Outstanding project! Architecture is very clean.',
        rubric_scores: [
          { rubric_id: 11, score_awarded: 38.0, feedback: 'Great REST endpoints' },
          { rubric_id: 12, score_awarded: 36.0, feedback: 'Clean React code' },
          { rubric_id: 13, score_awarded: 16.0, feedback: 'Tests well documented' },
        ],
      });

      assert.ok(evaluated.evaluation);
      assert.equal(evaluated.evaluation.marks_obtained, 90.0);
      assert.equal(evaluated.evaluation.late_penalty_deducted, 9.0); // 10% of 90 = 9.0
      assert.equal(evaluated.evaluation.final_score, 81.0); // 90 - 9 = 81.0
      assert.equal(evaluated.evaluation.percentage, 81.0);
      assert.equal(evaluated.evaluation.is_passed, true);
    });

    it('7.2 rejects evaluation marks exceeding total assignment marks', async () => {
      const subId = await mockRepo.createSubmission({ assignment_id: 1, user_id: 100, attempt_number: 1 });

      await assert.rejects(
        async () => {
          await evaluateSubmission(50, 'instructor', subId, {
            marks_obtained: 150.0, // exceeds 100
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
        }
      );
    });

    it('7.3 requires revision instructions when revision_requested is true', async () => {
      const subId = await mockRepo.createSubmission({ assignment_id: 1, user_id: 100, attempt_number: 1 });

      await assert.rejects(
        async () => {
          await evaluateSubmission(50, 'instructor', subId, {
            marks_obtained: 30.0,
            revision_requested: true,
            revision_instructions: '', // Empty instructions
          });
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Revision instructions are required when requesting a revision',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 8. Student Result Visibility & Privacy
  // -------------------------------------------------------------------------
  describe('8. Student Result Visibility & Privacy', () => {

    it('8.1 student views evaluated submission results when evaluation_status is published', async () => {
      const subId = await mockRepo.createSubmission({ assignment_id: 1, user_id: 100, attempt_number: 1 });
      await evaluateSubmission(50, 'instructor', subId, {
        marks_obtained: 85.0,
        evaluation_status: 'published',
        overall_feedback: 'Well done!',
      });

      const result = await getStudentSubmissionDetails(100, subId);
      assert.ok(result.evaluation);
      assert.equal(result.evaluation.final_score, 85.0);
      assert.equal(result.evaluation.overall_feedback, 'Well done!');
    });

    it('8.2 student cannot see draft evaluation (evaluation masked as null until published)', async () => {
      const subId = await mockRepo.createSubmission({ assignment_id: 1, user_id: 100, attempt_number: 1 });
      await evaluateSubmission(50, 'instructor', subId, {
        marks_obtained: 85.0,
        evaluation_status: 'draft',
      });

      const result = await getStudentSubmissionDetails(100, subId);
      assert.equal(result.evaluation, null, 'Draft evaluation must be hidden from student');
    });

    it('8.3 student cannot access another student submission (403 Forbidden)', async () => {
      const subId = await mockRepo.createSubmission({ assignment_id: 1, user_id: 100, attempt_number: 1 });

      await assert.rejects(
        async () => {
          await getStudentSubmissionDetails(200, subId); // Student 200 trying to view Student 100's submission
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 403,
          message: 'You do not have permission to view this submission',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 9. Private File Download Security
  // -------------------------------------------------------------------------
  describe('9. Private File Download Security', () => {

    it('9.1 student owner and course instructor can download submission file', async () => {
      const subId = await mockRepo.createSubmission(
        { assignment_id: 1, user_id: 100, attempt_number: 1 },
        [{ file_name: 'project.pdf', file_path: 'private/assignments/proj.pdf', file_size_bytes: 5000, mime_type: 'application/pdf' }]
      );
      const sub = await mockRepo.getSubmissionById(subId);
      const fileId = sub.files[0].id;

      // Student owner
      const studentDownload = await getSecureSubmissionFileDownload(100, 'student', subId, fileId);
      assert.equal(studentDownload.file_name, 'project.pdf');

      // Course instructor (Instructor 50)
      const instructorDownload = await getSecureSubmissionFileDownload(50, 'instructor', subId, fileId);
      assert.equal(instructorDownload.file_name, 'project.pdf');
    });

    it('9.2 unauthorized user is blocked from downloading submission file (403 Forbidden)', async () => {
      const subId = await mockRepo.createSubmission(
        { assignment_id: 1, user_id: 100, attempt_number: 1 },
        [{ file_name: 'secret.pdf', file_path: 'private/assignments/secret.pdf', file_size_bytes: 5000, mime_type: 'application/pdf' }]
      );
      const sub = await mockRepo.getSubmissionById(subId);
      const fileId = sub.files[0].id;

      await assert.rejects(
        async () => {
          await getSecureSubmissionFileDownload(999, 'student', subId, fileId); // Random student
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 403,
        }
      );
    });

    it('9.3 path traversal attempt in file path is rejected with 400 Bad Request', async () => {
      mockSubmissionFiles.push({
        id: 9999,
        submission_id: 1,
        file_name: 'traversal.pdf',
        file_path: 'private/assignments/../../etc/passwd',
        file_size_bytes: 100,
        mime_type: 'application/pdf',
      });
      mockSubmissions.push({ id: 1, user_id: 100, assignment_id: 1 });

      await assert.rejects(
        async () => {
          await getSecureSubmissionFileDownload(100, 'student', 1, 9999);
        },
        {
          name: 'AssignmentServiceError',
          statusCode: 400,
          message: 'Invalid file path',
        }
      );
    });
  });

  // -------------------------------------------------------------------------
  // 10. Assignment Analytics
  // -------------------------------------------------------------------------
  describe('10. Assignment Analytics', () => {

    it('10.1 returns assignment KPIs including submission rate, average score and pass rate', async () => {
      const analytics = await getAssignmentAnalytics(50, 'instructor', 1);

      assert.equal(analytics.assignment_id, 1);
      assert.equal(analytics.enrolled_students, 4);
      assert.ok(analytics.submission_completion_rate !== undefined);
      assert.ok(analytics.average_score !== undefined);
      assert.ok(analytics.pass_rate !== undefined);
    });
  });

  // -------------------------------------------------------------------------
  // 11. Controller Handlers Integration
  // -------------------------------------------------------------------------
  describe('11. Controller Handlers Integration', () => {

    it('11.1 createAssignment controller: returns 201 with created assignment payload', async () => {
      const req = {
        user: { id: 50, role: 'instructor' },
        body: {
          course_id: 1,
          title: 'Controller Test Assignment',
          instructions: 'Build something cool.',
          total_marks: 100,
          passing_marks: 50,
        },
      };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return { json: (d) => { body = d; return d; } };
        },
      };

      await controller.createAssignment(req, res, () => {});
      assert.equal(statusCode, 201);
      assert.equal(body.success, true);
      assert.equal(body.data.title, 'Controller Test Assignment');
    });

    it('11.2 submitAssignment controller: returns 201 with created submission payload', async () => {
      const req = {
        user: { id: 100, role: 'student' },
        params: { assignmentId: '1' },
        body: { github_repo_url: 'https://github.com/alice/submission' },
      };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return { json: (d) => { body = d; return d; } };
        },
      };

      await controller.submitAssignment(req, res, () => {});
      assert.equal(statusCode, 201);
      assert.equal(body.success, true);
      assert.ok(body.data.id);
    });

    it('11.3 evaluateSubmission controller: returns 200 with evaluated submission payload', async () => {
      const subId = await mockRepo.createSubmission({ assignment_id: 1, user_id: 100, attempt_number: 1 });
      const req = {
        user: { id: 50, role: 'instructor' },
        params: { submissionId: String(subId) },
        body: { marks_obtained: 95.0, overall_feedback: 'Superb work!' },
      };
      let statusCode = null;
      let body = null;
      const res = {
        status: (code) => {
          statusCode = code;
          return { json: (d) => { body = d; return d; } };
        },
      };

      await controller.evaluateSubmission(req, res, () => {});
      assert.equal(statusCode, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.evaluation.final_score, 95.0);
    });
  });
});
