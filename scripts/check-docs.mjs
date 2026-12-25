#!/usr/bin/env node
/**
 * Do the docs still fit the code? Runs in CI.
 *
 *   node scripts/check-docs.mjs          no network
 *   node scripts/check-docs.mjs --npm    also: is every package that is called "Available" on npm?
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

/** Plans and checklists from before December 2026. They say what was meant then, so they aren't checked. */
const OLD = new Set(
  `ACME_DEMO_SMOKE ACME_EVIDENCE AGENTS_VS_LANGUAGE_CONNECTORS LAUNCH_NEXT MARKETING_PLAN MARKETING_READY NEXT_PHASE NEXT_STEPS
   PARALLEL_PLAN PRODUCTIZATION PROTECT_MODE RAILWAY RAILWAY_ACME_DEMO RENDER SAAS_PLAN SALES_DEMO_PLAN SALES_FEATURES_PLAN`
    .split(/\s+/)
    .map((name) => `docs/${name}.md`),
);

/** Sentences that were true once. */
const NOT_TRUE_ANYMORE = [
  [/API Glimpse URL/, 'only the key is needed'],
  [/PROJECT_KEY|project API key/i, 'a key belongs to a service'],
  [/publish:npm|publish\.mjs/, 'scripts/npm-packages.mjs publishes'],
  [/middleware protect/i, 'no connector can block'],
];

const problems = [];
const report = (file, text) => problems.push(`${file}: ${text}`);

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file && existsSync(file));
const read = (file) => readFileSync(file, 'utf8');
const docs = files.filter((file) => file.endsWith('.md') && !OLD.has(file));
const site = files.filter((file) => /^(marketing|frontend)\/src\/.*\.jsx?$/.test(file) && !/\.test\./.test(file));
const code = files.filter((file) => /\.(m?[jt]sx?|mts|cjs|py|go|java|cs|lua|sh|ya?ml|env|prisma|conf|example)$|Dockerfile$/.test(file));

// 1. Every setting in the docs exists in the code, and every setting of the server is in the docs.
const allCode = code.filter((file) => file !== 'scripts/check-docs.mjs').map(read).join('\n');
const inCode = new Set(allCode.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g));
const allDocs = files.filter((file) => /\.md$|\.example$/.test(file)).map(read).join('\n');
/** From other programs, or a placeholder in an example. */
const NOT_OURS = /^(DEV|YOUR|NEW)_|^POSTGRES_HOST_AUTH_METHOD$/;
for (const file of docs) {
  for (const [, name] of read(file).matchAll(/(?<![\w$.{/-])([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?=`|=|\s|"|,|\})/g)) {
    if (!inCode.has(name) && !NOT_OURS.test(name) && !existsSync(`docs/${name}.md`)) report(file, `the setting ${name} doesn't exist`);
  }
}
const server = code.filter((file) => /^(backend|ingest|agent|server)\//.test(file) && !/\/(test|scripts)\//.test(file));
const used = new Set(server.flatMap((file) => [...read(file).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map((found) => found[1])));
for (const name of used) if (!new RegExp(`\\b${name}\\b`).test(allDocs)) report('docs/SETTINGS.md', `${name} is missing`);

// 2. Every variable in the table for Railway is sent there by the script.
const railway = read('deploy/railway/railway.sh');
const table = read('deploy/railway/README.md').split('| Variable |')[1].split('\n\n')[0];
for (const [name] of table.matchAll(/\b[A-Z]+(?:_[A-Z]+)+\b/g)) {
  if (!new RegExp(`(put|for v in|\\\\\\n)[^;]*\\b${name}\\b`).test(railway)) report('deploy/railway/railway.sh', `setup doesn't send ${name}`);
}

// 3. Links and file names.
for (const file of docs) {
  const text = read(file).replace(/```.*?```/gs, '');
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(link)) continue;
    const target = link.split('#')[0];
    const at = target.startsWith('/') ? join('docs-site/docs', `${target}.md`) : join(dirname(file), target);
    if (!existsSync(at)) report(file, `the link ${link} leads nowhere`);
  }
  for (const [, name] of text.matchAll(/`((?:agent|backend|connectors|demo|deploy|docs|docs-site|frontend|ingest|marketing|packages|scripts|server)\/[\w./@-]+\.\w+)`/g)) {
    if (/\/v[\dX.]+[\dXYZ.]+$|\.env$/.test(name)) continue; // a git tag, or a file you make yourself
    if (!existsSync(name) && !existsSync(join(dirname(file), name))) report(file, `there is no ${name}`);
  }
}

// 4. "Available" is only said of packages that we publish.
const ours = [...read('scripts/npm-packages.mjs').match(/const NAMES = \[(.*?)\]/)[1].matchAll(/'(\w+)'/g)].map((found) => `@apiglimpse/${found[1]}`);
const available = new Set();
for (const file of [...docs, ...site]) {
  for (const line of read(file).split('\n')) {
    if (!/npm (install|i) |\bAvailable\b/.test(line)) continue;
    for (const [name] of line.matchAll(/@apiglimpse\/[\w-]+/g)) {
      available.add(name);
      if (!ours.includes(name)) report(file, `${name} is offered, but we don't publish it`);
    }
  }
}
if (process.argv.includes('--npm')) {
  for (const name of available) {
    const res = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`);
    if (!res.ok) report('npm', `${name} is called available, but npm answers ${res.status}`);
  }
}

// 5. Sentences that are no longer true.
for (const file of [...docs, ...site]) {
  read(file)
    .split('\n')
    .forEach((line, i) => {
      for (const [phrase, why] of NOT_TRUE_ANYMORE) {
        if (phrase.test(line)) report(`${file}:${i + 1}`, `"${line.match(phrase)[0]}": ${why}`);
      }
    });
}

if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log(`docs: ok (${docs.length} pages, ${used.size} settings)`);
