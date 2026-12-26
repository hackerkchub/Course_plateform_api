import logger from '../../config/logger.js';
import { sendSuccess } from '../../utils/response.js';
import { runMigrations, getMigrationStatus } from '../../../migrations/runner.js';
import { seedDefaultCertificateTemplate } from '../../../seeds/002_default_certificate_template.js';

const defaultRunner = {
  runMigrations,
  getMigrationStatus,
  seedDefaultCertificateTemplate,
};

let activeRunner = { ...defaultRunner };

export function setMigrationRunnerForTesting(customRunner) {
  activeRunner = customRunner || { ...defaultRunner };
}

export async function getInternalMigrationStatus(req, res, next) {
  try {
    const status = await activeRunner.getMigrationStatus();
    return sendSuccess(res, 'Migration status retrieved successfully', status, 200);
  } catch (error) {
    logger.error({
      msg: '[InternalMigrations] Failed to retrieve migration status',
      code: error?.code || 'STATUS_FAILED',
      error: error?.message,
    });

    if (error?.statusCode === 403) {
      return res.status(403).json({
        success: false,
        message: 'Migration target database check failed',
        code: error.code || 'FORBIDDEN',
      });
    }

    return next(error);
  }
}

export async function runInternalMigrations(req, res) {
  const dryRun = Boolean(req.body?.dryRun);

  logger.info({
    msg: '[InternalMigrations] Triggering migration execution',
    dryRun,
    ip: req.ip,
  });

  try {
    const result = await activeRunner.runMigrations({
      dryRun,
      lockTimeoutSeconds: 10,
      silent: true,
    });

    let defaultTemplateSeed = null;
    if (!dryRun && typeof activeRunner.seedDefaultCertificateTemplate === 'function') {
      const seedResult = await activeRunner.seedDefaultCertificateTemplate();
      if (seedResult) {
        defaultTemplateSeed = {
          success: Boolean(seedResult.success),
          action: seedResult.action || null,
          templateId: seedResult.templateId ?? null,
          versionId: seedResult.versionId ?? null,
        };
      }
    }

    logger.info({
      msg: '[InternalMigrations] Migration execution completed',
      database: result.database,
      dryRun: result.dryRun,
      appliedCount: result.appliedCount,
      pendingCount: result.pendingCount ?? 0,
      batch: result.batch ?? null,
      defaultTemplateSeed,
    });

    return sendSuccess(
      res,
      dryRun
        ? 'Migration dry-run completed successfully'
        : result.appliedCount > 0
          ? `Successfully applied ${result.appliedCount} migration(s)`
          : 'Database schema is already up to date',
      {
        database: result.database,
        dryRun: Boolean(result.dryRun),
        batch: result.batch ?? null,
        totalFiles: result.totalFiles ?? null,
        appliedCount: result.appliedCount,
        wouldApplyCount: result.wouldApplyCount ?? (dryRun ? result.pendingCount ?? 0 : 0),
        appliedMigrations: result.appliedMigrations || [],
        pendingCount: result.pendingCount ?? 0,
        pendingMigrations: result.pendingMigrations || [],
        checksumMismatchCount: result.checksumMismatchCount ?? (result.checksumMismatches?.length || 0),
        missingChecksumCount: result.missingChecksumCount ?? (result.missingChecksums?.length || 0),
        checksumWarnings: result.checksumWarnings || result.checksumMismatches || [],
        tableCount: result.tableCount ?? null,
        defaultTemplateSeed,
      },
      200
    );
  } catch (error) {
    logger.error({
      msg: '[InternalMigrations] Migration execution failed',
      dryRun,
      code: error?.code || 'MIGRATION_FAILED',
      failedMigration: error?.failedMigration || null,
      error: error?.message,
    });

    const statusCode =
      error?.statusCode === 409 ? 409 : error?.statusCode === 403 ? 403 : 500;

    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 409
          ? 'Another migration process is currently in progress'
          : statusCode === 403
            ? 'Migration target database safety validation failed'
            : 'Migration execution failed',
      code: error?.code || 'MIGRATION_FAILED',
      failedMigration: error?.failedMigration || null,
    });
  }
}
