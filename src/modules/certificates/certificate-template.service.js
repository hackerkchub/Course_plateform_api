import * as defaultRepo from './certificate-template.repository.js';
import {
  DEFAULT_CERTIFICATE_FONT_DIR,
  PDFKIT_QR_ENGINE,
  isOptionalSystemSignatureElement,
  loadAndValidateCertificateImageAsset,
  parseAndValidateLayoutConfig,
  resolveBundledFontPaths,
} from './certificate-pdfkit.renderer.js';
import { renderCertificatePdf } from './certificate-pdf.service.js';
import { getVerificationBaseUrl } from '../../config/brand.js';
import { generateSlug } from '../../utils/slug.js';

let repo = defaultRepo;

export function _setActiveTemplateRepo(customRepo) {
  repo = customRepo || defaultRepo;
}

export function _resetTemplateRepo() {
  repo = defaultRepo;
}

function createError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function runInTransaction(callback) {
  if (typeof repo.withTransaction === 'function') {
    return repo.withTransaction(callback);
  }
  return callback(null);
}

/**
 * Provides a clean, spec-compliant default starter layout when creating a brand new
 * template without a custom layout payload.
 */
export function buildDefaultStarterLayout(orientation = 'landscape') {
  const isPortrait = orientation === 'portrait';
  const widthPt = isPortrait ? 595 : 842;
  const heightPt = isPortrait ? 842 : 595;

  return {
    schema_version: 1,
    page_size: 'A4',
    orientation,
    safe_margin_pt: 24,
    background: null,
    qr: {
      enabled: true,
      x: widthPt - 132,
      y: heightPt - 132,
      size: 84,
      dark_color: '#0F172A',
      light_color: '#FFFFFF',
      quiet_zone_modules: 2,
      error_correction: 'M',
    },
    elements: [
      {
        id: 'border-outer',
        type: 'rect',
        x: 24,
        y: 24,
        width: widthPt - 48,
        height: heightPt - 48,
        stroke_color: '#1B366D',
        line_width: 4,
      },
      {
        id: 'org-header',
        type: 'placeholder',
        placeholder_key: 'organization_name',
        x: 56,
        y: 56,
        width: widthPt - 112,
        font_family: 'NotoSans',
        font_weight: 'bold',
        font_size: 16,
        color: '#1B366D',
        align: 'center',
      },
      {
        id: 'title-banner',
        type: 'text',
        text: 'CERTIFICATE OF COMPLETION',
        x: 56,
        y: 112,
        width: widthPt - 112,
        font_family: 'NotoSans',
        font_weight: 'bold',
        font_size: 28,
        color: '#0F172A',
        align: 'center',
      },
      {
        id: 'student-name',
        type: 'placeholder',
        placeholder_key: 'student_name',
        x: 56,
        y: 196,
        width: widthPt - 112,
        font_family: 'NotoSans',
        font_weight: 'bold',
        font_size: 26,
        color: '#1B366D',
        align: 'center',
      },
      {
        id: 'course-name',
        type: 'placeholder',
        placeholder_key: 'course_name',
        x: 56,
        y: 268,
        width: widthPt - 112,
        font_family: 'NotoSans',
        font_weight: 'bold',
        font_size: 18,
        color: '#334155',
        align: 'center',
      },
      {
        id: 'footer-instructor',
        type: 'placeholder',
        placeholder_key: 'instructor_name',
        x: 56,
        y: heightPt - 120,
        width: 240,
        font_family: 'NotoSans',
        font_weight: 'bold',
        font_size: 12,
        color: '#0F172A',
        align: 'left',
      },
      {
        id: 'footer-meta',
        type: 'text',
        text: 'Certificate No: {{certificate_number}} | Issued: {{issue_date}}',
        x: 56,
        y: heightPt - 74,
        width: widthPt - 210,
        font_family: 'NotoSans',
        font_weight: 'normal',
        font_size: 10,
        color: '#475569',
        align: 'left',
      },
    ],
  };
}

function validateVersionAssets(layout, { checkDisk = true } = {}) {
  if (!checkDisk) return;
  if (layout.background?.asset_path) {
    loadAndValidateCertificateImageAsset(layout.background.asset_path);
  }
  for (const el of layout.elements || []) {
    if (el.type === 'image' && el.asset_path) {
      loadAndValidateCertificateImageAsset(el.asset_path, {
        optional: isOptionalSystemSignatureElement(el),
      });
    }
  }
}

function assertRoleCanManageTemplates(actor) {
  if (!actor || !['admin', 'super_admin'].includes(actor.role)) {
    throw createError('Forbidden: Only authorized administrators can manage certificate templates', 403);
  }
  if (
    actor.role === 'admin' &&
    Array.isArray(actor.permissions) &&
    !actor.permissions.includes('certificates')
  ) {
    throw createError('Forbidden: You do not have permission to access certificates', 403);
  }
}

// ---------------------------------------------------------------------------
// Template Management Service
// ---------------------------------------------------------------------------

export async function createTemplate(data, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  const resolvedSlug = data.slug ? data.slug.trim() : generateSlug(data.name);
  if (!resolvedSlug) {
    throw createError('Could not derive a valid template slug from template name', 400);
  }

  const starterLayout = data.initial_layout || buildDefaultStarterLayout('landscape');
  const { layout, pageSpec } = parseAndValidateLayoutConfig(starterLayout);
  validateVersionAssets(layout);

  if (data.is_default) {
    throw createError(
      'New templates start in draft status; publish an active version before setting a template as the active default',
      400
    );
  }

  try {
    return await runInTransaction(async (txConn) => {
      const existingSlug = await repo.findTemplateBySlug(resolvedSlug, txConn);
      if (existingSlug) {
        throw createError(`Template slug '${resolvedSlug}' already exists`, 409);
      }

      const template = await repo.createTemplate(
        {
          name: data.name,
          slug: resolvedSlug,
          description: data.description || null,
          status: 'draft',
          is_default: false,
          created_by: actor.id,
          updated_by: actor.id,
        },
        txConn
      );

      const initialVersion = await repo.createTemplateVersion(
        {
          template_id: template.id,
          version_number: 1,
          publication_status: 'draft',
          schema_version: layout.schema_version,
          page_size: layout.page_size,
          orientation: layout.orientation,
          page_width_pt: pageSpec.widthPt,
          page_height_pt: pageSpec.heightPt,
          background_asset_path: layout.background?.asset_path || null,
          qr_config_json: layout.qr || null,
          layout_config_json: layout,
          created_by: actor.id,
        },
        txConn
      );

      await repo.recordTemplateAudit({
        actorId: actor.id,
        action: 'certificate_template.created',
        entityType: 'certificate_template',
        entityId: template.id,
        newValue: { slug: template.slug, initial_version_id: initialVersion.id },
        ipAddress,
        connection: txConn,
      });

      return {
        template,
        initial_version: initialVersion,
      };
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) {
      throw createError(`Template conflict: ${err.message}`, 409);
    }
    throw err;
  }
}

export async function listTemplates(filters = {}, actor = null) {
  if (actor) assertRoleCanManageTemplates(actor);
  return repo.findTemplates(filters);
}

export async function getTemplateDetails(templateId, actor = null) {
  if (actor) assertRoleCanManageTemplates(actor);
  const template = await repo.findTemplateById(templateId);
  if (!template) {
    throw createError('Certificate template not found', 404);
  }
  const versions = await repo.findVersionsByTemplateId(templateId);
  return {
    ...template,
    versions,
  };
}

export async function updateTemplateMetadata(templateId, updates, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  return runInTransaction(async (txConn) => {
    const existing = await repo.findTemplateById(templateId, txConn, { forUpdate: true });
    if (!existing) {
      throw createError('Certificate template not found', 404);
    }

    if (updates.slug && updates.slug !== existing.slug) {
      const slugOwner = await repo.findTemplateBySlug(updates.slug, txConn);
      if (slugOwner && Number(slugOwner.id) !== Number(templateId)) {
        throw createError(`Template slug '${updates.slug}' is already in use`, 409);
      }
    }

    if (updates.status === 'active' && !existing.active_version_id) {
      throw createError(
        'Cannot activate a template until at least one version has been published',
        400
      );
    }

    const nextUpdates = {
      ...updates,
      updated_by: actor.id,
    };
    if (updates.status === 'archived' && existing.is_default) {
      nextUpdates.is_default = false;
    }

    const updated = await repo.updateTemplateMetadata(templateId, nextUpdates, txConn);

    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: updates.status === 'archived' ? 'certificate_template.archived' : 'certificate_template.updated',
      entityType: 'certificate_template',
      entityId: templateId,
      oldValue: {
        name: existing.name,
        slug: existing.slug,
        status: existing.status,
        is_default: existing.is_default,
      },
      newValue: {
        name: updated.name,
        slug: updated.slug,
        status: updated.status,
        is_default: updated.is_default,
      },
      ipAddress,
      connection: txConn,
    });

    return updated;
  });
}

export async function archiveTemplate(templateId, actor, ipAddress = null) {
  return updateTemplateMetadata(templateId, { status: 'archived' }, actor, ipAddress);
}

export async function setDefaultTemplate(templateId, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  try {
    return await runInTransaction(async (txConn) => {
      const target = await repo.findTemplateById(templateId, txConn, { forUpdate: true });
      if (!target) {
        throw createError('Certificate template not found', 404);
      }
      if (target.status === 'archived') {
        throw createError('Cannot set an archived template as the active default', 400);
      }
      if (!target.active_version_id) {
        throw createError(
          'An active default template must reference a published template version',
          400
        );
      }

      const activeVersion = await repo.findVersionById(target.active_version_id, txConn);
      if (!activeVersion || Number(activeVersion.template_id) !== Number(target.id)) {
        throw createError('Active template version integrity check failed', 409);
      }
      if (activeVersion.publication_status !== 'published') {
        throw createError(
          'An active default template must reference a published version',
          400
        );
      }

      await repo.clearOtherActiveDefaults(target.id, actor.id, txConn);
      const updated = await repo.updateTemplateMetadata(
        target.id,
        {
          status: 'active',
          is_default: true,
          updated_by: actor.id,
        },
        txConn
      );

      await repo.recordTemplateAudit({
        actorId: actor.id,
        action: 'certificate_template.set_default',
        entityType: 'certificate_template',
        entityId: target.id,
        newValue: {
          template_id: target.id,
          active_version_id: target.active_version_id,
          is_default: true,
        },
        ipAddress,
        connection: txConn,
      });

      return updated;
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) {
      throw createError('Another active default template conflict occurred; retry transaction', 409);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Version Lifecycle (Draft, Edit, History, Preview, Publish)
// ---------------------------------------------------------------------------

export async function getVersionHistory(templateId, actor = null) {
  if (actor) assertRoleCanManageTemplates(actor);
  const template = await repo.findTemplateById(templateId);
  if (!template) {
    throw createError('Certificate template not found', 404);
  }
  return repo.findVersionsByTemplateId(templateId);
}

export async function createDraftVersion(templateId, data = {}, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  return runInTransaction(async (txConn) => {
    const template = await repo.findTemplateById(templateId, txConn, { forUpdate: true });
    if (!template) {
      throw createError('Certificate template not found', 404);
    }
    if (template.status === 'archived') {
      throw createError('Cannot create new draft versions on an archived template', 400);
    }

    let sourceLayout = data.layout_config_json || null;
    let sourceFonts = null;
    let sourcePlaceholders = null;

    if (!sourceLayout) {
      const baseVerId = data.base_version_id || template.active_version_id;
      if (baseVerId) {
        const baseVersion = await repo.findVersionById(baseVerId, txConn);
        if (!baseVersion || Number(baseVersion.template_id) !== Number(templateId)) {
          throw createError('Base version does not belong to the specified template', 400);
        }
        sourceLayout = baseVersion.layout_config_json;
        sourceFonts = baseVersion.font_config_json;
        sourcePlaceholders = baseVersion.placeholder_config_json;
      } else {
        sourceLayout = buildDefaultStarterLayout('landscape');
      }
    }

    const { layout, pageSpec } = parseAndValidateLayoutConfig(sourceLayout);
    validateVersionAssets(layout);

    const nextVerNum = await repo.getNextVersionNumber(templateId, txConn);
    const draft = await repo.createTemplateVersion(
      {
        template_id: templateId,
        version_number: nextVerNum,
        publication_status: 'draft',
        schema_version: layout.schema_version,
        page_size: layout.page_size,
        orientation: layout.orientation,
        page_width_pt: pageSpec.widthPt,
        page_height_pt: pageSpec.heightPt,
        background_asset_path: layout.background?.asset_path || null,
        font_config_json: sourceFonts,
        placeholder_config_json: sourcePlaceholders,
        qr_config_json: layout.qr || null,
        layout_config_json: layout,
        created_by: actor.id,
      },
      txConn
    );

    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: 'certificate_template_version.created',
      entityType: 'certificate_template_version',
      entityId: draft.id,
      newValue: { template_id: templateId, version_number: nextVerNum },
      ipAddress,
      connection: txConn,
    });

    return draft;
  });
}

export async function updateDraftVersion(templateId, versionId, data, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  const { layout, pageSpec } = parseAndValidateLayoutConfig(data.layout_config_json);
  validateVersionAssets(layout);

  return runInTransaction(async (txConn) => {
    const version = await repo.findVersionById(versionId, txConn, { forUpdate: true });
    if (!version || Number(version.template_id) !== Number(templateId)) {
      throw createError('Template version not found for this template', 404);
    }

    if (version.publication_status !== 'draft') {
      throw createError(
        `Version v${version.version_number} is '${version.publication_status}' and immutable; create a new draft version to modify the layout`,
        409
      );
    }

    const result = await repo.updateDraftVersion(
      templateId,
      versionId,
      {
        schema_version: layout.schema_version,
        page_size: layout.page_size,
        orientation: layout.orientation,
        page_width_pt: pageSpec.widthPt,
        page_height_pt: pageSpec.heightPt,
        background_asset_path: layout.background?.asset_path || null,
        font_config_json:
          data.font_config_json !== undefined ? data.font_config_json : version.font_config_json,
        placeholder_config_json:
          data.placeholder_config_json !== undefined
            ? data.placeholder_config_json
            : version.placeholder_config_json,
        qr_config_json: layout.qr || null,
        layout_config_json: layout,
      },
      txConn
    );

    if (result.affectedRows === 0) {
      throw createError('Failed to update draft version: version is no longer editable', 409);
    }

    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: 'certificate_template_version.updated',
      entityType: 'certificate_template_version',
      entityId: versionId,
      newValue: {
        template_id: templateId,
        version_number: version.version_number,
        orientation: layout.orientation,
        elements_count: layout.elements.length,
      },
      ipAddress,
      connection: txConn,
    });

    return result.version;
  });
}

export async function previewDraftVersion(
  templateId,
  versionId,
  sampleOverrides = {},
  actor,
  options = {}
) {
  assertRoleCanManageTemplates(actor);

  const version = await repo.findVersionById(versionId);
  if (!version || Number(version.template_id) !== Number(templateId)) {
    throw createError('Template version not found for this template', 404);
  }

  let effectiveDesignJson = version.layout_config_json;
  if (sampleOverrides?.layout_config_json !== undefined) {
    if (version.publication_status !== 'draft') {
      throw createError(
        `Version v${version.version_number} is '${version.publication_status}' and cannot be overridden during preview`,
        409
      );
    }
    const { layout } = parseAndValidateLayoutConfig(sampleOverrides.layout_config_json);
    validateVersionAssets(layout);
    effectiveDesignJson = layout;
  }

  // Strictly isolated synthetic sample certificate — never persisted to DB, storage, or notifications
  const nowIso = new Date().toISOString();
  const sampleCertificate = {
    certificate_number: `PREVIEW-V${version.version_number}-SAMPLE`,
    verification_token: 'preview-sample-not-for-official-verification',
    verification_url: `${getVerificationBaseUrl()}/preview-sample-not-for-official-verification`,
    student_name_snapshot: sampleOverrides.student_name || 'Aarav Sharma',
    course_name_snapshot: sampleOverrides.course_name || 'Full Stack Web Engineering',
    certificate_type: sampleOverrides.certificate_type || 'Certificate of Completion',
    organization_snapshot: sampleOverrides.organization_name || 'Vidyarthiwala',
    instructor_name_snapshot: sampleOverrides.instructor_name || 'Dr. Priya Verma',
    duration_or_grade:
      sampleOverrides.duration_or_grade !== undefined
        ? sampleOverrides.duration_or_grade
        : '24 Hours | Grade: 94%',
    course_completed_at: nowIso,
    issued_at: nowIso,
  };

  const buffer = await renderCertificatePdf(sampleCertificate, {
    engine: PDFKIT_QR_ENGINE,
    designJson: effectiveDesignJson,
    templateVersion: version,
    ...(options.fontDir ? { fontDir: options.fontDir } : {}),
  });

  return {
    buffer,
    filename: `preview-template-${templateId}-v${version.version_number}.pdf`,
    contentType: 'application/pdf',
    isPreview: true,
  };
}

export async function publishTemplateVersion(
  templateId,
  versionId,
  { activate_on_template = true } = {},
  actor,
  ipAddress = null,
  options = {}
) {
  assertRoleCanManageTemplates(actor);

  return runInTransaction(async (txConn) => {
    const template = await repo.findTemplateById(templateId, txConn, { forUpdate: true });
    if (!template) {
      throw createError('Certificate template not found', 404);
    }
    if (template.status === 'archived') {
      throw createError('Cannot publish versions on an archived template', 400);
    }

    const version = await repo.findVersionById(versionId, txConn, { forUpdate: true });
    if (!version || Number(version.template_id) !== Number(templateId)) {
      throw createError('Template version not found for this template', 404);
    }
    if (version.publication_status !== 'draft') {
      throw createError(
        `Only draft versions can be published (current status: '${version.publication_status}')`,
        409
      );
    }

    // 1. Validate complete layout, QR config, image assets & bundled fonts before commit
    const { layout } = parseAndValidateLayoutConfig(version.layout_config_json);
    validateVersionAssets(layout);
    resolveBundledFontPaths(options.fontDir || DEFAULT_CERTIFICATE_FONT_DIR);

    // 2. Mark prior active published versions of this template superseded (never mutating their layout!)
    await repo.supersedePublishedVersions(templateId, versionId, txConn);

    // 3. Transition target version to immutable 'published'
    const pubRes = await repo.markVersionPublished(templateId, versionId, actor.id, txConn);
    if (pubRes.affectedRows === 0) {
      throw createError('Concurrent publish conflict: version was already modified', 409);
    }

    // 4. Advance template active version & activate draft template cleanly
    let updatedTemplate = template;
    if (activate_on_template || !template.active_version_id) {
      const nextStatus = template.status === 'draft' ? 'active' : template.status;
      updatedTemplate = await repo.updateTemplateMetadata(
        templateId,
        {
          active_version_id: versionId,
          status: nextStatus,
          updated_by: actor.id,
        },
        txConn
      );
    }

    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: 'certificate_template_version.published',
      entityType: 'certificate_template_version',
      entityId: versionId,
      newValue: {
        template_id: templateId,
        version_number: version.version_number,
        activate_on_template: Boolean(activate_on_template),
      },
      ipAddress,
      connection: txConn,
    });

    return {
      template: updatedTemplate,
      published_version: pubRes.version,
    };
  });
}

// ---------------------------------------------------------------------------
// Course-to-Template Mapping Service
// ---------------------------------------------------------------------------

export async function listCourseMappings(filters = {}, actor = null) {
  if (actor) assertRoleCanManageTemplates(actor);
  return repo.findCourseMappings(filters);
}

export async function getCourseMapping(courseId, actor = null) {
  if (actor) assertRoleCanManageTemplates(actor);
  const course = await repo.findCourseById(courseId);
  if (!course) {
    throw createError('Course not found', 404);
  }
  const mapping = await repo.findCourseCertificateMapping(courseId);
  const defaultTemplate = await repo.findDefaultActiveTemplate();
  return {
    course,
    mapping,
    default_template: defaultTemplate
      ? {
          id: defaultTemplate.id,
          name: defaultTemplate.name,
          slug: defaultTemplate.slug,
          active_version_id: defaultTemplate.active_version_id,
        }
      : null,
  };
}

export async function upsertCourseMapping(courseId, data, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  return runInTransaction(async (txConn) => {
    const course = await repo.findCourseById(courseId, txConn);
    if (!course) {
      throw createError('Course not found', 404);
    }

    const template = await repo.findTemplateById(data.template_id, txConn);
    if (!template) {
      throw createError('Certificate template not found', 404);
    }
    if (template.status !== 'active') {
      throw createError(
        `Cannot assign template with status '${template.status}' to a course; template must be active`,
        400
      );
    }

    const targetVersionId = data.active_template_version_id || template.active_version_id;
    if (!targetVersionId) {
      throw createError('Selected template has no published version available for course mapping', 400);
    }

    const version = await repo.findVersionById(targetVersionId, txConn);
    if (!version || Number(version.template_id) !== Number(template.id)) {
      throw createError(
        'Selected template version does not belong to the chosen template',
        400
      );
    }
    if (version.publication_status === 'draft') {
      throw createError('Draft template versions cannot be assigned to a course; publish first', 400);
    }
    if (!data.active_template_version_id && version.publication_status !== 'published') {
      throw createError('Template active version must be published', 400);
    }

    const mapping = await repo.upsertCourseCertificateMapping(
      {
        course_id: courseId,
        template_id: template.id,
        active_template_version_id:
          data.active_template_version_id !== undefined ? data.active_template_version_id : null,
        issuance_policy: data.issuance_policy || 'auto',
        mapping_status: data.mapping_status || 'active',
        actor_id: actor.id,
      },
      txConn
    );

    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: 'course_certificate_mapping.upserted',
      entityType: 'course_certificate_mapping',
      entityId: mapping.id,
      newValue: {
        course_id: Number(courseId),
        template_id: template.id,
        active_template_version_id: mapping.active_template_version_id,
        issuance_policy: mapping.issuance_policy,
        mapping_status: mapping.mapping_status,
      },
      ipAddress,
      connection: txConn,
    });

    return mapping;
  });
}

export async function updateCourseMappingStatus(courseId, mappingStatus, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  return runInTransaction(async (txConn) => {
    const existing = await repo.findCourseCertificateMapping(courseId, txConn);
    if (!existing) {
      throw createError('Course certificate mapping not found', 404);
    }

    const updated = await repo.updateCourseMappingStatus(courseId, mappingStatus, actor.id, txConn);
    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: 'course_certificate_mapping.status_updated',
      entityType: 'course_certificate_mapping',
      entityId: existing.id,
      oldValue: { mapping_status: existing.mapping_status },
      newValue: { mapping_status: mappingStatus },
      ipAddress,
      connection: txConn,
    });

    return updated;
  });
}

export async function removeCourseMapping(courseId, actor, ipAddress = null) {
  assertRoleCanManageTemplates(actor);

  return runInTransaction(async (txConn) => {
    const existing = await repo.findCourseCertificateMapping(courseId, txConn);
    if (!existing) {
      throw createError('Course certificate mapping not found', 404);
    }

    await repo.deleteCourseCertificateMapping(courseId, txConn);
    await repo.recordTemplateAudit({
      actorId: actor.id,
      action: 'course_certificate_mapping.removed',
      entityType: 'course_certificate_mapping',
      entityId: existing.id,
      oldValue: {
        course_id: Number(courseId),
        template_id: existing.template_id,
      },
      ipAddress,
      connection: txConn,
    });

    return { deleted: true, course_id: Number(courseId) };
  });
}

/**
 * Resolves the authoritative template, published version, and issuance policy for a course.
 * Rules (Section 6):
 *   1. If an explicit mapping exists for course_id:
 *      - Requires mapping_status === 'active', template.status === 'active', and published/pinned version.
 *   2. Default template is used ONLY when the course has NO explicit mapping.
 *   3. NEVER silently falls back to legacy-static-v1 for newly issued certificates.
 * @param {number} courseId
 * @param {object|null} connection
 */
export async function resolveEffectiveTemplateForCourse(courseId, connection = null) {
  const mapping = await repo.findCourseCertificateMapping(courseId, connection);

  if (mapping) {
    if (mapping.mapping_status !== 'active') {
      throw createError(
        'Course certificate mapping is currently inactive; activate mapping or remove it to use the default template',
        400
      );
    }
    if (mapping.template_status !== 'active') {
      throw createError(
        `Assigned certificate template is '${mapping.template_status}' and cannot issue new certificates`,
        400
      );
    }
    const versionId = mapping.active_template_version_id || mapping.template_active_version_id;
    if (!versionId) {
      throw createError('Assigned certificate template has no active published version', 400);
    }
    const version = await repo.findVersionById(versionId, connection);
    if (!version || Number(version.template_id) !== Number(mapping.template_id)) {
      throw createError('Mapped certificate template version is missing or mismatched', 400);
    }
    if (version.publication_status === 'draft') {
      throw createError('Cannot issue certificate using an unpublished draft template version', 400);
    }
    if (!mapping.active_template_version_id && version.publication_status !== 'published') {
      throw createError('Assigned template active version must be published', 400);
    }

    return {
      source: 'course_mapping',
      template_id: Number(mapping.template_id),
      template_version_id: Number(version.id),
      version,
      issuance_policy: mapping.issuance_policy || 'auto',
    };
  }

  // Fallback to default active template ONLY when no explicit mapping exists
  const defaultTpl = await repo.findDefaultActiveTemplate(connection);
  if (!defaultTpl || !defaultTpl.active_version_id) {
    throw createError(
      'No active default certificate template or course mapping is configured; publish and set a default template first',
      400
    );
  }

  const defaultVersion = await repo.findVersionById(defaultTpl.active_version_id, connection);
  if (
    !defaultVersion ||
    Number(defaultVersion.template_id) !== Number(defaultTpl.id) ||
    defaultVersion.publication_status !== 'published'
  ) {
    throw createError('Default certificate template does not reference a valid published version', 400);
  }

  return {
    source: 'default_template',
    template_id: Number(defaultTpl.id),
    template_version_id: Number(defaultVersion.id),
    version: defaultVersion,
    issuance_policy: 'auto',
  };
}

/**
 * Resolves an explicit published template/version pair for manual admin actions or reissue.
 * Enforces that draft versions and cross-template version IDs are rejected cleanly.
 */
export async function resolveExplicitPublishedTemplateVersion(
  templateId = null,
  templateVersionId = null,
  connection = null
) {
  if (!templateId && !templateVersionId) {
    throw createError('Either template_id or template_version_id is required', 400);
  }

  let version = null;
  let template = null;

  if (templateVersionId) {
    version = await repo.findVersionById(templateVersionId, connection);
    if (!version) {
      throw createError('Target template version not found', 404);
    }
    if (templateId && Number(version.template_id) !== Number(templateId)) {
      throw createError('Target template_version_id does not belong to the specified template_id', 400);
    }
    if (version.publication_status === 'draft') {
      throw createError('Cannot issue or reissue a certificate with a draft template version', 400);
    }
    template = await repo.findTemplateById(version.template_id, connection);
    if (!template || template.status === 'archived') {
      throw createError('Target template is missing or archived', 400);
    }
  } else {
    template = await repo.findTemplateById(templateId, connection);
    if (!template) {
      throw createError('Target certificate template not found', 404);
    }
    if (template.status !== 'active' || !template.active_version_id) {
      throw createError(
        `Target certificate template must be active with a published version (status: '${template.status}')`,
        400
      );
    }
    version = await repo.findVersionById(template.active_version_id, connection);
    if (!version || Number(version.template_id) !== Number(template.id) || version.publication_status !== 'published') {
      throw createError('Target template active version is not published', 400);
    }
  }

  return {
    source: 'explicit',
    template_id: Number(template.id),
    template_version_id: Number(version.id),
    version,
    issuance_policy: 'manual',
  };
}
