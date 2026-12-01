import { getPool } from '../../config/db.js';

// ---------------------------------------------------------------------------
// 0. Authorization & Course Access Queries
// ---------------------------------------------------------------------------

export async function isInstructorAuthorizedForCourse(userId, userRole, courseId, connection = null) {
  if (['admin', 'super_admin'].includes(userRole)) return true;
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT 1 FROM courses c
     LEFT JOIN course_instructors ci ON ci.course_id = c.id AND ci.instructor_id = ?
     WHERE c.id = ? AND (c.instructor_id = ? OR ci.instructor_id = ?)
     LIMIT 1`,
    [Number(userId), Number(courseId), Number(userId), Number(userId)]
  );
  return rows.length > 0;
}

export async function isStudentEnrolledInCourse(userId, courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT id, enrollment_status, access_expires_at
     FROM course_enrollments
     WHERE user_id = ? AND course_id = ?
     LIMIT 1`,
    [Number(userId), Number(courseId)]
  );
  if (!rows || rows.length === 0) return { enrolled: false, reason: 'not_enrolled' };
  const r = rows[0];
  if (r.enrollment_status === 'cancelled') return { enrolled: false, reason: 'cancelled' };
  if (r.enrollment_status === 'expired' || (r.access_expires_at && new Date() > new Date(r.access_expires_at))) {
    return { enrolled: false, reason: 'expired' };
  }
  return { enrolled: true, status: r.enrollment_status };
}

// ---------------------------------------------------------------------------
// 1. Assignment Management Queries
// ---------------------------------------------------------------------------

/**
 * Creates an assignment with optional rubric criteria in a transaction.
 * @param {object} assignmentData
 * @param {Array<object>} rubrics
 * @param {object|null} connection
 * @returns {Promise<number>} new assignment ID
 */
export async function createAssignment(assignmentData, rubrics = [], connection = null) {
  const db = connection || getPool();

  const [res] = await db.query(
    `INSERT INTO course_assignments (
       course_id, module_id, lesson_id, title, description, instructions,
       assignment_type, allowed_submission_types, max_files, allowed_file_extensions,
       max_file_size_bytes, total_marks, passing_marks, due_date, allow_late_submissions,
       late_penalty_percentage, max_attempts, allow_resubmissions, status, created_by,
       published_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [
      assignmentData.course_id,
      assignmentData.module_id || null,
      assignmentData.lesson_id || null,
      assignmentData.title,
      assignmentData.description || null,
      assignmentData.instructions,
      assignmentData.assignment_type || 'file_upload',
      assignmentData.allowed_submission_types ? JSON.stringify(assignmentData.allowed_submission_types) : null,
      assignmentData.max_files || 1,
      assignmentData.allowed_file_extensions ? JSON.stringify(assignmentData.allowed_file_extensions) : null,
      assignmentData.max_file_size_bytes || 10485760,
      assignmentData.total_marks || 100.0,
      assignmentData.passing_marks || 50.0,
      assignmentData.due_date || null,
      assignmentData.allow_late_submissions ? 1 : 0,
      assignmentData.late_penalty_percentage || 0.0,
      assignmentData.max_attempts || 1,
      assignmentData.allow_resubmissions ? 1 : 0,
      assignmentData.status || 'draft',
      assignmentData.created_by,
      assignmentData.status === 'published' ? new Date() : null,
    ]
  );

  const assignmentId = res.insertId;

  // Insert rubric criteria if provided
  if (rubrics && rubrics.length > 0) {
    for (let i = 0; i < rubrics.length; i++) {
      const r = rubrics[i];
      await db.query(
        `INSERT INTO assignment_rubrics (
           assignment_id, criterion_name, description, max_score, weight_percentage, display_order, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())`,
        [
          assignmentId,
          r.criterion_name,
          r.description || null,
          r.max_score,
          r.weight_percentage || null,
          r.display_order || i + 1,
        ]
      );
    }
  }

  return assignmentId;
}

/**
 * Retrieves assignment details by ID including rubrics and course information.
 * @param {number} assignmentId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getAssignmentById(assignmentId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       a.*,
       c.course_name,
       c.slug AS course_slug,
       c.instructor_id AS primary_instructor_id,
       cm.title AS module_title,
       cl.title AS lesson_title,
       u.name AS creator_name,
       u.email AS creator_email
     FROM course_assignments a
     JOIN courses c ON c.id = a.course_id
     LEFT JOIN course_modules cm ON cm.id = a.module_id
     LEFT JOIN course_lessons cl ON cl.id = a.lesson_id
     LEFT JOIN users u ON u.id = a.created_by
     WHERE a.id = ?
     LIMIT 1`,
    [Number(assignmentId)]
  );

  if (!rows || rows.length === 0) return null;
  const assignment = rows[0];

  // Fetch rubrics
  const [rubrics] = await db.query(
    `SELECT id, criterion_name, description, max_score, weight_percentage, display_order
     FROM assignment_rubrics
     WHERE assignment_id = ?
     ORDER BY display_order ASC, id ASC`,
    [Number(assignmentId)]
  );

  return {
    ...assignment,
    allowed_submission_types: typeof assignment.allowed_submission_types === 'string'
      ? JSON.parse(assignment.allowed_submission_types)
      : assignment.allowed_submission_types,
    allowed_file_extensions: typeof assignment.allowed_file_extensions === 'string'
      ? JSON.parse(assignment.allowed_file_extensions)
      : assignment.allowed_file_extensions,
    rubrics: rubrics.map((r) => ({
      id: Number(r.id),
      criterion_name: r.criterion_name,
      description: r.description,
      max_score: Number(r.max_score),
      weight_percentage: r.weight_percentage !== null ? Number(r.weight_percentage) : null,
      display_order: Number(r.display_order),
    })),
  };
}

/**
 * Updates assignment metadata and instructions.
 * @param {number} assignmentId
 * @param {object} updateData
 * @param {object|null} connection
 * @returns {Promise<boolean>}
 */
export async function updateAssignment(assignmentId, updateData, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  const allowedKeys = [
    'title', 'description', 'instructions', 'assignment_type', 'allowed_submission_types',
    'max_files', 'allowed_file_extensions', 'max_file_size_bytes', 'total_marks',
    'passing_marks', 'due_date', 'allow_late_submissions', 'late_penalty_percentage',
    'max_attempts', 'allow_resubmissions', 'status',
  ];

  for (const key of allowedKeys) {
    if (updateData[key] !== undefined) {
      fields.push(`${key} = ?`);
      if (key === 'allowed_submission_types' || key === 'allowed_file_extensions') {
        params.push(updateData[key] ? JSON.stringify(updateData[key]) : null);
      } else if (key === 'allow_late_submissions' || key === 'allow_resubmissions') {
        params.push(updateData[key] ? 1 : 0);
      } else {
        params.push(updateData[key]);
      }
    }
  }

  if (fields.length === 0) return false;

  fields.push('updated_at = NOW()');
  params.push(Number(assignmentId));

  const [res] = await db.query(
    `UPDATE course_assignments SET ${fields.join(', ')} WHERE id = ?`,
    params
  );

  return res.affectedRows > 0;
}

/**
 * Updates assignment status lifecycle (e.g. draft -> published -> closed -> archived).
 * @param {number} assignmentId
 * @param {string} status
 * @param {object|null} connection
 * @returns {Promise<boolean>}
 */
export async function updateAssignmentStatus(assignmentId, status, connection = null) {
  const db = connection || getPool();
  const publishedClause = status === 'published' ? ', published_at = COALESCE(published_at, NOW())' : '';

  const [res] = await db.query(
    `UPDATE course_assignments 
     SET status = ?${publishedClause}, updated_at = NOW() 
     WHERE id = ?`,
    [status, Number(assignmentId)]
  );

  return res.affectedRows > 0;
}

/**
 * Lists assignments for instructor courses with filtering and pagination.
 * @param {Array<number>} courseIds
 * @param {object} filters
 * @param {object|null} connection
 * @returns {Promise<{ items: Array<object>, total: number, page: number, limit: number }>}
 */
export async function listInstructorAssignments(courseIds, filters = {}, connection = null) {
  const db = connection || getPool();
  if (!courseIds || courseIds.length === 0) {
    return { items: [], total: 0, page: 1, limit: 10 };
  }

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(Math.max(1, Number(filters.limit) || 10), 50);
  const offset = (page - 1) * limit;

  const whereClauses = ['a.course_id IN (?)'];
  const params = [courseIds];

  if (filters.courseId) {
    whereClauses.push('a.course_id = ?');
    params.push(Number(filters.courseId));
  }

  if (filters.status && filters.status !== 'all') {
    whereClauses.push('a.status = ?');
    params.push(filters.status);
  }

  const whereSql = whereClauses.join(' AND ');

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM course_assignments a WHERE ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT 
       a.id, a.course_id, a.title, a.assignment_type, a.total_marks, a.passing_marks,
       a.due_date, a.status, a.allow_late_submissions, a.max_attempts, a.created_at, a.published_at,
       c.course_name, c.slug AS course_slug,
       (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS total_submissions,
       (SELECT COUNT(DISTINCT s.user_id) FROM assignment_submissions s WHERE s.assignment_id = a.id) AS submitted_students_count,
       (SELECT COUNT(*) FROM assignment_submissions s JOIN assignment_evaluations e ON e.submission_id = s.id WHERE s.assignment_id = a.id) AS evaluated_submissions_count
     FROM course_assignments a
     JOIN courses c ON c.id = a.course_id
     WHERE ${whereSql}
     ORDER BY a.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, total, page, limit };
}

/**
 * Lists published assignments for a student's enrolled courses with student's submission status.
 * @param {number} userId
 * @param {Array<number>} enrolledCourseIds
 * @param {object} filters
 * @param {object|null} connection
 * @returns {Promise<{ items: Array<object>, total: number, page: number, limit: number }>}
 */
export async function listStudentAssignments(userId, enrolledCourseIds, filters = {}, connection = null) {
  const db = connection || getPool();
  if (!enrolledCourseIds || enrolledCourseIds.length === 0) {
    return { items: [], total: 0, page: 1, limit: 10 };
  }

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(Math.max(1, Number(filters.limit) || 10), 50);
  const offset = (page - 1) * limit;

  const whereClauses = ['a.course_id IN (?)', "a.status IN ('published', 'closed')"];
  const params = [enrolledCourseIds];

  if (filters.courseId) {
    whereClauses.push('a.course_id = ?');
    params.push(Number(filters.courseId));
  }

  const whereSql = whereClauses.join(' AND ');

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM course_assignments a WHERE ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT 
       a.id, a.course_id, a.title, a.description, a.assignment_type,
       a.total_marks, a.passing_marks, a.due_date, a.status AS assignment_status,
       a.allow_late_submissions, a.max_attempts, a.allow_resubmissions,
       c.course_name, c.slug AS course_slug,
       (
         SELECT s.status 
         FROM assignment_submissions s 
         WHERE s.assignment_id = a.id AND s.user_id = ?
         ORDER BY s.attempt_number DESC 
         LIMIT 1
       ) AS my_submission_status,
       (
         SELECT COUNT(*) 
         FROM assignment_submissions s 
         WHERE s.assignment_id = a.id AND s.user_id = ?
       ) AS my_attempts_count,
       (
         SELECT e.final_score
         FROM assignment_submissions s
         JOIN assignment_evaluations e ON e.submission_id = s.id
         WHERE s.assignment_id = a.id AND s.user_id = ? AND e.evaluation_status = 'published'
         ORDER BY s.attempt_number DESC
         LIMIT 1
       ) AS my_score,
       (
         SELECT e.is_passed
         FROM assignment_submissions s
         JOIN assignment_evaluations e ON e.submission_id = s.id
         WHERE s.assignment_id = a.id AND s.user_id = ? AND e.evaluation_status = 'published'
         ORDER BY s.attempt_number DESC
         LIMIT 1
       ) AS my_is_passed
     FROM course_assignments a
     JOIN courses c ON c.id = a.course_id
     WHERE ${whereSql}
     ORDER BY a.due_date ASC, a.id DESC
     LIMIT ? OFFSET ?`,
    [Number(userId), Number(userId), Number(userId), Number(userId), ...params, limit, offset]
  );

  return { items: rows, total, page, limit };
}

// ---------------------------------------------------------------------------
// 2. Submissions & Deliverables Queries
// ---------------------------------------------------------------------------

/**
 * Creates a student submission record with optional files in a transaction.
 * @param {object} submissionData
 * @param {Array<object>} files
 * @param {object|null} connection
 * @returns {Promise<number>} submission ID
 */
export async function createSubmission(submissionData, files = [], connection = null) {
  const db = connection || getPool();

  const [res] = await db.query(
    `INSERT INTO assignment_submissions (
       assignment_id, user_id, attempt_number, text_response, github_repo_url,
       live_project_url, submitted_at, is_late, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?, NOW(), NOW())`,
    [
      submissionData.assignment_id,
      submissionData.user_id,
      submissionData.attempt_number || 1,
      submissionData.text_response || null,
      submissionData.github_repo_url || null,
      submissionData.live_project_url || null,
      submissionData.is_late ? 1 : 0,
      submissionData.status || (submissionData.is_late ? 'late_submitted' : 'submitted'),
    ]
  );

  const submissionId = res.insertId;

  // Insert files metadata
  if (files && files.length > 0) {
    for (const f of files) {
      await db.query(
        `INSERT INTO assignment_submission_files (
           submission_id, file_name, file_path, file_size_bytes, mime_type, created_at
         ) VALUES (?, ?, ?, ?, ?, NOW())`,
        [submissionId, f.file_name, f.file_path, f.file_size_bytes, f.mime_type]
      );
    }
  }

  return submissionId;
}

/**
 * Retrieves submission details by ID including deliverables, files, and student info.
 * @param {number} submissionId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getSubmissionById(submissionId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       s.*,
       u.name AS student_name,
       u.email AS student_email,
       a.title AS assignment_title,
       a.total_marks,
       a.passing_marks,
       a.due_date,
       a.course_id,
       c.course_name,
       c.slug AS course_slug,
       c.instructor_id AS course_instructor_id
     FROM assignment_submissions s
     JOIN users u ON u.id = s.user_id
     JOIN course_assignments a ON a.id = s.assignment_id
     JOIN courses c ON c.id = a.course_id
     WHERE s.id = ?
     LIMIT 1`,
    [Number(submissionId)]
  );

  if (!rows || rows.length === 0) return null;
  const sub = rows[0];

  // Fetch files
  const [files] = await db.query(
    `SELECT id, file_name, file_path, file_size_bytes, mime_type, created_at
     FROM assignment_submission_files
     WHERE submission_id = ?
     ORDER BY id ASC`,
    [Number(submissionId)]
  );

  // Fetch evaluation if exists
  const [evalRows] = await db.query(
    `SELECT e.*, u.name AS evaluator_name
     FROM assignment_evaluations e
     JOIN users u ON u.id = e.evaluator_id
     WHERE e.submission_id = ?
     LIMIT 1`,
    [Number(submissionId)]
  );

  let evaluation = null;
  if (evalRows.length > 0) {
    const ev = evalRows[0];
    const [rubricScores] = await db.query(
      `SELECT ers.*, r.criterion_name, r.max_score
       FROM assignment_evaluation_rubric_scores ers
       JOIN assignment_rubrics r ON r.id = ers.rubric_id
       WHERE ers.evaluation_id = ?
       ORDER BY r.display_order ASC`,
      [ev.id]
    );

    evaluation = {
      id: ev.id,
      evaluator_id: ev.evaluator_id,
      evaluator_name: ev.evaluator_name,
      marks_obtained: Number(ev.marks_obtained),
      late_penalty_deducted: Number(ev.late_penalty_deducted),
      final_score: Number(ev.final_score),
      percentage: Number(ev.percentage),
      is_passed: Boolean(ev.is_passed),
      overall_feedback: ev.overall_feedback,
      revision_requested: Boolean(ev.revision_requested),
      revision_instructions: ev.revision_instructions,
      evaluation_status: ev.evaluation_status,
      evaluated_at: ev.evaluated_at,
      rubric_scores: rubricScores.map((rs) => ({
        rubric_id: rs.rubric_id,
        criterion_name: rs.criterion_name,
        max_score: Number(rs.max_score),
        score_awarded: Number(rs.score_awarded),
        feedback: rs.feedback,
      })),
    };
  }

  return {
    ...sub,
    files: files.map((f) => ({
      id: Number(f.id),
      file_name: f.file_name,
      file_path: f.file_path,
      file_size_bytes: Number(f.file_size_bytes),
      mime_type: f.mime_type,
      created_at: f.created_at,
    })),
    evaluation,
  };
}

/**
 * Retrieves all attempts made by a student for an assignment.
 * @param {number} assignmentId
 * @param {number} userId
 * @param {object|null} connection
 * @returns {Promise<Array<object>>}
 */
export async function getStudentSubmissionsForAssignment(assignmentId, userId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT 
       s.id, s.assignment_id, s.user_id, s.attempt_number, s.text_response,
       s.github_repo_url, s.live_project_url, s.submitted_at, s.is_late, s.status,
       e.marks_obtained, e.late_penalty_deducted, e.final_score, e.percentage,
       e.is_passed, e.overall_feedback, e.revision_requested, e.revision_instructions,
       e.evaluation_status, e.evaluated_at
     FROM assignment_submissions s
     LEFT JOIN assignment_evaluations e ON e.submission_id = s.id AND e.evaluation_status = 'published'
     WHERE s.assignment_id = ? AND s.user_id = ?
     ORDER BY s.attempt_number ASC`,
    [Number(assignmentId), Number(userId)]
  );

  return rows;
}

/**
 * Lists submissions for an assignment for instructors with filtering and pagination.
 * @param {number} assignmentId
 * @param {object} filters
 * @param {object|null} connection
 * @returns {Promise<{ items: Array<object>, total: number, page: number, limit: number }>}
 */
export async function listSubmissionsForAssignment(assignmentId, filters = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(Math.max(1, Number(filters.limit) || 20), 50);
  const offset = (page - 1) * limit;

  const whereClauses = ['s.assignment_id = ?'];
  const params = [Number(assignmentId)];

  if (filters.status && filters.status !== 'all') {
    whereClauses.push('s.status = ?');
    params.push(filters.status);
  }

  if (filters.isLate !== undefined) {
    whereClauses.push('s.is_late = ?');
    params.push(filters.isLate ? 1 : 0);
  }

  const whereSql = whereClauses.join(' AND ');

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM assignment_submissions s WHERE ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT 
       s.id, s.assignment_id, s.user_id, s.attempt_number, s.submitted_at, s.is_late, s.status,
       u.name AS student_name, u.email AS student_email,
       e.final_score, e.percentage, e.is_passed, e.revision_requested, e.evaluated_at
     FROM assignment_submissions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN assignment_evaluations e ON e.submission_id = s.id
     WHERE ${whereSql}
     ORDER BY s.submitted_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, total, page, limit };
}

/**
 * Retrieves a submission file record by ID.
 * @param {number} fileId
 * @param {object|null} connection
 * @returns {Promise<object|null>}
 */
export async function getSubmissionFileById(fileId, connection = null) {
  const db = connection || getPool();

  const [rows] = await db.query(
    `SELECT f.*, s.user_id AS submission_user_id, s.assignment_id, a.course_id
     FROM assignment_submission_files f
     JOIN assignment_submissions s ON s.id = f.submission_id
     JOIN course_assignments a ON a.id = s.assignment_id
     WHERE f.id = ?
     LIMIT 1`,
    [Number(fileId)]
  );

  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// 3. Evaluation & Rubric Scores Queries
// ---------------------------------------------------------------------------

/**
 * Creates or updates an evaluation and stores rubric scores in a transaction.
 * @param {object} evalData
 * @param {Array<object>} rubricScores
 * @param {object|null} connection
 * @returns {Promise<number>} evaluation ID
 */
export async function createOrUpdateEvaluation(evalData, rubricScores = [], connection = null) {
  const db = connection || getPool();

  const [res] = await db.query(
    `INSERT INTO assignment_evaluations (
       submission_id, evaluator_id, marks_obtained, late_penalty_deducted, final_score,
       percentage, is_passed, overall_feedback, revision_requested, revision_instructions,
       evaluation_status, evaluated_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       marks_obtained = VALUES(marks_obtained),
       late_penalty_deducted = VALUES(late_penalty_deducted),
       final_score = VALUES(final_score),
       percentage = VALUES(percentage),
       is_passed = VALUES(is_passed),
       overall_feedback = VALUES(overall_feedback),
       revision_requested = VALUES(revision_requested),
       revision_instructions = VALUES(revision_instructions),
       evaluation_status = VALUES(evaluation_status),
       evaluated_at = NOW(),
       updated_at = NOW()`,
    [
      evalData.submission_id,
      evalData.evaluator_id,
      evalData.marks_obtained,
      evalData.late_penalty_deducted || 0.0,
      evalData.final_score,
      evalData.percentage,
      evalData.is_passed ? 1 : 0,
      evalData.overall_feedback || null,
      evalData.revision_requested ? 1 : 0,
      evalData.revision_instructions || null,
      evalData.evaluation_status || 'published',
    ]
  );

  // Retrieve evaluation ID
  const [evalRows] = await db.query(
    `SELECT id FROM assignment_evaluations WHERE submission_id = ? LIMIT 1`,
    [evalData.submission_id]
  );
  const evaluationId = evalRows[0].id;

  // Insert or update rubric scores
  if (rubricScores && rubricScores.length > 0) {
    for (const rs of rubricScores) {
      await db.query(
        `INSERT INTO assignment_evaluation_rubric_scores (
           evaluation_id, rubric_id, score_awarded, feedback, created_at
         ) VALUES (?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           score_awarded = VALUES(score_awarded),
           feedback = VALUES(feedback)`,
        [evaluationId, rs.rubric_id, rs.score_awarded, rs.feedback || null]
      );
    }
  }

  // Update submission status based on evaluation outcome
  const submissionStatus = evalData.revision_requested ? 'revision_requested' : 'evaluated';
  await db.query(
    `UPDATE assignment_submissions SET status = ?, updated_at = NOW() WHERE id = ?`,
    [submissionStatus, evalData.submission_id]
  );

  return evaluationId;
}

// ---------------------------------------------------------------------------
// 4. Analytics Queries
// ---------------------------------------------------------------------------

/**
 * Aggregates assignment KPIs for instructor analytics.
 * @param {number} assignmentId
 * @param {object|null} connection
 * @returns {Promise<object>}
 */
export async function getAssignmentAnalytics(assignmentId, connection = null) {
  const db = connection || getPool();

  const [assignmentRows] = await db.query(
    `SELECT a.id, a.course_id, a.title, a.total_marks, a.passing_marks, a.due_date, a.status
     FROM course_assignments a
     WHERE a.id = ? LIMIT 1`,
    [Number(assignmentId)]
  );
  if (!assignmentRows.length) return null;
  const assignment = assignmentRows[0];

  // Enrolled active/completed students count
  const [enrollmentRows] = await db.query(
    `SELECT COUNT(DISTINCT user_id) AS enrolled_students
     FROM course_enrollments
     WHERE course_id = ? AND enrollment_status IN ('active', 'completed')`,
    [assignment.course_id]
  );
  const enrolledStudents = Number(enrollmentRows[0]?.enrolled_students || 0);

  // Submissions breakdown
  const [subRows] = await db.query(
    `SELECT 
       COUNT(s.id) AS total_submissions,
       COUNT(DISTINCT s.user_id) AS submitted_students,
       SUM(IF(s.is_late = 1, 1, 0)) AS late_submissions,
       SUM(IF(s.status = 'revision_requested', 1, 0)) AS revisions_requested,
       SUM(IF(s.status = 'evaluated', 1, 0)) AS evaluated_count
     FROM assignment_submissions s
     WHERE s.assignment_id = ?`,
    [Number(assignmentId)]
  );

  const subStats = subRows[0] || {};
  const totalSubmissions = Number(subStats.total_submissions || 0);
  const submittedStudents = Number(subStats.submitted_students || 0);
  const pendingStudents = Math.max(0, enrolledStudents - submittedStudents);
  const lateSubmissions = Number(subStats.late_submissions || 0);
  const evaluatedCount = Number(subStats.evaluated_count || 0);
  const pendingEvaluation = Math.max(0, totalSubmissions - evaluatedCount);
  const completionRate = enrolledStudents > 0 ? Math.round((submittedStudents / enrolledStudents) * 10000) / 100 : 0.0;

  // Scores breakdown from published evaluations
  const [scoreRows] = await db.query(
    `SELECT 
       COALESCE(AVG(e.final_score), 0.0) AS avg_score,
       COALESCE(MAX(e.final_score), 0.0) AS max_score,
       COALESCE(MIN(e.final_score), 0.0) AS min_score,
       SUM(IF(e.is_passed = 1, 1, 0)) AS passed_count
     FROM assignment_evaluations e
     JOIN assignment_submissions s ON s.id = e.submission_id
     WHERE s.assignment_id = ? AND e.evaluation_status = 'published'`,
    [Number(assignmentId)]
  );

  const scoreStats = scoreRows[0] || {};
  const avgScore = evaluatedCount > 0 ? Math.round(Number(scoreStats.avg_score) * 100) / 100 : 0.0;
  const passedCount = Number(scoreStats.passed_count || 0);
  const passRate = evaluatedCount > 0 ? Math.round((passedCount / evaluatedCount) * 10000) / 100 : 0.0;

  return {
    assignment_id: Number(assignmentId),
    title: assignment.title,
    enrolled_students: enrolledStudents,
    submitted_students: submittedStudents,
    pending_students: pendingStudents,
    total_submissions: totalSubmissions,
    late_submissions: lateSubmissions,
    evaluated_submissions: evaluatedCount,
    pending_evaluations: pendingEvaluation,
    submission_completion_rate: completionRate,
    average_score: avgScore,
    highest_score: Number(scoreStats.max_score || 0),
    lowest_score: Number(scoreStats.min_score || 0),
    pass_rate: passRate,
  };
}
