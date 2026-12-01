import { getPool } from '../../config/db.js';

export function safeJsonParse(val, fallback = null) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export function safeJsonStringify(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

// ---------------------------------------------------------------------------
// Student Course Enrollment Verification
// ---------------------------------------------------------------------------

export async function checkUserEnrollment(userId, courseId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT id, user_id, course_id, enrollment_status, access_expires_at
    FROM course_enrollments
    WHERE user_id = ? AND course_id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(courseId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

// ---------------------------------------------------------------------------
// Assessments CRUD
// ---------------------------------------------------------------------------

export async function createAssessment(data, connection = null) {
  const db = connection || getPool();
  const sql = `
    INSERT INTO assessments (
      course_id, module_id, lesson_id, title, description,
      assessment_type, time_limit_minutes, passing_percentage, max_attempts,
      is_randomized, questions_count, total_marks,
      show_results_immediately, show_correct_answers, show_explanations,
      status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const [result] = await db.query(sql, [
    Number(data.course_id),
    data.module_id ? Number(data.module_id) : null,
    data.lesson_id ? Number(data.lesson_id) : null,
    data.title,
    data.description || null,
    data.assessment_type || 'quiz',
    data.time_limit_minutes !== undefined && data.time_limit_minutes !== null ? Number(data.time_limit_minutes) : null,
    data.passing_percentage !== undefined ? Number(data.passing_percentage) : 50.00,
    data.max_attempts !== undefined && data.max_attempts !== null ? Number(data.max_attempts) : null,
    data.is_randomized ? 1 : 0,
    data.questions_count || 0,
    data.total_marks || 0.00,
    data.show_results_immediately !== false ? 1 : 0,
    data.show_correct_answers !== false ? 1 : 0,
    data.show_explanations !== false ? 1 : 0,
    data.status || 'draft',
    data.created_by ? Number(data.created_by) : null,
  ]);

  return findAssessmentById(result.insertId, connection);
}

export async function findAssessmentById(id, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      a.*,
      c.course_name, c.slug AS course_slug, c.status AS course_status,
      cm.title AS module_title,
      cl.title AS lesson_title
    FROM assessments a
    JOIN courses c ON c.id = a.course_id
    LEFT JOIN course_modules cm ON cm.id = a.module_id
    LEFT JOIN course_lessons cl ON cl.id = a.lesson_id
    WHERE a.id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(id)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function findAssessments(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.course_id) {
    conditions.push('a.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (filters.module_id) {
    conditions.push('a.module_id = ?');
    params.push(Number(filters.module_id));
  }
  if (filters.lesson_id) {
    conditions.push('a.lesson_id = ?');
    params.push(Number(filters.lesson_id));
  }
  if (filters.assessment_type) {
    conditions.push('a.assessment_type = ?');
    params.push(filters.assessment_type);
  }
  if (filters.status) {
    conditions.push('a.status = ?');
    params.push(filters.status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countSql = `SELECT COUNT(*) AS total FROM assessments a ${whereClause}`;
  const [countRows] = await db.query(countSql, params);
  const total = countRows[0]?.total || 0;

  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const listSql = `
    SELECT 
      a.*,
      c.course_name, c.slug AS course_slug,
      cm.title AS module_title,
      cl.title AS lesson_title
    FROM assessments a
    JOIN courses c ON c.id = a.course_id
    LEFT JOIN course_modules cm ON cm.id = a.module_id
    LEFT JOIN course_lessons cl ON cl.id = a.lesson_id
    ${whereClause}
    ORDER BY a.id DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(listSql, [...params, limit, offset]);

  return { items: rows, total, page, limit };
}

export async function updateAssessment(id, data, connection = null) {
  const db = connection || getPool();
  const allowed = [
    'module_id', 'lesson_id', 'title', 'description',
    'assessment_type', 'time_limit_minutes', 'passing_percentage',
    'max_attempts', 'is_randomized', 'show_results_immediately',
    'show_correct_answers', 'show_explanations', 'status'
  ];
  const updates = [];
  const params = [];

  for (const key of allowed) {
    if (data[key] !== undefined) {
      updates.push(`${key} = ?`);
      if (typeof data[key] === 'boolean') {
        params.push(data[key] ? 1 : 0);
      } else {
        params.push(data[key]);
      }
    }
  }

  if (updates.length === 0) return findAssessmentById(id, connection);

  params.push(Number(id));
  const sql = `UPDATE assessments SET ${updates.join(', ')} WHERE id = ?`;
  await db.query(sql, params);

  return findAssessmentById(id, connection);
}

export async function updateAssessmentStats(id, connection = null) {
  const db = connection || getPool();
  const sql = `
    UPDATE assessments a
    SET 
      questions_count = (
        SELECT COUNT(*) FROM assessment_questions aq WHERE aq.assessment_id = a.id
      ),
      total_marks = (
        SELECT COALESCE(SUM(COALESCE(aq.marks, q.marks)), 0.00)
        FROM assessment_questions aq
        JOIN questions q ON q.id = aq.question_id
        WHERE aq.assessment_id = a.id
      )
    WHERE a.id = ?
  `;
  await db.query(sql, [Number(id)]);
  return findAssessmentById(id, connection);
}

export async function archiveAssessment(id, connection = null) {
  const db = connection || getPool();
  await db.query(`UPDATE assessments SET status = 'archived' WHERE id = ?`, [Number(id)]);
  return findAssessmentById(id, connection);
}

// ---------------------------------------------------------------------------
// Questions CRUD (Question Bank)
// ---------------------------------------------------------------------------

export async function createQuestion(data, connection = null) {
  const db = connection || getPool();
  const sql = `
    INSERT INTO questions (
      course_id, module_id, question_text, question_type,
      options, correct_answer, marks, explanation, difficulty,
      status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const [result] = await db.query(sql, [
    data.course_id ? Number(data.course_id) : null,
    data.module_id ? Number(data.module_id) : null,
    data.question_text,
    data.question_type,
    safeJsonStringify(data.options),
    safeJsonStringify(data.correct_answer),
    data.marks !== undefined ? Number(data.marks) : 1.00,
    data.explanation || null,
    data.difficulty || 'medium',
    data.status || 'active',
    data.created_by ? Number(data.created_by) : null,
  ]);

  return findQuestionById(result.insertId, connection);
}

export async function findQuestionById(id, connection = null) {
  const db = connection || getPool();
  const sql = `SELECT * FROM questions WHERE id = ? LIMIT 1`;
  const [rows] = await db.query(sql, [Number(id)]);
  if (!rows || rows.length === 0) return null;
  const q = { ...rows[0] };
  q.options = safeJsonParse(q.options, []);
  q.correct_answer = safeJsonParse(q.correct_answer, null);
  return q;
}

export async function findQuestions(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = [];
  const params = [];

  if (filters.course_id) {
    conditions.push('q.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (filters.module_id) {
    conditions.push('q.module_id = ?');
    params.push(Number(filters.module_id));
  }
  if (filters.question_type) {
    conditions.push('q.question_type = ?');
    params.push(filters.question_type);
  }
  if (filters.difficulty) {
    conditions.push('q.difficulty = ?');
    params.push(filters.difficulty);
  }
  if (filters.status) {
    conditions.push('q.status = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    conditions.push('q.question_text LIKE ?');
    params.push(`%${filters.search.trim()}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countSql = `SELECT COUNT(*) AS total FROM questions q ${whereClause}`;
  const [countRows] = await db.query(countSql, params);
  const total = countRows[0]?.total || 0;

  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 50;
  const offset = (page - 1) * limit;

  const listSql = `
    SELECT q.*, c.course_name
    FROM questions q
    LEFT JOIN courses c ON c.id = q.course_id
    ${whereClause}
    ORDER BY q.id DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(listSql, [...params, limit, offset]);

  const items = rows.map(r => ({
    ...r,
    options: safeJsonParse(r.options, []),
    correct_answer: safeJsonParse(r.correct_answer, null),
  }));

  return { items, total, page, limit };
}

export async function updateQuestion(id, data, connection = null) {
  const db = connection || getPool();
  const allowed = [
    'course_id', 'module_id', 'question_text', 'question_type',
    'options', 'correct_answer', 'marks', 'explanation', 'difficulty', 'status'
  ];
  const updates = [];
  const params = [];

  for (const key of allowed) {
    if (data[key] !== undefined) {
      updates.push(`${key} = ?`);
      if (key === 'options' || key === 'correct_answer') {
        params.push(safeJsonStringify(data[key]));
      } else {
        params.push(data[key]);
      }
    }
  }

  if (updates.length === 0) return findQuestionById(id, connection);

  params.push(Number(id));
  const sql = `UPDATE questions SET ${updates.join(', ')} WHERE id = ?`;
  await db.query(sql, params);

  return findQuestionById(id, connection);
}

export async function archiveQuestion(id, connection = null) {
  const db = connection || getPool();
  await db.query(`UPDATE questions SET status = 'archived' WHERE id = ?`, [Number(id)]);
  return findQuestionById(id, connection);
}

// ---------------------------------------------------------------------------
// Assessment Questions Linking & Reordering
// ---------------------------------------------------------------------------

export async function assignQuestionsToAssessment(assessmentId, questionsList, connection = null) {
  const db = connection || getPool();
  for (const q of questionsList) {
    const sql = `
      INSERT INTO assessment_questions (assessment_id, question_id, display_order, marks)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        display_order = VALUES(display_order),
        marks = VALUES(marks)
    `;
    await db.query(sql, [
      Number(assessmentId),
      Number(q.question_id),
      q.display_order ? Number(q.display_order) : 1,
      q.marks !== undefined && q.marks !== null ? Number(q.marks) : null,
    ]);
  }
  await updateAssessmentStats(assessmentId, connection);
  return getAssessmentQuestions(assessmentId, {}, connection);
}

export async function removeQuestionFromAssessment(assessmentId, questionId, connection = null) {
  const db = connection || getPool();
  await db.query(
    `DELETE FROM assessment_questions WHERE assessment_id = ? AND question_id = ?`,
    [Number(assessmentId), Number(questionId)]
  );
  await updateAssessmentStats(assessmentId, connection);
  return true;
}

export async function getAssessmentQuestions(assessmentId, options = {}, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      q.id AS question_id, q.course_id, q.module_id, q.question_text, q.question_type,
      q.options, q.correct_answer, q.explanation, q.difficulty, q.status,
      COALESCE(aq.marks, q.marks) AS marks,
      aq.display_order
    FROM assessment_questions aq
    JOIN questions q ON q.id = aq.question_id
    WHERE aq.assessment_id = ? AND q.status = 'active'
    ORDER BY aq.display_order ASC
  `;
  const [rows] = await db.query(sql, [Number(assessmentId)]);
  let items = rows.map(r => ({
    ...r,
    options: safeJsonParse(r.options, []),
    correct_answer: safeJsonParse(r.correct_answer, null),
  }));

  if (options.shuffle) {
    // Fisher-Yates shuffle
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
  }

  return items;
}

export async function reorderAssessmentQuestions(assessmentId, orderList, connection = null) {
  const db = connection || getPool();
  for (const item of orderList) {
    await db.query(
      `UPDATE assessment_questions SET display_order = ? WHERE assessment_id = ? AND question_id = ?`,
      [Number(item.display_order), Number(assessmentId), Number(item.question_id)]
    );
  }
  return getAssessmentQuestions(assessmentId, {}, connection);
}

// ---------------------------------------------------------------------------
// Student Attempts Lifecycle
// ---------------------------------------------------------------------------

export async function findActiveAttempt(userId, assessmentId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT att.*, a.time_limit_minutes, a.passing_percentage, a.total_marks AS assessment_total_marks
    FROM assessment_attempts att
    JOIN assessments a ON a.id = att.assessment_id
    WHERE att.user_id = ? AND att.assessment_id = ? AND att.status = 'in_progress'
    ORDER BY att.id DESC
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(assessmentId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function countUserAttempts(userId, assessmentId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT COUNT(*) AS total_attempts
    FROM assessment_attempts
    WHERE user_id = ? AND assessment_id = ? AND status != 'abandoned'
  `;
  const [rows] = await db.query(sql, [Number(userId), Number(assessmentId)]);
  return rows[0]?.total_attempts || 0;
}

export async function createAttempt(data, connection = null) {
  const db = connection || getPool();
  const sql = `
    INSERT INTO assessment_attempts (
      assessment_id, user_id, attempt_number, status,
      started_at, expires_at, total_marks, passing_marks
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const [result] = await db.query(sql, [
    Number(data.assessment_id),
    Number(data.user_id),
    Number(data.attempt_number) || 1,
    data.status || 'in_progress',
    data.started_at,
    data.expires_at || null,
    data.total_marks || 0.00,
    data.passing_marks || 0.00,
  ]);

  return findAttemptById(result.insertId, connection);
}

export async function findAttemptById(attemptId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      att.*,
      a.title AS assessment_title, a.assessment_type, a.time_limit_minutes,
      a.passing_percentage, a.show_results_immediately, a.show_correct_answers, a.show_explanations,
      c.id AS course_id, c.course_name, c.slug AS course_slug
    FROM assessment_attempts att
    JOIN assessments a ON a.id = att.assessment_id
    JOIN courses c ON c.id = a.course_id
    WHERE att.id = ?
    LIMIT 1
  `;
  const [rows] = await db.query(sql, [Number(attemptId)]);
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

export async function updateAttemptStatus(attemptId, updateData, connection = null) {
  const db = connection || getPool();
  const allowed = [
    'status', 'submitted_at', 'total_marks', 'passing_marks',
    'score_obtained', 'percentage', 'is_passed'
  ];
  const updates = [];
  const params = [];

  for (const key of allowed) {
    if (updateData[key] !== undefined) {
      updates.push(`${key} = ?`);
      if (typeof updateData[key] === 'boolean') {
        params.push(updateData[key] ? 1 : 0);
      } else {
        params.push(updateData[key]);
      }
    }
  }

  if (updates.length === 0) return findAttemptById(attemptId, connection);

  params.push(Number(attemptId));
  const sql = `UPDATE assessment_attempts SET ${updates.join(', ')} WHERE id = ?`;
  await db.query(sql, params);

  return findAttemptById(attemptId, connection);
}

export async function findUserAttempts(userId, filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['att.user_id = ?'];
  const params = [Number(userId)];

  if (filters.course_id) {
    conditions.push('a.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (filters.assessment_id) {
    conditions.push('att.assessment_id = ?');
    params.push(Number(filters.assessment_id));
  }
  if (filters.status) {
    conditions.push('att.status = ?');
    params.push(filters.status);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const countSql = `
    SELECT COUNT(*) AS total
    FROM assessment_attempts att
    JOIN assessments a ON a.id = att.assessment_id
    ${whereClause}
  `;
  const [countRows] = await db.query(countSql, params);
  const total = countRows[0]?.total || 0;

  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const listSql = `
    SELECT 
      att.*,
      a.title AS assessment_title, a.assessment_type, a.time_limit_minutes,
      a.passing_percentage, a.show_results_immediately, a.show_correct_answers, a.show_explanations,
      c.id AS course_id, c.course_name, c.slug AS course_slug
    FROM assessment_attempts att
    JOIN assessments a ON a.id = att.assessment_id
    JOIN courses c ON c.id = a.course_id
    ${whereClause}
    ORDER BY att.id DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(listSql, [...params, limit, offset]);

  return { items: rows, total, page, limit };
}

// ---------------------------------------------------------------------------
// Student Answers & Evaluation
// ---------------------------------------------------------------------------

export async function saveStudentAnswer(attemptId, questionId, studentAnswer, connection = null) {
  const db = connection || getPool();
  const sql = `
    INSERT INTO student_answers (attempt_id, question_id, student_answer)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE
      student_answer = VALUES(student_answer),
      updated_at = CURRENT_TIMESTAMP
  `;
  await db.query(sql, [
    Number(attemptId),
    Number(questionId),
    safeJsonStringify(studentAnswer),
  ]);
  return true;
}

export async function getAttemptAnswers(attemptId, connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT 
      sa.*,
      q.question_text, q.question_type, q.options, q.correct_answer, q.explanation,
      COALESCE(aq.marks, q.marks) AS question_marks
    FROM student_answers sa
    JOIN questions q ON q.id = sa.question_id
    JOIN assessment_attempts att ON att.id = sa.attempt_id
    LEFT JOIN assessment_questions aq ON aq.assessment_id = att.assessment_id AND aq.question_id = q.id
    WHERE sa.attempt_id = ?
  `;
  const [rows] = await db.query(sql, [Number(attemptId)]);
  return rows.map(r => ({
    ...r,
    options: safeJsonParse(r.options, []),
    correct_answer: safeJsonParse(r.correct_answer, null),
    student_answer: safeJsonParse(r.student_answer, null),
  }));
}

export async function recordAnswerEvaluation(attemptId, questionId, evalData, connection = null) {
  const db = connection || getPool();
  const sql = `
    UPDATE student_answers
    SET 
      is_evaluated = ?,
      is_correct = ?,
      marks_awarded = ?,
      instructor_feedback = ?,
      evaluated_by = ?,
      evaluated_at = ?
    WHERE attempt_id = ? AND question_id = ?
  `;
  await db.query(sql, [
    evalData.is_evaluated ? 1 : 0,
    evalData.is_correct === null || evalData.is_correct === undefined ? null : (evalData.is_correct ? 1 : 0),
    Number(evalData.marks_awarded) || 0.00,
    evalData.instructor_feedback || null,
    evalData.evaluated_by ? Number(evalData.evaluated_by) : null,
    evalData.evaluated_at || new Date(),
    Number(attemptId),
    Number(questionId),
  ]);
  return true;
}
