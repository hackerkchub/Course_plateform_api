import { getPool } from '../../config/db.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { withTransaction } from './certificate.repository.js';

export { withTransaction };

function safeParseJson(raw, fallback = null) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function hydrateTemplateRow(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    is_default: Boolean(row.is_default),
    active_version_id: row.active_version_id ? Number(row.active_version_id) : null,
    active_version_number: row.active_version_number ? Number(row.active_version_number) : null,
    versions_count: row.versions_count !== undefined ? Number(row.versions_count) : undefined,
    mapped_courses_count:
      row.mapped_courses_count !== undefined ? Number(row.mapped_courses_count) : undefined,
  };
}

function hydrateVersionRow(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    template_id: Number(row.template_id),
    version_number: Number(row.version_number),
    schema_version: Number(row.schema_version),
    page_width_pt: Number(row.page_width_pt),
    page_height_pt: Number(row.page_height_pt),
    font_config_json: safeParseJson(row.font_config_json, null),
    placeholder_config_json: safeParseJson(row.placeholder_config_json, null),
    qr_config_json: safeParseJson(row.qr_config_json, null),
    layout_config_json: safeParseJson(row.layout_config_json, {}),
  };
}

function hydrateMappingRow(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    course_id: Number(row.course_id),
    template_id: Number(row.template_id),
    active_template_version_id: row.active_template_version_id
      ? Number(row.active_template_version_id)
      : null,
  };
}

// ---------------------------------------------------------------------------
// Templates CRUD
// ---------------------------------------------------------------------------

export async function findTemplateById(templateId, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const sql = `
    SELECT
      ct.*,
      ctv.version_number AS active_version_number,
      ctv.publication_status AS active_version_status,
      (SELECT COUNT(*) FROM certificate_template_versions v WHERE v.template_id = ct.id) AS versions_count,
      (SELECT COUNT(*) FROM course_certificate_mappings m WHERE m.template_id = ct.id AND m.mapping_status = 'active') AS mapped_courses_count
    FROM certificate_templates ct
    LEFT JOIN certificate_template_versions ctv ON ctv.id = ct.active_version_id
    WHERE ct.id = ? AND ct.deleted_at IS NULL
    LIMIT 1
    ${lockClause}
  `;
  const [rows] = await db.query(sql, [Number(templateId)]);
  return hydrateTemplateRow(rows?.[0] || null);
}

export async function findTemplateBySlug(slug, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT * FROM certificate_templates WHERE slug = ? AND deleted_at IS NULL LIMIT 1`,
    [String(slug).trim()]
  );
  return hydrateTemplateRow(rows?.[0] || null);
}

export async function findDefaultActiveTemplate(connection = null) {
  const db = connection || getPool();
  const sql = `
    SELECT
      ct.*,
      ctv.version_number AS active_version_number,
      ctv.publication_status AS active_version_status
    FROM certificate_templates ct
    LEFT JOIN certificate_template_versions ctv ON ctv.id = ct.active_version_id
    WHERE ct.is_default = 1 AND ct.status = 'active' AND ct.deleted_at IS NULL
    LIMIT 1
  `;
  const [rows] = await db.query(sql);
  return hydrateTemplateRow(rows?.[0] || null);
}

export async function findTemplates(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['ct.deleted_at IS NULL'];
  const params = [];

  if (filters.status) {
    conditions.push('ct.status = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    conditions.push('(ct.name LIKE ? OR ct.slug LIKE ?)');
    const term = `%${filters.search.trim()}%`;
    params.push(term, term);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM certificate_templates ct ${whereClause}`,
    params
  );
  const total = Number(countRows?.[0]?.total || 0);

  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const [rows] = await db.query(
    `SELECT
       ct.*,
       ctv.version_number AS active_version_number,
       ctv.publication_status AS active_version_status,
       (SELECT COUNT(*) FROM certificate_template_versions v WHERE v.template_id = ct.id) AS versions_count,
       (SELECT COUNT(*) FROM course_certificate_mappings m WHERE m.template_id = ct.id AND m.mapping_status = 'active') AS mapped_courses_count
     FROM certificate_templates ct
     LEFT JOIN certificate_template_versions ctv ON ctv.id = ct.active_version_id
     ${whereClause}
     ORDER BY ct.is_default DESC, ct.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: (rows || []).map(hydrateTemplateRow),
    total,
    page,
    limit,
  };
}

export async function createTemplate(data, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO certificate_templates
       (name, slug, description, status, is_default, active_version_id, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
    [
      data.name,
      data.slug,
      data.description || null,
      data.status || 'draft',
      data.is_default ? 1 : 0,
      data.created_by ? Number(data.created_by) : null,
      data.updated_by ? Number(data.updated_by) : null,
    ]
  );
  return findTemplateById(result.insertId, connection);
}

export async function clearOtherActiveDefaults(excludeTemplateId = 0, updatedBy = null, connection = null) {
  const db = connection || getPool();
  await db.query(
    `UPDATE certificate_templates
     SET is_default = 0, updated_by = COALESCE(?, updated_by), updated_at = CURRENT_TIMESTAMP
     WHERE is_default = 1 AND id != ?`,
    [updatedBy ? Number(updatedBy) : null, Number(excludeTemplateId || 0)]
  );
}

export async function updateTemplateMetadata(templateId, updates, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  if (updates.name !== undefined) {
    fields.push('name = ?');
    params.push(updates.name);
  }
  if (updates.slug !== undefined) {
    fields.push('slug = ?');
    params.push(updates.slug);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?');
    params.push(updates.description);
  }
  if (updates.status !== undefined) {
    fields.push('status = ?');
    params.push(updates.status);
  }
  if (updates.is_default !== undefined) {
    fields.push('is_default = ?');
    params.push(updates.is_default ? 1 : 0);
  }
  if (updates.active_version_id !== undefined) {
    fields.push('active_version_id = ?');
    params.push(updates.active_version_id ? Number(updates.active_version_id) : null);
  }
  if (updates.updated_by !== undefined) {
    fields.push('updated_by = ?');
    params.push(updates.updated_by ? Number(updates.updated_by) : null);
  }

  if (fields.length > 0) {
    fields.push('updated_at = CURRENT_TIMESTAMP');
    await db.query(
      `UPDATE certificate_templates SET ${fields.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
      [...params, Number(templateId)]
    );
  }

  return findTemplateById(templateId, connection);
}

// ---------------------------------------------------------------------------
// Template Versions CRUD & Publishing
// ---------------------------------------------------------------------------

export async function getNextVersionNumber(templateId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT COALESCE(MAX(version_number), 0) AS max_ver
     FROM certificate_template_versions
     WHERE template_id = ?`,
    [Number(templateId)]
  );
  return Number(rows?.[0]?.max_ver || 0) + 1;
}

export async function findVersionById(versionId, connection = null, { forUpdate = false } = {}) {
  const db = connection || getPool();
  const lockClause = forUpdate && connection ? 'FOR UPDATE' : '';
  const [rows] = await db.query(
    `SELECT * FROM certificate_template_versions WHERE id = ? LIMIT 1 ${lockClause}`,
    [Number(versionId)]
  );
  return hydrateVersionRow(rows?.[0] || null);
}

export async function findVersionsByTemplateId(templateId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT *
     FROM certificate_template_versions
     WHERE template_id = ?
     ORDER BY version_number DESC, id DESC`,
    [Number(templateId)]
  );
  return (rows || []).map(hydrateVersionRow);
}

export async function createTemplateVersion(data, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO certificate_template_versions (
       template_id, version_number, publication_status, schema_version,
       page_size, orientation, page_width_pt, page_height_pt,
       background_asset_path, font_config_json, placeholder_config_json,
       qr_config_json, layout_config_json, created_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      Number(data.template_id),
      Number(data.version_number),
      data.publication_status || 'draft',
      Number(data.schema_version || 1),
      data.page_size || 'A4',
      data.orientation || 'landscape',
      Number(data.page_width_pt || 842),
      Number(data.page_height_pt || 595),
      data.background_asset_path || null,
      data.font_config_json ? JSON.stringify(data.font_config_json) : null,
      data.placeholder_config_json ? JSON.stringify(data.placeholder_config_json) : null,
      data.qr_config_json ? JSON.stringify(data.qr_config_json) : null,
      JSON.stringify(data.layout_config_json),
      data.created_by ? Number(data.created_by) : null,
    ]
  );
  return findVersionById(result.insertId, connection);
}

export async function updateDraftVersion(templateId, versionId, data, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `UPDATE certificate_template_versions
     SET
       schema_version = ?,
       page_size = ?,
       orientation = ?,
       page_width_pt = ?,
       page_height_pt = ?,
       background_asset_path = ?,
       font_config_json = ?,
       placeholder_config_json = ?,
       qr_config_json = ?,
       layout_config_json = ?,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND template_id = ? AND publication_status = 'draft'`,
    [
      Number(data.schema_version || 1),
      data.page_size || 'A4',
      data.orientation || 'landscape',
      Number(data.page_width_pt || 842),
      Number(data.page_height_pt || 595),
      data.background_asset_path || null,
      data.font_config_json ? JSON.stringify(data.font_config_json) : null,
      data.placeholder_config_json ? JSON.stringify(data.placeholder_config_json) : null,
      data.qr_config_json ? JSON.stringify(data.qr_config_json) : null,
      JSON.stringify(data.layout_config_json),
      Number(versionId),
      Number(templateId),
    ]
  );
  return {
    affectedRows: Number(result?.affectedRows || 0),
    version: await findVersionById(versionId, connection),
  };
}

export async function supersedePublishedVersions(templateId, excludeVersionId, connection = null) {
  const db = connection || getPool();
  await db.query(
    `UPDATE certificate_template_versions
     SET publication_status = 'superseded', updated_at = CURRENT_TIMESTAMP
     WHERE template_id = ? AND publication_status = 'published' AND id != ?`,
    [Number(templateId), Number(excludeVersionId)]
  );
}

export async function markVersionPublished(templateId, versionId, publishedBy, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `UPDATE certificate_template_versions
     SET publication_status = 'published',
         published_at = COALESCE(published_at, NOW()),
         published_by = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND template_id = ? AND publication_status = 'draft'`,
    [publishedBy ? Number(publishedBy) : null, Number(versionId), Number(templateId)]
  );
  return {
    affectedRows: Number(result?.affectedRows || 0),
    version: await findVersionById(versionId, connection),
  };
}

// ---------------------------------------------------------------------------
// Course Mappings Repository
// ---------------------------------------------------------------------------

export async function findCourseById(courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT c.id, c.course_name, c.slug, c.status, COALESCE(cb.certificate_enabled, 0) AS certificate_enabled, cb.certificate_type
     FROM courses c
     LEFT JOIN course_benefits cb ON cb.course_id = c.id
     WHERE c.id = ? AND c.deleted_at IS NULL
     LIMIT 1`,
    [Number(courseId)]
  );
  return rows?.[0] || null;
}

export async function findCourseCertificateMapping(courseId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT
       ccm.*,
       ct.name AS template_name,
       ct.slug AS template_slug,
       ct.status AS template_status,
       ct.active_version_id AS template_active_version_id,
       COALESCE(ccm.active_template_version_id, ct.active_version_id) AS resolved_version_id
     FROM course_certificate_mappings ccm
     JOIN certificate_templates ct ON ct.id = ccm.template_id
     WHERE ccm.course_id = ? AND ct.deleted_at IS NULL
     LIMIT 1`,
    [Number(courseId)]
  );
  return hydrateMappingRow(rows?.[0] || null);
}

export async function findCourseMappings(filters = {}, connection = null) {
  const db = connection || getPool();
  const conditions = ['c.deleted_at IS NULL'];
  const params = [];

  if (filters.course_id) {
    conditions.push('ccm.course_id = ?');
    params.push(Number(filters.course_id));
  }
  if (filters.template_id) {
    conditions.push('ccm.template_id = ?');
    params.push(Number(filters.template_id));
  }
  if (filters.mapping_status) {
    conditions.push('ccm.mapping_status = ?');
    params.push(filters.mapping_status);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total
     FROM course_certificate_mappings ccm
     JOIN courses c ON c.id = ccm.course_id
     ${whereClause}`,
    params
  );
  const total = Number(countRows?.[0]?.total || 0);
  const page = Number(filters.page) || 1;
  const limit = Number(filters.limit) || 20;
  const offset = (page - 1) * limit;

  const [rows] = await db.query(
    `SELECT
       ccm.*,
       c.course_name,
       c.slug AS course_slug,
       COALESCE(cb.certificate_enabled, 0) AS certificate_enabled,
       ct.name AS template_name,
       ct.slug AS template_slug,
       ct.status AS template_status,
       ct.active_version_id AS template_active_version_id,
       ctv.version_number AS resolved_version_number,
       ctv.publication_status AS resolved_version_status
     FROM course_certificate_mappings ccm
     JOIN courses c ON c.id = ccm.course_id
     LEFT JOIN course_benefits cb ON cb.course_id = c.id
     JOIN certificate_templates ct ON ct.id = ccm.template_id
     LEFT JOIN certificate_template_versions ctv
       ON ctv.id = COALESCE(ccm.active_template_version_id, ct.active_version_id)
     ${whereClause}
     ORDER BY ccm.updated_at DESC, ccm.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: (rows || []).map(hydrateMappingRow),
    total,
    page,
    limit,
  };
}

export async function upsertCourseCertificateMapping(data, connection = null) {
  const db = connection || getPool();
  await db.query(
    `INSERT INTO course_certificate_mappings (
       course_id, template_id, active_template_version_id, issuance_policy, mapping_status, created_by, updated_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       template_id = VALUES(template_id),
       active_template_version_id = VALUES(active_template_version_id),
       issuance_policy = VALUES(issuance_policy),
       mapping_status = VALUES(mapping_status),
       updated_by = VALUES(updated_by),
       updated_at = CURRENT_TIMESTAMP`,
    [
      Number(data.course_id),
      Number(data.template_id),
      data.active_template_version_id ? Number(data.active_template_version_id) : null,
      data.issuance_policy || 'auto',
      data.mapping_status || 'active',
      data.actor_id ? Number(data.actor_id) : null,
      data.actor_id ? Number(data.actor_id) : null,
    ]
  );
  return findCourseCertificateMapping(data.course_id, connection);
}

export async function updateCourseMappingStatus(courseId, mappingStatus, updatedBy, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `UPDATE course_certificate_mappings
     SET mapping_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
     WHERE course_id = ?`,
    [mappingStatus, updatedBy ? Number(updatedBy) : null, Number(courseId)]
  );
  if (!result || result.affectedRows === 0) return null;
  return findCourseCertificateMapping(courseId, connection);
}

export async function deleteCourseCertificateMapping(courseId, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `DELETE FROM course_certificate_mappings WHERE course_id = ?`,
    [Number(courseId)]
  );
  return Number(result?.affectedRows || 0) > 0;
}

export async function recordTemplateAudit({
  actorId,
  action,
  entityType,
  entityId,
  oldValue = null,
  newValue = null,
  ipAddress = null,
  connection = null,
}) {
  return createAuditLog({
    actor_id: actorId ? Number(actorId) : null,
    action,
    entity_type: entityType,
    entity_id: Number(entityId),
    old_value: oldValue,
    new_value: newValue,
    ip_address: ipAddress || null,
    connection,
  });
}
