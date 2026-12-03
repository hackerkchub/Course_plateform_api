import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');
const testsRoot = path.join(backendRoot, 'tests');

function discoverTestFiles(dir) {
  if (!fs.existsSync(dir)) return [];

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...discoverTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
      files.push(path.relative(backendRoot, fullPath));
    }
  }

  return files.sort();
}

const rawArgs = process.argv.slice(2);
const flags = [];
const explicitTargets = [];

for (const arg of rawArgs) {
  if (arg.startsWith('-')) {
    flags.push(arg);
  } else if (arg.endsWith('.test.js') || arg.endsWith('.js')) {
    const resolved = path.resolve(backendRoot, arg);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      explicitTargets.push(path.relative(backendRoot, resolved));
    }
  }
}

const targets = explicitTargets.length > 0 ? explicitTargets : discoverTestFiles(testsRoot);

if (targets.length === 0) {
  console.error('No *.test.js files found under tests/');
  process.exit(1);
}

const childEnv = {
  ...process.env,
  NODE_ENV: 'test',
  MOCK_NOTIFICATIONS: process.env.MOCK_NOTIFICATIONS || 'true',
};

const result = spawnSync(process.execPath, ['--test', ...flags, ...targets], {
  cwd: backendRoot,
  env: childEnv,
  stdio: 'inherit',
});

if (result.error) {
  console.error('Failed to launch node --test:', result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
