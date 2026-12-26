import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { getPool, closePool } from '../src/config/db.js';
import { PDFKIT_QR_ENGINE } from '../src/modules/certificates/certificate-pdfkit.renderer.js';
import {
  SYSTEM_CERTIFICATE_ASSETS,
  VIDYARTHIWALA_DEFAULT_TEMPLATE_NAME,
  VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG,
  buildVidyarthiwalaNavyGoldLayout,
  ensureSystemCertificateAssetsOnDisk,
  isLegacyVidyarthiwalaDefaultLayout,
} from '../src/modules/certificates/vidyarthiwala-default-template.js';

function parseLayoutJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

/**
 * Idempotently ensures the official Vidyarthiwala Premium Navy & Gold certificate template
 * (`vidyarthiwala-navy-gold-default`) is the active system default inside an atomic transaction.
 *
 * Guarantees:
 *   1. Fresh installations receive 'vidyarthiwala-navy-gold-default' published & active default.
 *   2. Existing databases with another active default safely clear that previous default flag
 *      without deleting or archiving custom templates, published versions, course mappings,
 *      previously issued certificates, or verification tokens.
 *   3. Respects MariaDB `uq_ct_single_active_default` virtual unique constraint cleanly inside
 *      one atomic transaction: any activation failure rolls back and restores the previous default.
 *   4. Rerunning is strictly idempotent (zero duplicate templates or extra published versions).
 *
 * @param {object} [options]
 * @param {import('mysql2/promise').PoolConnection|null} [options.connection]
 * @param {((ctx: { templateId: number, versionId: number, previousDefaultTemplateId: number|null }) => Promise<void>|void)|null} [options.beforeActivateHook]
 * @returns {Promise<{ success: boolean, action: string, templateId: number|null, versionId: number|null, previousDefaultTemplateId: number|null }>}
 */
export async function seedDefaultCertificateTemplate({
  connection = null,
  beforeActivateHook = null,
} = {}) {
  ensureSystemCertificateAssetsOnDisk();

  const manageConnection = !connection;
  let ownsPool = false;
  let conn = connection;

  if (manageConnection) {
    const pool = getPool();
    ownsPool = true;
    conn = await pool.getConnection();
    await conn.beginTransaction();
  }

  try {
    // 1. Lock any current default rows (including non-active defaults so virtual unique stays clear)
    const [existingDefaults] = await conn.query(
      `SELECT id, slug, status, is_default, active_version_id
       FROM certificate_templates
       WHERE is_default = 1 AND deleted_at IS NULL
       FOR UPDATE`
    );

    const activeDefaultRow =
      existingDefaults.find((r) => Number(r.is_default) === 1 && r.status === 'active') || null;
    const previousDefaultTemplateId =
      activeDefaultRow && activeDefaultRow.slug !== VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG
        ? Number(activeDefaultRow.id)
        : null;

    // 2. Locate official Vidyarthiwala Navy & Gold template if already created
    const [existingBySlug] = await conn.query(
      `SELECT id, status, is_default, active_version_id
       FROM certificate_templates
       WHERE slug = ? AND deleted_at IS NULL
       LIMIT 1
       FOR UPDATE`,
      [VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG]
    );

    // Fast-path idempotency: already active default with a valid up-to-date published active version
    if (
      activeDefaultRow &&
      activeDefaultRow.slug === VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG &&
      activeDefaultRow.active_version_id &&
      existingDefaults.length === 1 &&
      !beforeActivateHook
    ) {
      const [verCheck] = await conn.query(
        `SELECT id, publication_status, layout_config_json FROM certificate_template_versions
         WHERE id = ? AND template_id = ? LIMIT 1`,
        [Number(activeDefaultRow.active_version_id), Number(activeDefaultRow.id)]
      );
      const currentLayout = verCheck?.length ? parseLayoutJson(verCheck[0].layout_config_json) : null;
      if (
        verCheck?.length &&
        verCheck[0].publication_status === 'published' &&
        !isLegacyVidyarthiwalaDefaultLayout(currentLayout)
      ) {
        if (manageConnection) await conn.commit();
        console.log(
          `✅ Official Vidyarthiwala Navy & Gold default template already active (ID: ${activeDefaultRow.id}, v${verCheck[0].id}).`
        );
        return {
          success: true,
          action: 'already_exists',
          templateId: Number(activeDefaultRow.id),
          versionId: Number(verCheck[0].id),
          previousDefaultTemplateId: null,
        };
      }
    }

    const layoutConfig = buildVidyarthiwalaNavyGoldLayout('landscape');
    const now = new Date();
    let templateId = null;
    let versionId = null;
    let templateExisted = false;
    let upgradedLegacyLayout = false;

    // 3. Prepare template (initially is_default = 0 so existing default remains intact until switch succeeds)
    if (existingBySlug && existingBySlug.length > 0) {
      templateExisted = true;
      const row = existingBySlug[0];
      templateId = Number(row.id);

      let latestPublishedRow = null;
      if (row.active_version_id) {
        const [vRows] = await conn.query(
          `SELECT id, publication_status, layout_config_json FROM certificate_template_versions
           WHERE id = ? AND template_id = ? LIMIT 1`,
          [Number(row.active_version_id), templateId]
        );
        if (vRows?.length && vRows[0].publication_status === 'published') {
          latestPublishedRow = vRows[0];
        }
      }

      if (!latestPublishedRow) {
        const [pubVersions] = await conn.query(
          `SELECT id, publication_status, layout_config_json FROM certificate_template_versions
           WHERE template_id = ? AND publication_status = 'published'
           ORDER BY version_number DESC LIMIT 1`,
          [templateId]
        );
        if (pubVersions?.length) {
          latestPublishedRow = pubVersions[0];
        }
      }

      const needsUpgrade =
        latestPublishedRow &&
        isLegacyVidyarthiwalaDefaultLayout(parseLayoutJson(latestPublishedRow.layout_config_json));

      if (latestPublishedRow && !needsUpgrade) {
        versionId = Number(latestPublishedRow.id);
      } else {
        const [maxVerRows] = await conn.query(
          `SELECT COALESCE(MAX(version_number), 0) AS max_ver
           FROM certificate_template_versions WHERE template_id = ?`,
          [templateId]
        );
        const nextVer = Number(maxVerRows?.[0]?.max_ver || 0) + 1;
        const [verIns] = await conn.query(
          `INSERT INTO certificate_template_versions (
             template_id, version_number, publication_status, schema_version,
             page_size, orientation, page_width_pt, page_height_pt,
             background_asset_path, layout_config_json, published_at
           ) VALUES (?, ?, 'published', 1, 'A4', 'landscape', 842, 595, ?, ?, ?)`,
          [
            templateId,
            nextVer,
            SYSTEM_CERTIFICATE_ASSETS.background,
            JSON.stringify(layoutConfig),
            now,
          ]
        );
        versionId = Number(verIns.insertId);
        if (needsUpgrade) {
          upgradedLegacyLayout = true;
          await conn.query(
            `UPDATE certificate_template_versions
             SET publication_status = 'superseded', updated_at = CURRENT_TIMESTAMP
             WHERE template_id = ? AND publication_status = 'published' AND id != ?`,
            [templateId, versionId]
          );
        }
      }
    } else {
      const [tplIns] = await conn.query(
        `INSERT INTO certificate_templates (
           name, slug, description, status, is_default
         ) VALUES (?, ?, ?, 'active', 0)`,
        [
          VIDYARTHIWALA_DEFAULT_TEMPLATE_NAME,
          VIDYARTHIWALA_DEFAULT_TEMPLATE_SLUG,
          `Official Vidyarthiwala institutional certificate (${PDFKIT_QR_ENGINE}) with Navy & Metallic Gold styling under Softmaxs Solution LLP.`,
        ]
      );
      templateId = Number(tplIns.insertId);

      const [verIns] = await conn.query(
        `INSERT INTO certificate_template_versions (
           template_id, version_number, publication_status, schema_version,
           page_size, orientation, page_width_pt, page_height_pt,
           background_asset_path, layout_config_json, published_at
         ) VALUES (?, 1, 'published', 1, 'A4', 'landscape', 842, 595, ?, ?, ?)`,
        [
          templateId,
          SYSTEM_CERTIFICATE_ASSETS.background,
          JSON.stringify(layoutConfig),
          now,
        ]
      );
      versionId = Number(verIns.insertId);
    }

    // 4. Atomically clear any other default flag (preserving the custom template itself) and activate Navy & Gold
    await conn.query(
      `UPDATE certificate_templates
       SET is_default = 0, updated_at = CURRENT_TIMESTAMP
       WHERE is_default = 1 AND id != ?`,
      [templateId]
    );

    if (typeof beforeActivateHook === 'function') {
      await beforeActivateHook({ templateId, versionId, previousDefaultTemplateId });
    }

    await conn.query(
      `UPDATE certificate_templates
       SET status = 'active', is_default = 1, active_version_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND deleted_at IS NULL`,
      [versionId, templateId]
    );

    if (manageConnection) await conn.commit();

    const action = previousDefaultTemplateId
      ? 'promoted_default'
      : upgradedLegacyLayout
        ? 'upgraded_default'
        : templateExisted
          ? 'reactivated_default'
          : 'created_default';

    console.log(
      `✅ Set official Vidyarthiwala Navy & Gold default certificate template (${action}, ID: ${templateId}, v${versionId}${
        previousDefaultTemplateId ? `, deactivated prior default ID: ${previousDefaultTemplateId}` : ''
      }).`
    );

    return {
      success: true,
      action,
      templateId,
      versionId,
      previousDefaultTemplateId,
    };
  } catch (error) {
    if (manageConnection) {
      await conn.rollback().catch(() => {});
    }
    throw error;
  } finally {
    if (manageConnection) {
      conn.release();
    }
    if (ownsPool && process.argv[1] && path.resolve(process.argv[1]) === __filename) {
      await closePool().catch(() => {});
    }
  }
}

const isDirectCall = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCall) {
  seedDefaultCertificateTemplate()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Default certificate template seeding failed:', err.message);
      process.exit(1);
    });
}

export default seedDefaultCertificateTemplate;
