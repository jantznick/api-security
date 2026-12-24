/**
 * Runs before a new version takes traffic (Railway pre-deploy command, home entrypoint):
 * refuses settings that must never be public, creates the database if it is missing, then
 * applies migrations. A non-zero exit stops the release and the old version keeps running.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { settingsProblems } from './settings.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { Client } = createRequire(path.join(root, 'backend/package.json'))('pg');

const problems = settingsProblems(process.env);
if (problems.length) {
  console.error(`Release stopped:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const url = new URL(process.env.DATABASE_URL);
const name = decodeURIComponent(url.pathname.slice(1));
url.pathname = '/postgres';
const db = new Client({ connectionString: url.toString() });
await db.connect();
const { rowCount } = await db.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
if (!rowCount) {
  await db.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
  console.log(`Created database ${name}`);
}
await db.end();

const run = spawnSync('node', ['scripts/safe-migrate.js'], {
  cwd: path.join(root, 'backend'),
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
