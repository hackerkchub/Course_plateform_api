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

const PRODUCTION_DB_NAMES = Object.freeze([
  'softmaxs_course_platform_db',
  'g9expert_course_plateform_db',
  'vidyarthiwala_db',
  'g9expert_vidyarthiwala_db',
  'g9expert_vidyarthiwala',
]);

export const EXPECTED_BLOG_SCHEMA = {
  blog_categories: [
    ['id', 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY'],
    ['name', 'VARCHAR(100) NOT NULL'],
    ['slug', 'VARCHAR(120) NOT NULL'],
    ['description', 'TEXT NULL'],
    ['icon_url', 'VARCHAR(500) NULL'],
    ['display_order', 'INT NOT NULL DEFAULT 0'],
    ['is_active', 'TINYINT(1) NOT NULL DEFAULT 1'],
    ['created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'],
    ['updated_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'],
  ],
  blogs: [
    ['id', 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY'],
    ['title', 'VARCHAR(255) NOT NULL'],
    ['slug', 'VARCHAR(255) NOT NULL'],
    ['excerpt', 'TEXT NULL'],
    ['content', 'LONGTEXT NOT NULL'],
    ['featured_image', 'VARCHAR(500) NULL'],
    ['featured_image_alt', 'VARCHAR(255) NULL'],
    ['category_id', 'INT UNSIGNED NULL'],
    ['author_id', 'INT UNSIGNED NULL'],
    ['author_type', "ENUM('admin', 'instructor') NOT NULL DEFAULT 'admin'"],
    ['author_name_snapshot', 'VARCHAR(150) NULL'],
    ['instructor_id', 'INT UNSIGNED NULL'],
    ['status', "ENUM('draft', 'pending_review', 'approved', 'published', 'rejected', 'archived', 'scheduled') NOT NULL DEFAULT 'draft'"],
    ['is_featured', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ['reading_time_minutes', 'INT UNSIGNED NOT NULL DEFAULT 5'],
    ['view_count', 'INT UNSIGNED NOT NULL DEFAULT 0'],
    ['share_count', 'INT UNSIGNED NOT NULL DEFAULT 0'],
    ['published_at', 'DATETIME NULL'],
    ['scheduled_publish_at', 'DATETIME NULL'],
    ['reviewed_by', 'INT UNSIGNED NULL'],
    ['reviewed_at', 'DATETIME NULL'],
    ['rejection_reason', 'TEXT NULL'],
    ['seo_title', 'VARCHAR(255) NULL'],
    ['seo_description', 'VARCHAR(500) NULL'],
    ['seo_keywords', 'VARCHAR(500) NULL'],
    ['canonical_url', 'VARCHAR(500) NULL'],
    ['og_image_url', 'VARCHAR(500) NULL'],
    ['created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'],
    ['updated_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'],
    ['deleted_at', 'DATETIME NULL'],
  ],
  blog_tags: [
    ['id', 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY'],
    ['name', 'VARCHAR(100) NOT NULL'],
    ['slug', 'VARCHAR(120) NOT NULL'],
    ['created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'],
  ],
  blog_tag_relations: [
    ['blog_id', 'INT UNSIGNED NOT NULL'],
    ['tag_id', 'INT UNSIGNED NOT NULL'],
  ],
  blog_review_history: [
    ['id', 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY'],
    ['blog_id', 'INT UNSIGNED NOT NULL'],
    ['actor_id', 'INT UNSIGNED NULL'],
    ['action', 'VARCHAR(50) NOT NULL'],
    ['previous_status', 'VARCHAR(50) NULL'],
    ['new_status', 'VARCHAR(50) NOT NULL'],
    ['notes', 'TEXT NULL'],
    ['created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'],
  ],
};

function isTypeCompatible(columnName, actualColumnType = '', expectedDef = '') {
  const actual = String(actualColumnType).toLowerCase();
  const expected = String(expectedDef).toLowerCase();

  if (columnName === 'status') {
    return ['draft', 'pending_review', 'approved', 'published', 'rejected', 'archived', 'scheduled']
      .every(val => actual.includes(`'${val}'`));
  }
  if (columnName === 'author_type') {
    return actual.includes("'admin'") && actual.includes("'instructor'");
  }
  if (expected.startsWith('longtext')) {
    return actual.includes('longtext') || actual.includes('mediumtext') || actual.includes('text');
  }
  return true;
}

export async function inspectBlogSchema(connection, dbName) {
  const tableNames = Object.keys(EXPECTED_BLOG_SCHEMA);
  const [existingTableRows] = await connection.query(
    `SELECT TABLE_NAME
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'`,
    [dbName]
  );
  const existingTables = new Set(existingTableRows.map(r => r.TABLE_NAME));

  const missingTables = tableNames.filter(t => !existingTables.has(t));
  const missingColumns = {};
  const incompatibleColumns = [];
  const plannedStatements = [];

  const sqlPath = path.resolve(__dirname, './ensure_blog_tables_compatible.sql');
  const createSql = fs.readFileSync(sqlPath, 'utf8');

  if (missingTables.length > 0) {
    for (const table of missingTables) {
      const regex = new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\s*\\([\\s\\S]*?\\)\\s*ENGINE=[^;]+;`, 'i');
      const match = createSql.match(regex);
      if (match) {
        plannedStatements.push(match[0]);
      }
    }
  }

  for (const [tableName, expectedCols] of Object.entries(EXPECTED_BLOG_SCHEMA)) {
    if (!existingTables.has(tableName)) continue;

    const [colRows] = await connection.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
      [dbName, tableName]
    );
    const colMap = new Map(colRows.map(c => [c.COLUMN_NAME, c]));
    const missingForTable = [];

    for (const [colName, colDef] of expectedCols) {
      if (colName === 'id') continue; // never alter PK automatically
      const actualCol = colMap.get(colName);
      if (!actualCol) {
        missingForTable.push([colName, colDef]);
        plannedStatements.push(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${colName}\` ${colDef};`);
      } else if (!isTypeCompatible(colName, actualCol.COLUMN_TYPE, colDef)) {
        incompatibleColumns.push({
          table: tableName,
          column: colName,
          actualType: actualCol.COLUMN_TYPE,
          expectedDef: colDef,
        });
      }
    }

    if (missingForTable.length > 0) {
      missingColumns[tableName] = missingForTable.map(([c]) => c);
    }
  }

  return {
    database: dbName,
    expectedTables: tableNames,
    missingTables,
    missingColumns,
    incompatibleColumns,
    plannedStatements,
  };
}

export async function ensureBlogSchema({ dryRun = false, confirmProduction = false } = {}) {
  const dbName = process.env.DB_NAME || 'course_platform_db';
  const nodeEnv = process.env.NODE_ENV || 'development';

  if (!ALLOWED_PRODUCTION_DATABASES.includes(dbName)) {
    throw new Error(`Safety abort: Target database '${dbName}' is not in allowlist: ${ALLOWED_PRODUCTION_DATABASES.join(', ')}`);
  }

  const isProdTarget = PRODUCTION_DB_NAMES.includes(dbName);
  if (!dryRun && isProdTarget && (!confirmProduction || nodeEnv !== 'production')) {
    throw new Error(
      `Safety abort: Writing to production database '${dbName}' requires NODE_ENV=production and --confirm-production.`
    );
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: dbName,
    multipleStatements: true,
  });

  try {
    const [dbRows] = await connection.query('SELECT DATABASE() AS current_db');
    const activeDb = dbRows[0]?.current_db;
    if (activeDb !== dbName || !ALLOWED_PRODUCTION_DATABASES.includes(activeDb)) {
      throw new Error(`Safety abort: Active DB '${activeDb}' does not match expected '${dbName}'.`);
    }

    const report = await inspectBlogSchema(connection, activeDb);

    if (dryRun) {
      console.log('=== DRY-RUN BLOG SCHEMA AUDIT (NO CHANGES EXECUTED) ===');
      console.log('Target Database:', report.database);
      console.log('Missing Tables:', report.missingTables.length ? report.missingTables.join(', ') : 'none');
      console.log('Missing Columns:', Object.keys(report.missingColumns).length ? JSON.stringify(report.missingColumns) : 'none');
      console.log('Incompatible Columns:', report.incompatibleColumns.length ? JSON.stringify(report.incompatibleColumns) : 'none');
      console.log('Planned SQL Statements:', report.plannedStatements.length);
      for (const stmt of report.plannedStatements) {
        console.log('\n' + stmt);
      }
      return report;
    }

    for (const stmt of report.plannedStatements) {
      await connection.query(stmt);
    }

    console.log('✅ Blog schema verified/updated safely without data loss.');
    console.log('   Database:', activeDb);
    console.log('   Executed statements:', report.plannedStatements.length);
    return report;
  } finally {
    await connection.end();
  }
}

const isDirectCall = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCall) {
  const dryRun = process.argv.includes('--dry-run');
  const confirmProduction = process.argv.includes('--confirm-production');
  ensureBlogSchema({ dryRun, confirmProduction })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Blog schema compatibility check failed:', err.message);
      process.exit(1);
    });
}
