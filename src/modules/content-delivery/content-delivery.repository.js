import { getPool } from '../../config/db.js';

// ---------------------------------------------------------------------------
// 0. Authorization & Relationship Verification Queries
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
    `SELECT id, batch_id, enrollment_status, access_expires_at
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
  return {
    enrolled: true,
    status: r.enrollment_status,
    batch_id: r.batch_id ? Number(r.batch_id) : null,
  };
}

export async function getLessonWithCourseInfo(lessonId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT cl.id AS lesson_id,
            cl.title AS lesson_title,
            cl.description AS lesson_description,
            cl.lesson_type,
            cl.content_url,
            cl.duration_seconds,
            cl.is_preview,
            cl.is_published AS lesson_is_published,
            cl.display_order AS lesson_display_order,
            cm.id AS module_id,
            cm.title AS module_title,
            cm.is_published AS module_is_published,
            cm.display_order AS module_display_order,
            c.id AS course_id,
            c.title AS course_name,
            c.instructor_id AS course_instructor_id,
            c.is_published AS course_is_published
     FROM course_lessons cl
     JOIN course_modules cm ON cl.module_id = cm.id
     JOIN courses c ON cm.course_id = c.id
     WHERE cl.id = ?
     LIMIT 1`,
    [Number(lessonId)]
  );
  return rows[0] || null;
}

export async function getModuleById(moduleId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT cm.*, c.title AS course_name, c.instructor_id
     FROM course_modules cm
     JOIN courses c ON cm.course_id = c.id
     WHERE cm.id = ? LIMIT 1`,
    [Number(moduleId)]
  );
  return rows[0] || null;
}

export async function getLessonById(lessonId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT cl.*, cm.course_id
     FROM course_lessons cl
     JOIN course_modules cm ON cl.module_id = cm.id
     WHERE cl.id = ? LIMIT 1`,
    [Number(lessonId)]
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// 1. Module Management Queries
// ---------------------------------------------------------------------------

export async function createModule(courseId, data, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO course_modules (course_id, title, description, display_order, is_published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
    [
      Number(courseId),
      data.title,
      data.description || null,
      data.display_order || 0,
      data.is_published !== undefined ? (data.is_published ? 1 : 0) : 1,
    ]
  );
  return res.insertId;
}

export async function updateModule(moduleId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  if (updates.title !== undefined) {
    fields.push('title = ?');
    params.push(updates.title);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?');
    params.push(updates.description);
  }
  if (updates.is_published !== undefined) {
    fields.push('is_published = ?');
    params.push(updates.is_published ? 1 : 0);
  }
  if (updates.display_order !== undefined) {
    fields.push('display_order = ?');
    params.push(Number(updates.display_order));
  }

  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(moduleId));

  const [res] = await db.query(
    `UPDATE course_modules SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
  return res.affectedRows > 0;
}

export async function deleteModule(moduleId, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(`DELETE FROM course_modules WHERE id = ?`, [Number(moduleId)]);
  return res.affectedRows > 0;
}

export async function reorderModules(courseId, moduleIds = [], connection = null) {
  const db = connection || getPool();
  for (let i = 0; i < moduleIds.length; i++) {
    await db.query(
      `UPDATE course_modules SET display_order = ?, updated_at = NOW() WHERE id = ? AND course_id = ?`,
      [i + 1, Number(moduleIds[i]), Number(courseId)]
    );
  }
  return true;
}

export async function listModulesForCourse(courseId, includeUnpublished = false, connection = null) {
  const db = connection || getPool();
  const conditions = ['course_id = ?'];
  const params = [Number(courseId)];

  if (!includeUnpublished) {
    conditions.push('is_published = 1');
  }

  const [rows] = await db.query(
    `SELECT * FROM course_modules WHERE ${conditions.join(' AND ')} ORDER BY display_order ASC, id ASC`,
    params
  );
  return rows;
}

// ---------------------------------------------------------------------------
// 2. Lesson Management Queries
// ---------------------------------------------------------------------------

export async function createLesson(moduleId, data, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO course_lessons (
       module_id, title, description, lesson_type, content_url,
       duration_seconds, is_preview, is_published, display_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [
      Number(moduleId),
      data.title,
      data.description || null,
      data.lesson_type || 'video',
      data.content_url || null,
      data.duration_seconds || 0,
      data.is_preview ? 1 : 0,
      data.is_published !== undefined ? (data.is_published ? 1 : 0) : 1,
      data.display_order || 0,
    ]
  );
  return res.insertId;
}

export async function updateLesson(lessonId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  const allowed = [
    'title',
    'description',
    'lesson_type',
    'content_url',
    'duration_seconds',
    'is_preview',
    'is_published',
    'display_order',
  ];

  for (const col of allowed) {
    if (updates[col] !== undefined) {
      if (col === 'is_preview' || col === 'is_published') {
        fields.push(`${col} = ?`);
        params.push(updates[col] ? 1 : 0);
      } else {
        fields.push(`${col} = ?`);
        params.push(updates[col]);
      }
    }
  }

  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(lessonId));

  const [res] = await db.query(
    `UPDATE course_lessons SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
  return res.affectedRows > 0;
}

export async function deleteLesson(lessonId, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(`DELETE FROM course_lessons WHERE id = ?`, [Number(lessonId)]);
  return res.affectedRows > 0;
}

export async function reorderLessons(moduleId, lessonIds = [], connection = null) {
  const db = connection || getPool();
  for (let i = 0; i < lessonIds.length; i++) {
    await db.query(
      `UPDATE course_lessons SET display_order = ?, updated_at = NOW() WHERE id = ? AND module_id = ?`,
      [i + 1, Number(lessonIds[i]), Number(moduleId)]
    );
  }
  return true;
}

export async function listLessonsForModule(moduleId, includeUnpublished = false, connection = null) {
  const db = connection || getPool();
  const conditions = ['module_id = ?'];
  const params = [Number(moduleId)];

  if (!includeUnpublished) {
    conditions.push('is_published = 1');
  }

  const [rows] = await db.query(
    `SELECT * FROM course_lessons WHERE ${conditions.join(' AND ')} ORDER BY display_order ASC, id ASC`,
    params
  );
  return rows;
}

// ---------------------------------------------------------------------------
// 3. Lesson Video Metadata Queries
// ---------------------------------------------------------------------------

export async function upsertVideoMetadata(lessonId, data, connection = null) {
  const db = connection || getPool();
  await db.query(
    `INSERT INTO lesson_video_metadata (
       lesson_id, provider, video_key, playback_url, thumbnail_url,
       duration_seconds, captions_url, captions_language, resolution,
       completion_threshold_percentage, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       provider = VALUES(provider),
       video_key = VALUES(video_key),
       playback_url = VALUES(playback_url),
       thumbnail_url = VALUES(thumbnail_url),
       duration_seconds = VALUES(duration_seconds),
       captions_url = VALUES(captions_url),
       captions_language = VALUES(captions_language),
       resolution = VALUES(resolution),
       completion_threshold_percentage = VALUES(completion_threshold_percentage),
       updated_at = NOW()`,
    [
      Number(lessonId),
      data.provider || 'custom',
      data.video_key || null,
      data.playback_url,
      data.thumbnail_url || null,
      Number(data.duration_seconds || 0),
      data.captions_url || null,
      data.captions_language || 'en',
      data.resolution || '1080p',
      Number(data.completion_threshold_percentage || 80.0),
    ]
  );

  // Synchronize duration on course_lessons
  if (data.duration_seconds) {
    await db.query(`UPDATE course_lessons SET duration_seconds = ? WHERE id = ?`, [
      Number(data.duration_seconds),
      Number(lessonId),
    ]);
  }

  return getVideoMetadata(lessonId, connection);
}

export async function getVideoMetadata(lessonId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT * FROM lesson_video_metadata WHERE lesson_id = ? LIMIT 1`,
    [Number(lessonId)]
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// 4. Lesson Content Blocks Queries
// ---------------------------------------------------------------------------

export async function createLessonContent(lessonId, data, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO lesson_contents (
       lesson_id, content_type, title, body, is_required, display_order, is_published, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [
      Number(lessonId),
      data.content_type || 'article',
      data.title,
      data.body || null,
      data.is_required !== undefined ? (data.is_required ? 1 : 0) : 1,
      data.display_order || 1,
      data.is_published !== undefined ? (data.is_published ? 1 : 0) : 1,
    ]
  );
  return res.insertId;
}

export async function updateLessonContent(contentId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  const allowed = ['title', 'body', 'content_type', 'is_required', 'is_published', 'display_order'];
  for (const col of allowed) {
    if (updates[col] !== undefined) {
      if (col === 'is_required' || col === 'is_published') {
        fields.push(`${col} = ?`);
        params.push(updates[col] ? 1 : 0);
      } else {
        fields.push(`${col} = ?`);
        params.push(updates[col]);
      }
    }
  }

  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(contentId));

  const [res] = await db.query(
    `UPDATE lesson_contents SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
  return res.affectedRows > 0;
}

export async function deleteLessonContent(contentId, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(`DELETE FROM lesson_contents WHERE id = ?`, [Number(contentId)]);
  return res.affectedRows > 0;
}

export async function listLessonContents(lessonId, includeUnpublished = false, connection = null) {
  const db = connection || getPool();
  const conditions = ['lesson_id = ?'];
  const params = [Number(lessonId)];

  if (!includeUnpublished) {
    conditions.push('is_published = 1');
  }

  const [rows] = await db.query(
    `SELECT * FROM lesson_contents WHERE ${conditions.join(' AND ')} ORDER BY display_order ASC, id ASC`,
    params
  );
  return rows;
}

// ---------------------------------------------------------------------------
// 5. Lesson Resources Queries
// ---------------------------------------------------------------------------

export async function createResource(lessonId, data, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(
    `INSERT INTO lesson_resources (
       lesson_id, title, resource_type, file_name, file_path,
       file_size_bytes, mime_type, external_url, is_downloadable, display_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [
      Number(lessonId),
      data.title,
      data.resource_type || 'pdf',
      data.file_name || null,
      data.file_path || null,
      data.file_size_bytes || 0,
      data.mime_type || null,
      data.external_url || null,
      data.is_downloadable !== undefined ? (data.is_downloadable ? 1 : 0) : 1,
      data.display_order || 1,
    ]
  );
  return res.insertId;
}

export async function getResourceById(resourceId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(`SELECT * FROM lesson_resources WHERE id = ? LIMIT 1`, [
    Number(resourceId),
  ]);
  return rows[0] || null;
}

export async function updateResource(resourceId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  const allowed = ['title', 'resource_type', 'file_name', 'file_path', 'file_size_bytes', 'mime_type', 'external_url', 'is_downloadable', 'display_order'];
  for (const col of allowed) {
    if (updates[col] !== undefined) {
      if (col === 'is_downloadable') {
        fields.push(`${col} = ?`);
        params.push(updates[col] ? 1 : 0);
      } else {
        fields.push(`${col} = ?`);
        params.push(updates[col]);
      }
    }
  }

  if (fields.length === 0) return false;
  fields.push('updated_at = NOW()');
  params.push(Number(resourceId));

  const [res] = await db.query(
    `UPDATE lesson_resources SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
  return res.affectedRows > 0;
}

export async function deleteResource(resourceId, connection = null) {
  const db = connection || getPool();
  const [res] = await db.query(`DELETE FROM lesson_resources WHERE id = ?`, [Number(resourceId)]);
  return res.affectedRows > 0;
}

export async function listResourcesForLesson(lessonId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT * FROM lesson_resources WHERE lesson_id = ? ORDER BY display_order ASC, id ASC`,
    [Number(lessonId)]
  );
  return rows;
}

// ---------------------------------------------------------------------------
// 6. Video Playback Progress & Lesson Completion
// ---------------------------------------------------------------------------

export async function getVideoProgress(userId, lessonId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT * FROM lesson_video_progress WHERE user_id = ? AND lesson_id = ? LIMIT 1`,
    [Number(userId), Number(lessonId)]
  );
  return rows[0] || null;
}

export async function upsertVideoProgress(userId, lessonId, progressData, connection = null) {
  const db = connection || getPool();
  const now = new Date();

  await db.query(
    `INSERT INTO lesson_video_progress (
       user_id, lesson_id, last_position_seconds, max_watched_position_seconds,
       watched_seconds, watch_percentage, is_completed, completed_at, last_heartbeat_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       last_position_seconds = VALUES(last_position_seconds),
       max_watched_position_seconds = GREATEST(max_watched_position_seconds, VALUES(max_watched_position_seconds)),
       watched_seconds = VALUES(watched_seconds),
       watch_percentage = VALUES(watch_percentage),
       is_completed = CASE WHEN is_completed = 1 THEN 1 ELSE VALUES(is_completed) END,
       completed_at = CASE WHEN is_completed = 1 THEN completed_at ELSE VALUES(completed_at) END,
       last_heartbeat_at = VALUES(last_heartbeat_at),
       updated_at = NOW()`,
    [
      Number(userId),
      Number(lessonId),
      Number(progressData.last_position_seconds || 0),
      Number(progressData.max_watched_position_seconds || 0),
      Number(progressData.watched_seconds || 0),
      Number(progressData.watch_percentage || 0),
      progressData.is_completed ? 1 : 0,
      progressData.completed_at || null,
      now,
    ]
  );

  // Synchronize Phase 6 lesson_progress table
  await db.query(
    `INSERT INTO lesson_progress (user_id, lesson_id, completed, last_position_seconds, created_at, updated_at)
     VALUES (?, ?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       completed = CASE WHEN completed = 1 THEN 1 ELSE VALUES(completed) END,
       last_position_seconds = VALUES(last_position_seconds),
       updated_at = NOW()`,
    [
      Number(userId),
      Number(lessonId),
      progressData.is_completed ? 1 : 0,
      Number(progressData.last_position_seconds || 0),
    ]
  );

  return getVideoProgress(userId, lessonId, connection);
}

export async function markLessonProgressCompleted(userId, lessonId, position = 0, connection = null) {
  const db = connection || getPool();
  const now = new Date();

  // Mark video progress
  await db.query(
    `INSERT INTO lesson_video_progress (
       user_id, lesson_id, last_position_seconds, max_watched_position_seconds,
       watched_seconds, watch_percentage, is_completed, completed_at, last_heartbeat_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, 100.00, 1, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       is_completed = 1,
       completed_at = COALESCE(completed_at, VALUES(completed_at)),
       last_position_seconds = VALUES(last_position_seconds),
       last_heartbeat_at = VALUES(last_heartbeat_at),
       updated_at = NOW()`,
    [Number(userId), Number(lessonId), Number(position), Number(position), Number(position), now, now]
  );

  // Mark Phase 6 lesson_progress
  await db.query(
    `INSERT INTO lesson_progress (user_id, lesson_id, completed, last_position_seconds, created_at, updated_at)
     VALUES (?, ?, 1, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE completed = 1, last_position_seconds = VALUES(last_position_seconds), updated_at = NOW()`,
    [Number(userId), Number(lessonId), Number(position)]
  );

  return true;
}

export async function checkAndUpdateCourseCompletion(userId, courseId, connection = null) {
  const db = connection || getPool();

  const [lessonCountRows] = await db.query(
    `SELECT COUNT(cl.id) AS total_lessons
     FROM course_lessons cl
     JOIN course_modules cm ON cl.module_id = cm.id
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1`,
    [Number(courseId)]
  );
  const totalLessons = Number(lessonCountRows[0]?.total_lessons || 0);

  const [completedCountRows] = await db.query(
    `SELECT COUNT(lp.id) AS completed_lessons
     FROM lesson_progress lp
     JOIN course_lessons cl ON lp.lesson_id = cl.id
     JOIN course_modules cm ON cl.module_id = cm.id
     WHERE cm.course_id = ? AND lp.user_id = ? AND lp.completed = 1
       AND cl.is_published = 1 AND cm.is_published = 1`,
    [Number(courseId), Number(userId)]
  );
  const completedLessons = Number(completedCountRows[0]?.completed_lessons || 0);

  const [unpassedRows] = await db.query(
    `SELECT COUNT(*) AS unpassed_required
     FROM assessments a
     WHERE a.course_id = ? AND a.status = 'published'
       AND a.assessment_type IN ('final_assessment', 'module_test')
       AND NOT EXISTS (
         SELECT 1 FROM assessment_attempts att
         WHERE att.assessment_id = a.id
           AND att.user_id = ?
           AND att.status = 'evaluated'
           AND att.is_passed = 1
       )`,
    [Number(courseId), Number(userId)]
  );
  const unpassedRequired = Number(unpassedRows[0]?.unpassed_required || 0);

  const isCompleted = totalLessons > 0 && completedLessons >= totalLessons && unpassedRequired === 0;

  if (isCompleted) {
    await db.query(
      `UPDATE course_enrollments
       SET enrollment_status = 'completed', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW()
       WHERE user_id = ? AND course_id = ? AND enrollment_status = 'active'`,
      [Number(userId), Number(courseId)]
    );
  }

  return { is_completed: isCompleted, total_lessons: totalLessons, completed_lessons: completedLessons };
}

export async function recordLearningActivity(activityData, connection = null) {
  const db = connection || getPool();
  try {
    const detailsStr = activityData.details ? JSON.stringify(activityData.details) : null;
    await db.query(
      `INSERT INTO learning_activity_logs (
         user_id, action, course_id, lesson_id, course_name, lesson_title, details, ip_address, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        Number(activityData.userId),
        activityData.action,
        activityData.courseId ? Number(activityData.courseId) : null,
        activityData.lessonId ? Number(activityData.lessonId) : null,
        activityData.courseName || null,
        activityData.lessonTitle || null,
        detailsStr,
        activityData.ipAddress || null,
      ]
    );
  } catch (err) {
    // Non-blocking log
  }
}

// ---------------------------------------------------------------------------
// 7. Curriculum Structure Delivery
// ---------------------------------------------------------------------------

export async function getStudentCourseCurriculum(userId, courseId, connection = null) {
  const db = connection || getPool();

  const [modules] = await db.query(
    `SELECT cm.id, cm.title, cm.description, cm.display_order
     FROM course_modules cm
     WHERE cm.course_id = ? AND cm.is_published = 1
     ORDER BY cm.display_order ASC, cm.id ASC`,
    [Number(courseId)]
  );

  const [lessons] = await db.query(
    `SELECT cl.id, cl.module_id, cl.title, cl.description, cl.lesson_type,
            cl.duration_seconds, cl.is_preview, cl.display_order,
            COALESCE(lp.completed, 0) AS is_completed,
            COALESCE(lp.last_position_seconds, 0) AS last_position_seconds,
            COALESCE(lvp.watch_percentage, 0.00) AS watch_percentage
     FROM course_lessons cl
     JOIN course_modules cm ON cl.module_id = cm.id
     LEFT JOIN lesson_progress lp ON lp.lesson_id = cl.id AND lp.user_id = ?
     LEFT JOIN lesson_video_progress lvp ON lvp.lesson_id = cl.id AND lvp.user_id = ?
     WHERE cm.course_id = ? AND cl.is_published = 1 AND cm.is_published = 1
     ORDER BY cl.display_order ASC, cl.id ASC`,
    [Number(userId), Number(userId), Number(courseId)]
  );

  const totalLessons = lessons.length;
  const completedLessons = lessons.filter((l) => Boolean(l.is_completed)).length;
  const progressPct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

  // Group lessons under modules
  const curriculum = modules.map((m) => {
    const moduleLessons = lessons.filter((l) => l.module_id === m.id);
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      display_order: m.display_order,
      lessons: moduleLessons.map((l) => ({
        id: l.id,
        title: l.title,
        description: l.description,
        lesson_type: l.lesson_type,
        duration_seconds: l.duration_seconds,
        is_preview: Boolean(l.is_preview),
        is_completed: Boolean(l.is_completed),
        last_position_seconds: l.last_position_seconds,
        watch_percentage: Number(l.watch_percentage),
      })),
    };
  });

  return {
    course_id: Number(courseId),
    total_lessons: totalLessons,
    completed_lessons: completedLessons,
    progress_percentage: progressPct,
    curriculum,
  };
}

// ---------------------------------------------------------------------------
// 8. Content Analytics Queries
// ---------------------------------------------------------------------------

export async function getCourseContentAnalytics(courseId, connection = null) {
  const db = connection || getPool();

  const [summaryRows] = await db.query(
    `SELECT COUNT(DISTINCT cm.id) AS total_modules,
            COUNT(DISTINCT cl.id) AS total_lessons,
            SUM(cl.duration_seconds) AS total_duration_seconds
     FROM course_modules cm
     LEFT JOIN course_lessons cl ON cl.module_id = cm.id
     WHERE cm.course_id = ?`,
    [Number(courseId)]
  );

  const [lessonAnalytics] = await db.query(
    `SELECT cl.id AS lesson_id,
            cl.title AS lesson_title,
            cl.lesson_type,
            cl.duration_seconds,
            COUNT(DISTINCT lvp.user_id) AS unique_viewers,
            SUM(CASE WHEN lvp.is_completed = 1 THEN 1 ELSE 0 END) AS completions,
            AVG(lvp.watch_percentage) AS avg_watch_percentage,
            AVG(lvp.watched_seconds) AS avg_watched_seconds
     FROM course_lessons cl
     JOIN course_modules cm ON cl.module_id = cm.id
     LEFT JOIN lesson_video_progress lvp ON lvp.lesson_id = cl.id
     WHERE cm.course_id = ?
     GROUP BY cl.id
     ORDER BY cl.display_order ASC`,
    [Number(courseId)]
  );

  const summary = summaryRows[0] || {};
  return {
    course_id: Number(courseId),
    total_modules: Number(summary.total_modules || 0),
    total_lessons: Number(summary.total_lessons || 0),
    total_video_duration_minutes: Math.round(Number(summary.total_duration_seconds || 0) / 60),
    lessons: lessonAnalytics.map((l) => ({
      lesson_id: l.lesson_id,
      title: l.lesson_title,
      lesson_type: l.lesson_type,
      duration_seconds: l.duration_seconds,
      unique_viewers: Number(l.unique_viewers || 0),
      completions: Number(l.completions || 0),
      avg_watch_percentage: Number(Number(l.avg_watch_percentage || 0).toFixed(1)),
      avg_watched_seconds: Math.round(Number(l.avg_watched_seconds || 0)),
    })),
  };
}

export async function getLessonAnalytics(lessonId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT COUNT(DISTINCT user_id) AS total_viewers,
            SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) AS total_completions,
            AVG(watch_percentage) AS avg_watch_percentage,
            AVG(watched_seconds) AS avg_watched_seconds
     FROM lesson_video_progress
     WHERE lesson_id = ?`,
    [Number(lessonId)]
  );

  const r = rows[0] || {};
  return {
    lesson_id: Number(lessonId),
    total_viewers: Number(r.total_viewers || 0),
    total_completions: Number(r.total_completions || 0),
    avg_watch_percentage: Number(Number(r.avg_watch_percentage || 0).toFixed(1)),
    avg_watched_seconds: Math.round(Number(r.avg_watched_seconds || 0)),
  };
}

export default {
  isInstructorAuthorizedForCourse,
  isStudentEnrolledInCourse,
  getLessonWithCourseInfo,
  getModuleById,
  getLessonById,
  createModule,
  updateModule,
  deleteModule,
  reorderModules,
  listModulesForCourse,
  createLesson,
  updateLesson,
  deleteLesson,
  reorderLessons,
  listLessonsForModule,
  upsertVideoMetadata,
  getVideoMetadata,
  createLessonContent,
  updateLessonContent,
  deleteLessonContent,
  listLessonContents,
  createResource,
  getResourceById,
  updateResource,
  deleteResource,
  listResourcesForLesson,
  getVideoProgress,
  upsertVideoProgress,
  markLessonProgressCompleted,
  checkAndUpdateCourseCompletion,
  recordLearningActivity,
  getStudentCourseCurriculum,
  getCourseContentAnalytics,
  getLessonAnalytics,
};
