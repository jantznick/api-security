#!/usr/bin/env node
/**
 * The npm packages, always five of the same version.
 *
 *   node scripts/npm-packages.mjs version 0.1.1   sets that version in all of them
 *   node scripts/npm-packages.mjs pack out        makes the files npm would get, in out/
 *   node scripts/npm-packages.mjs publish         packs, then publishes what npm doesn't have yet
 *
 * In the repo the packages point at each other with file:../shared. In a packed file that becomes ^0.1.0.
 * Guide: docs/NPM_PUBLISH.md
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** For the packages only, not for the rest of the repo. */
const LICENSE = join(ROOT, 'packages/LICENSE');
/** In this order: each one only needs those before it. */
const NAMES = ['shared', 'middleware', 'fastify', 'nestjs', 'next'];

const manifest = (name) => join(ROOT, 'packages', name, 'package.json');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
const npm = (args, cwd = ROOT) => execFileSync('npm', args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

function fail(message) {
  console.error(message);
  process.exit(1);
}

function commonVersion() {
  const versions = new Set(NAMES.map((name) => read(manifest(name)).version));
  if (versions.size > 1) fail(`The packages have different versions: ${[...versions].join(', ')}`);
  return [...versions][0];
}

/** @returns {string[]} the packed files, in publishing order */
export function pack(to) {
  const out = resolve(to);
  mkdirSync(out, { recursive: true });
  const version = commonVersion();
  npm(['run', 'build'], join(ROOT, 'packages/nestjs'));
  const work = mkdtempSync(join(tmpdir(), 'npm-packages-'));
  return NAMES.map((name) => {
    const from = join(ROOT, 'packages', name);
    const { scripts, devDependencies, overrides, ...pkg } = read(manifest(name));
    for (const dependency of Object.keys(pkg.dependencies || {})) {
      if (dependency.startsWith('@apiglimpse/')) pkg.dependencies[dependency] = `^${version}`;
    }
    const folder = join(work, name);
    mkdirSync(folder);
    for (const file of pkg.files) cpSync(join(from, file), join(folder, file), { recursive: true });
    if (existsSync(LICENSE)) cpSync(LICENSE, join(folder, 'LICENSE'));
    write(join(folder, 'package.json'), pkg);
    return join(out, JSON.parse(npm(['pack', '--json', '--pack-destination', out], folder))[0].filename);
  });
}

function isPublished(name, version) {
  try {
    return execFileSync('npm', ['view', `@apiglimpse/${name}@${version}`, 'version'], { stdio: 'pipe', encoding: 'utf8' }).trim() === version;
  } catch (error) {
    if (/E404/.test(error.stderr)) return false;
    throw error;
  }
}

/** @param {boolean} [dryRun] everything except the publishing itself: npm only says what it would do */
function publish(dryRun = false) {
  if (!existsSync(LICENSE)) (dryRun ? console.warn : fail)('There is no packages/LICENSE yet. The packages say MIT, so it goes in first.');
  const version = commonVersion();
  const files = pack(mkdtempSync(join(tmpdir(), 'npm-publish-')));
  NAMES.forEach((name, i) => {
    if (isPublished(name, version)) {
      console.log(`@apiglimpse/${name}@${version} is there already`);
      return;
    }
    execFileSync('npm', ['publish', files[i], '--access', 'public', ...(dryRun ? ['--dry-run'] : [])], { stdio: 'inherit' });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const [command, value] = args;
  /** One word too many can be a wish we don't know, such as --dry. Publishing can't be undone. */
  const exactly = (...words) => args.join(' ') === words.join(' ');
  if (command === 'pack' && value && !value.startsWith('-') && args.length === 2) console.log(pack(value).join('\n'));
  else if (exactly('publish')) publish();
  else if (exactly('publish', '--dry-run')) publish(true);
  else if (command === 'version' && args.length === 2 && /^\d+\.\d+\.\d+$/.test(value || '')) {
    for (const name of NAMES) write(manifest(name), { ...read(manifest(name)), version: value });
  } else fail('Use: version 0.1.1 | pack <folder> | publish | publish --dry-run');
}
