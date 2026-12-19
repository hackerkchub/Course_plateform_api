import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { ALLOWED_PRODUCTION_DATABASES } from '../src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const PRODUCTION_DATABASES = Object.freeze([
  'softmaxs_course_platform_db',
  'g9expert_course_plateform_db',
  'vidyarthiwala_db',
  'g9expert_vidyarthiwala_db',
  'g9expert_vidyarthiwala',
]);

const EXPECTED_MIGRATION_COLUMNS = [
  ['checksum', 'VARCHAR(64) NULL'],
  ['status', "ENUM('applied', 'failed') NOT NULL DEFAULT 'applied'"],
  ['execution_ms', 'INT UNSIGNED NULL'],
  ['error_message', 'TEXT NULL'],
];

function getDbConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'course_platform_db',
    multipleStatements: true,
  };
}

export function computeMigrationChecksum(sqlContent) {
  const normalized = String(sqlContent).replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function loadMigrationFiles(migrationsDir = path.resolve(__dirname)) {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const seenIds = new Map();
  const migrations = [];

  for (const file of files) {
    const prefixMatch = file.match(/^(\d+)_(.+)\.sql$/);
    if (!prefixMatch) {
      throw new Error(`Invalid migration filename '${file}': must follow '<numeric_id>_<description>.sql' format.`);
    }

    const migrationId = prefixMatch[1];
    if (seenIds.has(migrationId)) {
      throw new Error(
        `Duplicate migration ID prefix '${migrationId}' found in '${seenIds.get(migrationId)}' and '${file}'.`
      );
    }
    seenIds.set(migrationId, file);

    const filePath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(filePath, 'utf8');
    const checksum = computeMigrationChecksum(sql);

    migrations.push({
      id: migrationId,
      name: file,
      filePath,
      sql,
      checksum,
    });
  }

  return migrations;
}

function assertAllowedDatabaseTarget(dbName, { dryRun = false } = {}) {
  if (!ALLOWED_PRODUCTION_DATABASES.includes(dbName)) {
    const err = new Error(
      `FATAL SAFETY ABORT: Configured database '${dbName}' is not in allowlist: ${ALLOWED_PRODUCTION_DATABASES.join(', ')}.`
    );
    err.statusCode = 403;
    err.code = 'DB_NOT_ALLOWLISTED';
    throw err;
  }

  const nodeEnv = process.env.NODE_ENV || 'development';
  if (!dryRun && PRODUCTION_DATABASES.includes(dbName) && nodeEnv !== 'production') {
    const err = new Error(
      `FATAL SAFETY ABORT: Refusing to execute migrations on production database '${dbName}' while NODE_ENV='${nodeEnv}'.`
    );
    err.statusCode = 403;
    err.code = 'PRODUCTION_MIGRATION_BLOCKED_IN_NON_PROD';
    throw err;
  }
}

async function ensureSchemaMigrationsTable(connection, activeDb) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      migration_name VARCHAR(255) NOT NULL UNIQUE,
      checksum VARCHAR(64) NULL,
      batch INT UNSIGNED NOT NULL DEFAULT 1,
      status ENUM('applied', 'failed') NOT NULL DEFAULT 'applied',
      execution_ms INT UNSIGNED NULL,
      error_message TEXT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  const [colRows] = await connection.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'schema_migrations'`,
    [activeDb]
  );
  const existingCols = new Set(colRows.map((c) => c.COLUMN_NAME));

  for (const [colName, colDef] of EXPECTED_MIGRATION_COLUMNS) {
    if (!existingCols.has(colName)) {
      await connection.query(`ALTER TABLE \`schema_migrations\` ADD COLUMN \`${colName}\` ${colDef}`);
    }
  }
}

async function readTrackingRowsIfExists(connection, activeDb) {
  const [tableRows] = await connection.query(
    `SELECT TABLE_NAME
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'schema_migrations' AND TABLE_TYPE = 'BASE TABLE'`,
    [activeDb]
  );

  if (tableRows.length === 0) {
    return { exists: false, rows: [] };
  }

  const [colRows] = await connection.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'schema_migrations'`,
    [activeDb]
  );
  const cols = new Set(colRows.map((c) => c.COLUMN_NAME));
  const selectFields = [
    'migration_name',
    'batch',
    'applied_at',
    cols.has('checksum') ? 'checksum' : 'NULL AS checksum',
    cols.has('status') ? 'status' : "'applied' AS status",
    cols.has('execution_ms') ? 'execution_ms' : 'NULL AS execution_ms',
    cols.has('error_message') ? 'error_message' : 'NULL AS error_message',
  ];

  const [rows] = await connection.query(
    `SELECT ${selectFields.join(', ')} FROM schema_migrations ORDER BY id ASC`
  );
  return { exists: true, rows };
}

async function openValidatedConnection({ dryRun = false, connection = null } = {}) {
  const config = getDbConfig();
  assertAllowedDatabaseTarget(config.database, { dryRun });

  const ownConnection = !connection;
  const conn = connection || (await mysql.createConnection(config));

  const [dbRows] = await conn.query('SELECT DATABASE() AS current_db');
  const activeDb = dbRows[0]?.current_db;
  if (activeDb !== config.database || !ALLOWED_PRODUCTION_DATABASES.includes(activeDb)) {
    if (ownConnection) await conn.end();
    const err = new Error(
      `FATAL SAFETY ABORT: Server session database '${activeDb}' does not match configured '${config.database}'.`
    );
    err.statusCode = 403;
    err.code = 'DB_SESSION_MISMATCH';
    throw err;
  }

  return { conn, activeDb, ownConnection };
}

export async function getMigrationStatus({
  connection = null,
  migrationsDir = path.resolve(__dirname),
} = {}) {
  const migrations = loadMigrationFiles(migrationsDir);
  const { conn, activeDb, ownConnection } = await openValidatedConnection({
    dryRun: true,
    connection,
  });

  try {
    const lockName = `course_platform_migrations:${activeDb}`;
    const [lockRows] = await conn.query('SELECT IS_USED_LOCK(?) AS lock_holder', [lockName]);
    const lockBusy = Boolean(lockRows[0]?.lock_holder);

    const { exists: trackingTableExists, rows } = await readTrackingRowsIfExists(conn, activeDb);
    const byName = new Map(rows.map((r) => [r.migration_name, r]));

    const [tableRows] = await conn.query(
      `SELECT TABLE_NAME AS table_name
       FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE' AND table_name != 'schema_migrations'
       ORDER BY table_name ASC`,
      [activeDb]
    );
    const tables = tableRows.map((t) => t.table_name || t.TABLE_NAME).filter(Boolean);

    const applied = [];
    const failed = [];
    const pending = [];

    for (const m of migrations) {
      const record = byName.get(m.name);
      if (!record) {
        pending.push({ id: m.id, name: m.name, checksum: m.checksum, reason: 'not_applied' });
      } else if (record.status === 'failed') {
        failed.push({
          id: m.id,
          name: m.name,
          batch: record.batch,
          error_message: record.error_message,
          applied_at: record.applied_at,
        });
        pending.push({ id: m.id, name: m.name, checksum: m.checksum, reason: 'retry_after_failure' });
      } else {
        const hasChecksum = Boolean(record.checksum);
        const checksumMatch = hasChecksum ? record.checksum === m.checksum : null;
        const checksumStatus = !hasChecksum ? 'missing' : checksumMatch ? 'matched' : 'mismatch';

        applied.push({
          id: m.id,
          name: m.name,
          batch: record.batch,
          checksum: record.checksum,
          expected_checksum: m.checksum,
          checksum_match: checksumMatch,
          checksum_status: checksumStatus,
          execution_ms: record.execution_ms ?? null,
          applied_at: record.applied_at,
        });
      }
    }

    const checksumMismatches = applied.filter((a) => a.checksum_status === 'mismatch');
    const missingChecksums = applied.filter((a) => a.checksum_status === 'missing');

    return {
      database: activeDb,
      trackingTableExists,
      lockBusy,
      totalFiles: migrations.length,
      appliedCount: applied.length,
      failedCount: failed.length,
      pendingCount: pending.length,
      checksumMismatchCount: checksumMismatches.length,
      missingChecksumCount: missingChecksums.length,
      tableCount: tables.length,
      tables,
      applied,
      failed,
      pending,
      checksumMismatches,
      missingChecksums,
    };
  } finally {
    if (ownConnection) {
      await conn.end();
    }
  }
}

export async function runMigrations({
  dryRun = false,
  lockTimeoutSeconds = 10,
  connection = null,
  migrationsDir = path.resolve(__dirname),
  silent = false,
} = {}) {
  const log = (...args) => {
    if (!silent) console.log(...args);
  };

  const migrations = loadMigrationFiles(migrationsDir);
  const { conn, activeDb, ownConnection } = await openValidatedConnection({
    dryRun,
    connection,
  });

  const lockName = `course_platform_migrations:${activeDb}`;
  let lockAcquired = false;

  try {
    if (dryRun) {
      const status = await getMigrationStatus({ connection: conn, migrationsDir });
      return {
        dryRun: true,
        database: activeDb,
        trackingTableExists: status.trackingTableExists,
        totalFiles: status.totalFiles,
        appliedCount: status.appliedCount,
        wouldApplyCount: status.pendingCount,
        pendingCount: status.pendingCount,
        failedCount: status.failedCount,
        checksumMismatchCount: status.checksumMismatchCount,
        missingChecksumCount: status.missingChecksumCount,
        pendingMigrations: status.pending,
        appliedMigrations: status.applied,
        failedMigrations: status.failed,
        checksumMismatches: status.checksumMismatches,
        missingChecksums: status.missingChecksums,
        tableCount: status.tableCount,
        tables: status.tables,
      };
    }

    // Acquire MySQL advisory lock to prevent concurrent migrations
    const [lockRows] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [
      lockName,
      Number(lockTimeoutSeconds),
    ]);
    if (Number(lockRows[0]?.acquired) !== 1) {
      const lockErr = new Error('Another migration execution is currently in progress.');
      lockErr.statusCode = 409;
      lockErr.code = 'MIGRATION_LOCK_BUSY';
      throw lockErr;
    }
    lockAcquired = true;

    await ensureSchemaMigrationsTable(conn, activeDb);

    const { rows: trackedRows } = await readTrackingRowsIfExists(conn, activeDb);
    const trackedMap = new Map(trackedRows.map((r) => [r.migration_name, r]));

    const [batchRows] = await conn.query(
      'SELECT COALESCE(MAX(batch), 0) + 1 AS next_batch FROM schema_migrations'
    );
    const currentBatch = Number(batchRows[0]?.next_batch || 1);

    const appliedMigrations = [];
    const checksumWarnings = [];

    for (const migration of migrations) {
      const existing = trackedMap.get(migration.name);

      if (existing && existing.status !== 'failed') {
        if (existing.checksum && existing.checksum !== migration.checksum) {
          checksumWarnings.push({
            migration: migration.name,
            recordedChecksum: existing.checksum,
            currentChecksum: migration.checksum,
          });
        } else if (!existing.checksum) {
          // Backfill checksum on legacy rows without altering execution state
          await conn.query(
            'UPDATE schema_migrations SET checksum = ? WHERE migration_name = ? AND checksum IS NULL',
            [migration.checksum, migration.name]
          );
        }
        log(`  ⏩ Skipping already applied: ${migration.name}`);
        continue;
      }

      log(`  🚀 Applying migration: ${migration.name}...`);
      const startedAt = Date.now();
      try {
        await conn.query(migration.sql);
        const executionMs = Date.now() - startedAt;

        await conn.query(
          `INSERT INTO schema_migrations (migration_name, checksum, batch, status, execution_ms, error_message)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             checksum = VALUES(checksum),
             batch = VALUES(batch),
             status = VALUES(status),
             execution_ms = VALUES(execution_ms),
             error_message = NULL,
             applied_at = CURRENT_TIMESTAMP`,
          [migration.name, migration.checksum, currentBatch, 'applied', executionMs, null]
        );

        appliedMigrations.push({
          id: migration.id,
          name: migration.name,
          checksum: migration.checksum,
          batch: currentBatch,
          executionMs,
        });
        log(`  ✅ Successfully applied:  ${migration.name} (${executionMs}ms)`);
      } catch (migErr) {
        const executionMs = Date.now() - startedAt;
        const safeErrMsg = String(migErr.message || 'Migration SQL failed').slice(0, 1000);

        try {
          await conn.query(
            `INSERT INTO schema_migrations (migration_name, checksum, batch, status, execution_ms, error_message)
             VALUES (?, ?, ?, 'failed', ?, ?)
             ON DUPLICATE KEY UPDATE
               checksum = VALUES(checksum),
               batch = VALUES(batch),
               status = 'failed',
               execution_ms = VALUES(execution_ms),
               error_message = VALUES(error_message),
               applied_at = CURRENT_TIMESTAMP`,
            [migration.name, migration.checksum, currentBatch, executionMs, safeErrMsg]
          );
        } catch {
          // Best effort recording failure row; preserve original migration error
        }

        const wrapped = new Error(`Migration '${migration.name}' failed: ${safeErrMsg}`);
        wrapped.statusCode = 500;
        wrapped.code = migErr.code || 'MIGRATION_EXECUTION_FAILED';
        wrapped.failedMigration = migration.name;
        throw wrapped;
      }
    }

    const [tableRows] = await conn.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE' AND table_name != 'schema_migrations'
       ORDER BY table_name ASC`,
      [activeDb]
    );

    return {
      dryRun: false,
      database: activeDb,
      batch: currentBatch,
      appliedCount: appliedMigrations.length,
      appliedMigrations,
      checksumWarnings,
      tableCount: tableRows.length,
      tables: tableRows.map((t) => t.table_name),
    };
  } finally {
    if (lockAcquired) {
      try {
        await conn.query('SELECT RELEASE_LOCK(?)', [lockName]);
      } catch {
        // Ignore lock release errors during connection teardown
      }
    }
    if (ownConnection) {
      await conn.end();
    }
  }
}

const isDirectCall = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCall) {
  const dryRun = process.argv.includes('--dry-run');
  const statusOnly = process.argv.includes('--status');

  (async () => {
    if (statusOnly) {
      const status = await getMigrationStatus();
      console.log(JSON.stringify(status, null, 2));
      return;
    }

    const result = await runMigrations({ dryRun });
    if (dryRun) {
      console.log('=== MIGRATION DRY-RUN PREVIEW (NO CHANGES EXECUTED) ===');
      console.log(JSON.stringify(result, null, 2));
    } else if (result.appliedCount === 0) {
      console.log(`\n✨ Database '${result.database}' is already up to date. (${result.tableCount} tables)`);
    } else {
      console.log(`\n🎉 Applied ${result.appliedCount} migration(s) to '${result.database}' in batch ${result.batch}.`);
    }
  })()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Migration runner error:', err.code || 'ERROR', err.message);
      process.exit(1);
    });
}

export default runMigrations;
