import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import {
  signMigrationRequest,
  clearMigrationNonceCacheForTesting,
} from '../src/modules/internal/migrations.hmac.js';
import { setMigrationRunnerForTesting } from '../src/modules/internal/migrations.controller.js';
import { runMigrations, getMigrationStatus } from '../migrations/runner.js';

const TEST_SECRET = 'test_migration_signing_secret_32chars_minimum_secure';

function buildSignedHeaders({ method, reqPath, rawBody = '', timestampOffsetSec = 0, nonce }) {
  const timestamp = String(Math.floor(Date.now() / 1000) + timestampOffsetSec);
  const effectiveNonce = nonce || `nonce_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  const signature = signMigrationRequest({
    secret: TEST_SECRET,
    method,
    path: reqPath,
    timestamp,
    nonce: effectiveNonce,
    rawBody,
  });

  return {
    'x-migration-timestamp': timestamp,
    'x-migration-nonce': effectiveNonce,
    'x-migration-signature': signature,
  };
}

describe('Automatic Migration System & HMAC Internal Endpoint Tests', () => {
  let prevSecret;
  let prevDbName;
  let prevNodeEnv;

  beforeEach(() => {
    prevSecret = process.env.MIGRATION_SIGNING_SECRET;
    prevDbName = process.env.DB_NAME;
    prevNodeEnv = process.env.NODE_ENV;
    process.env.MIGRATION_SIGNING_SECRET = TEST_SECRET;
    clearMigrationNonceCacheForTesting();
    setMigrationRunnerForTesting(null);
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.MIGRATION_SIGNING_SECRET;
    else process.env.MIGRATION_SIGNING_SECRET = prevSecret;

    if (prevDbName === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = prevDbName;

    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;

    clearMigrationNonceCacheForTesting();
    setMigrationRunnerForTesting(null);
  });

  describe('1. HMAC Authentication, Replay Protection & Security Guards', () => {
    it('rejects requests when MIGRATION_SIGNING_SECRET is missing (503 fail-closed)', async () => {
      process.env.MIGRATION_SIGNING_SECRET = '';
      await request(app).post('/api/internal/migrations/run').send({}).expect(503);
    });

    it('rejects requests missing required HMAC headers (401)', async () => {
      await request(app).post('/api/internal/migrations/run').send({}).expect(401);
    });

    it('rejects requests with expired timestamp > 300s (401)', async () => {
      const bodyStr = JSON.stringify({ dryRun: true });
      const headers = buildSignedHeaders({
        method: 'POST',
        reqPath: '/api/internal/migrations/run',
        rawBody: bodyStr,
        timestampOffsetSec: -400,
      });

      await request(app)
        .post('/api/internal/migrations/run')
        .set(headers)
        .set('Content-Type', 'application/json')
        .send(bodyStr)
        .expect(401);
    });

    it('rejects requests with tampered body or invalid signature (401)', async () => {
      const headers = buildSignedHeaders({
        method: 'POST',
        reqPath: '/api/internal/migrations/run',
        rawBody: JSON.stringify({ dryRun: true }),
      });

      await request(app)
        .post('/api/internal/migrations/run')
        .set(headers)
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ dryRun: false }))
        .expect(401);
    });

    it('blocks replay attacks reusing the same nonce (401 on second call)', async () => {
      setMigrationRunnerForTesting({
        runMigrations: async () => ({
          dryRun: true,
          database: 'course_platform_db',
          appliedCount: 0,
          pendingCount: 0,
          pendingMigrations: [],
        }),
        getMigrationStatus: async () => ({}),
      });

      const bodyStr = JSON.stringify({ dryRun: true });
      const fixedNonce = 'replay_test_nonce_1234567890';
      const headers = buildSignedHeaders({
        method: 'POST',
        reqPath: '/api/internal/migrations/run',
        rawBody: bodyStr,
        nonce: fixedNonce,
      });

      await request(app)
        .post('/api/internal/migrations/run')
        .set(headers)
        .set('Content-Type', 'application/json')
        .send(bodyStr)
        .expect(200);

      await request(app)
        .post('/api/internal/migrations/run')
        .set(headers)
        .set('Content-Type', 'application/json')
        .send(bodyStr)
        .expect(401);
    });

    it('accepts valid signed GET /api/internal/migrations/status and POST /api/internal/migrations/run', async () => {
      setMigrationRunnerForTesting({
        getMigrationStatus: async () => ({
          database: 'course_platform_db',
          pendingCount: 1,
          appliedCount: 2,
          failedCount: 0,
        }),
        runMigrations: async ({ dryRun }) => ({
          dryRun,
          database: 'course_platform_db',
          batch: 3,
          appliedCount: dryRun ? 0 : 1,
          appliedMigrations: dryRun ? [] : [{ name: '014_example.sql', executionMs: 12 }],
          pendingCount: dryRun ? 1 : 0,
          pendingMigrations: dryRun ? [{ name: '014_example.sql' }] : [],
          tableCount: 42,
        }),
      });

      const statusHeaders = buildSignedHeaders({
        method: 'GET',
        reqPath: '/api/internal/migrations/status',
        rawBody: '',
      });
      const statusRes = await request(app)
        .get('/api/internal/migrations/status')
        .set(statusHeaders)
        .expect(200);
      assert.strictEqual(statusRes.body.data.pendingCount, 1);

      const runBody = JSON.stringify({ dryRun: false });
      const runHeaders = buildSignedHeaders({
        method: 'POST',
        reqPath: '/api/internal/migrations/run',
        rawBody: runBody,
      });
      const runRes = await request(app)
        .post('/api/internal/migrations/run')
        .set(runHeaders)
        .set('Content-Type', 'application/json')
        .send(runBody)
        .expect(200);
      assert.strictEqual(runRes.body.data.appliedCount, 1);
      assert.strictEqual(runRes.body.data.batch, 3);
    });

    it('invokes seedDefaultCertificateTemplate on non-dry-run POST /api/internal/migrations/run and skips on dry-run', async () => {
      let seedCalls = 0;
      setMigrationRunnerForTesting({
        getMigrationStatus: async () => ({ database: 'course_platform_db', pendingCount: 0 }),
        runMigrations: async ({ dryRun }) => ({
          dryRun,
          database: 'course_platform_db',
          batch: dryRun ? null : 4,
          appliedCount: dryRun ? 0 : 1,
          appliedMigrations: [],
          pendingCount: 0,
          pendingMigrations: [],
          tableCount: 81,
        }),
        seedDefaultCertificateTemplate: async () => {
          seedCalls += 1;
          return {
            success: true,
            action: 'created_default',
            templateId: 64,
            versionId: 112,
          };
        },
      });

      const dryBody = JSON.stringify({ dryRun: true });
      const dryRes = await request(app)
        .post('/api/internal/migrations/run')
        .set(buildSignedHeaders({ method: 'POST', reqPath: '/api/internal/migrations/run', rawBody: dryBody }))
        .set('Content-Type', 'application/json')
        .send(dryBody)
        .expect(200);
      assert.strictEqual(seedCalls, 0);
      assert.strictEqual(dryRes.body.data.defaultTemplateSeed, null);

      const liveBody = JSON.stringify({ dryRun: false });
      const liveRes = await request(app)
        .post('/api/internal/migrations/run')
        .set(buildSignedHeaders({ method: 'POST', reqPath: '/api/internal/migrations/run', rawBody: liveBody }))
        .set('Content-Type', 'application/json')
        .send(liveBody)
        .expect(200);
      assert.strictEqual(seedCalls, 1);
      assert.deepStrictEqual(liveRes.body.data.defaultTemplateSeed, {
        success: true,
        action: 'created_default',
        templateId: 64,
        versionId: 112,
      });
    });

    it('returns 409 when migration advisory lock is busy and masks DB errors on 500', async () => {
      setMigrationRunnerForTesting({
        runMigrations: async () => {
          const err = new Error('Lock held');
          err.statusCode = 409;
          err.code = 'MIGRATION_LOCK_BUSY';
          throw err;
        },
        getMigrationStatus: async () => ({}),
      });

      const body1 = JSON.stringify({ dryRun: false });
      await request(app)
        .post('/api/internal/migrations/run')
        .set(buildSignedHeaders({ method: 'POST', reqPath: '/api/internal/migrations/run', rawBody: body1 }))
        .set('Content-Type', 'application/json')
        .send(body1)
        .expect(409);

      setMigrationRunnerForTesting({
        runMigrations: async () => {
          const err = new Error('Access denied for root@secret-host');
          err.statusCode = 500;
          err.code = 'ER_SYNTAX_ERROR';
          err.failedMigration = '014_broken.sql';
          throw err;
        },
        getMigrationStatus: async () => ({}),
      });

      const body2 = JSON.stringify({ dryRun: false });
      const failRes = await request(app)
        .post('/api/internal/migrations/run')
        .set(buildSignedHeaders({ method: 'POST', reqPath: '/api/internal/migrations/run', rawBody: body2 }))
        .set('Content-Type', 'application/json')
        .send(body2)
        .expect(500);

      assert.strictEqual(failRes.body.failedMigration, '014_broken.sql');
      assert.ok(!JSON.stringify(failRes.body).includes('secret-host'));
    });
  });

  describe('2. Runner Safety, Locking, Dry-Run, Checksums & Failure Recording (Mock DB)', () => {
    function createTempMigrationsDir(files) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-mig-'));
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(dir, name), content, 'utf8');
      }
      return dir;
    }

    it('blocks non-allowlisted databases and blocks production DB writes when NODE_ENV !== production', async () => {
      process.env.DB_NAME = 'unauthorized_db';
      await assert.rejects(() => runMigrations({ silent: true }), /not in allowlist/);

      process.env.DB_NAME = 'softmaxs_course_platform_db';
      process.env.NODE_ENV = 'development';
      await assert.rejects(() => runMigrations({ silent: true }), /Refusing to execute migrations on production/);
    });

    it('rejects duplicate numeric migration IDs before touching the database', async () => {
      const dir = createTempMigrationsDir({
        '001_first.sql': 'SELECT 1;',
        '001_duplicate.sql': 'SELECT 2;',
      });

      try {
        process.env.DB_NAME = 'course_platform_db';
        await assert.rejects(
          () => runMigrations({ migrationsDir: dir, silent: true }),
          /Duplicate migration ID prefix '001'/
        );
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it('dry-run executes zero DDL/DML writes even when tracking table does not exist', async () => {
      const dir = createTempMigrationsDir({
        '001_init.sql': 'CREATE TABLE IF NOT EXISTS demo (id INT);',
      });
      const executedQueries = [];
      const mockConn = {
        async query(sql) {
          executedQueries.push(sql);
          if (sql.includes('SELECT DATABASE()')) return [[{ current_db: 'course_platform_db' }]];
          if (sql.includes('IS_USED_LOCK')) return [[{ lock_holder: null }]];
          if (sql.includes('information_schema.TABLES')) return [[]];
          return [[]];
        },
      };

      try {
        process.env.DB_NAME = 'course_platform_db';
        const res = await runMigrations({ dryRun: true, connection: mockConn, migrationsDir: dir, silent: true });
        assert.strictEqual(res.dryRun, true);
        assert.strictEqual(res.appliedCount, 0);
        assert.strictEqual(res.pendingCount, 1);
        assert.ok(executedQueries.every((q) => q.trim().startsWith('SELECT')));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it('aborts with 409 when GET_LOCK returns 0 (concurrent execution)', async () => {
      const dir = createTempMigrationsDir({ '001_init.sql': 'SELECT 1;' });
      const mockConn = {
        async query(sql) {
          if (sql.includes('SELECT DATABASE()')) return [[{ current_db: 'course_platform_db' }]];
          if (sql.includes('SELECT GET_LOCK')) return [[{ acquired: 0 }]];
          return [[]];
        },
      };

      try {
        process.env.DB_NAME = 'course_platform_db';
        await assert.rejects(
          () => runMigrations({ connection: mockConn, migrationsDir: dir, silent: true }),
          (err) => err.statusCode === 409 && err.code === 'MIGRATION_LOCK_BUSY'
        );
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it('applies pending migrations, skips applied ones, records failures, and always releases GET_LOCK', async () => {
      const dir = createTempMigrationsDir({
        '001_init.sql': 'CREATE TABLE t1 (id INT);',
        '002_fail.sql': 'INVALID SQL STATEMENT;',
      });

      const events = [];
      const mockConn = {
        async query(sql, params) {
          if (sql.includes('SELECT DATABASE()')) return [[{ current_db: 'course_platform_db' }]];
          if (sql.includes('SELECT GET_LOCK')) { events.push('lock'); return [[{ acquired: 1 }]]; }
          if (sql.includes('SELECT RELEASE_LOCK')) { events.push('unlock'); return [[{ released: 1 }]]; }
          if (sql.includes('information_schema.COLUMNS')) {
            return [[
              { COLUMN_NAME: 'checksum' },
              { COLUMN_NAME: 'status' },
              { COLUMN_NAME: 'execution_ms' },
              { COLUMN_NAME: 'error_message' },
            ]];
          }
          if (sql.includes('information_schema.TABLES')) return [[{ TABLE_NAME: 'schema_migrations' }]];
          if (sql.includes('FROM schema_migrations ORDER BY id ASC')) {
            return [[{ migration_name: '001_init.sql', batch: 1, status: 'applied', checksum: null }]];
          }
          if (sql.includes('MAX(batch)')) return [[{ next_batch: 2 }]];
          if (sql === 'INVALID SQL STATEMENT;') {
            const err = new Error('You have an error in your SQL syntax');
            err.code = 'ER_PARSE_ERROR';
            throw err;
          }
          if (
            sql.includes('INSERT INTO schema_migrations') &&
            (params?.[3] === 'failed' || sql.includes("'failed'"))
          ) {
            events.push(`recorded_fail:${params[0]}`);
          }
          return [[]];
        },
      };

      try {
        process.env.DB_NAME = 'course_platform_db';
        await assert.rejects(
          () => runMigrations({ connection: mockConn, migrationsDir: dir, silent: true }),
          (err) => err.failedMigration === '002_fail.sql' && err.code === 'ER_PARSE_ERROR'
        );
        assert.ok(events.includes('lock'));
        assert.ok(events.includes('recorded_fail:002_fail.sql'));
        assert.ok(events.includes('unlock'));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it('dry-run and status report consistent applied/pending counts, tableCount, and missing/mismatched checksums with zero writes', async () => {
      const dir = createTempMigrationsDir({
        '001_legacy.sql': 'CREATE TABLE t1 (id INT);',
        '002_modified.sql': 'CREATE TABLE t2 (id INT);',
        '003_pending.sql': 'CREATE TABLE t3 (id INT);',
      });
      const executedQueries = [];
      const mockConn = {
        async query(sql) {
          executedQueries.push(sql);
          if (sql.includes('SELECT DATABASE()')) return [[{ current_db: 'course_platform_db' }]];
          if (sql.includes('IS_USED_LOCK')) return [[{ lock_holder: null }]];
          if (sql.includes('information_schema.TABLES')) return [[{ TABLE_NAME: 'schema_migrations' }]];
          if (sql.includes('information_schema.COLUMNS')) {
            return [[
              { COLUMN_NAME: 'migration_name' },
              { COLUMN_NAME: 'batch' },
              { COLUMN_NAME: 'applied_at' },
            ]];
          }
          if (sql.includes('FROM schema_migrations ORDER BY id ASC')) {
            return [[
              { migration_name: '001_legacy.sql', batch: 1, status: 'applied', checksum: null },
              { migration_name: '002_modified.sql', batch: 1, status: 'applied', checksum: 'deadbeef'.repeat(8) },
            ]];
          }
          if (sql.includes('FROM information_schema.tables')) {
            return [[{ table_name: 't1' }, { table_name: 't2' }]];
          }
          return [[]];
        },
      };

      try {
        process.env.DB_NAME = 'course_platform_db';
        const statusRes = await getMigrationStatus({ connection: mockConn, migrationsDir: dir });
        const dryRes = await runMigrations({ dryRun: true, connection: mockConn, migrationsDir: dir, silent: true });

        assert.strictEqual(statusRes.totalFiles, 3);
        assert.strictEqual(statusRes.appliedCount, 2);
        assert.strictEqual(statusRes.pendingCount, 1);
        assert.strictEqual(statusRes.tableCount, 2);
        assert.strictEqual(statusRes.missingChecksumCount, 1);
        assert.strictEqual(statusRes.checksumMismatchCount, 1);
        assert.strictEqual(statusRes.applied[0].checksum_status, 'missing');
        assert.strictEqual(statusRes.applied[1].checksum_status, 'mismatch');

        assert.strictEqual(dryRes.dryRun, true);
        assert.strictEqual(dryRes.totalFiles, statusRes.totalFiles);
        assert.strictEqual(dryRes.appliedCount, statusRes.appliedCount);
        assert.strictEqual(dryRes.pendingCount, statusRes.pendingCount);
        assert.strictEqual(dryRes.wouldApplyCount, statusRes.pendingCount);
        assert.strictEqual(dryRes.tableCount, statusRes.tableCount);
        assert.strictEqual(dryRes.missingChecksumCount, 1);
        assert.strictEqual(dryRes.checksumMismatchCount, 1);
        assert.ok(executedQueries.every((q) => q.trim().startsWith('SELECT')));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
