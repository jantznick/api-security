#!/usr/bin/env node
/**
 * Makes the Acme Retail organization on the home copy, with one project, five services and the
 * documented topology, and keeps the owner's sign-in and the five keys in KEYS_FILE (mode 600).
 * Safe to run again: it only makes what is missing. Prints no secrets.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';

const DOMAIN = process.env.HOME_DOMAIN || 'apiglimpse.jantz.me';
const API = `https://api.${DOMAIN}/api`;
const KEYS_FILE = process.env.KEYS_FILE || `${homedir()}/.config/apiglimpse-acme.env`;
const SERVICES = ['web-storefront', 'storefront-api', 'commerce-api', 'fulfillment-api', 'ledger-api'];
const envName = (service) => `ACME_KEY_${service.toUpperCase().replaceAll('-', '_')}`;

const saved = new Map();
if (existsSync(KEYS_FILE)) {
  for (const line of readFileSync(KEYS_FILE, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) saved.set(m[1], m[2]);
  }
}
function save(name, value) {
  saved.set(name, value);
  const lines = [...saved].map(([k, v]) => `${k}=${v}`);
  writeFileSync(KEYS_FILE, `# Acme demo on the home copy (deploy/acme-home). Never commit.\n${lines.join('\n')}\n`, { mode: 0o600 });
}

const jar = new Map();
let csrf;
async function call(method, path, body, okay = []) {
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  if (method !== 'GET' && !csrf && jar.size) {
    csrf = (await (await fetch(`${API}/auth/csrf`, { headers: { cookie: cookie() } })).json()).csrfToken;
  }
  const resp = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: `https://app.${DOMAIN}`,
      cookie: cookie(),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    body: body && JSON.stringify(body),
  });
  for (const c of resp.headers.getSetCookie()) {
    const [pair] = c.split(';');
    jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok && !okay.includes(resp.status)) throw new Error(`${method} ${path}: ${resp.status} ${data.error || ''}`);
  return { status: resp.status, ...data };
}

if (!saved.has('ACME_OWNER_PASSWORD')) {
  save('ACME_OWNER_EMAIL', 'acme-demo@apiglimpse.test');
  save('ACME_OWNER_PASSWORD', randomBytes(24).toString('base64url'));
}
const login = { email: saved.get('ACME_OWNER_EMAIL'), password: saved.get('ACME_OWNER_PASSWORD') };
if ((await call('POST', '/auth/login', login, [400, 401])).status !== 200) await call('POST', '/auth/register', login);

const { projects } = await call('GET', '/projects');
let project = projects.find((p) => p.organization?.slug === 'acme-retail' && p.name === 'Online store');
if (!project) {
  const made = await call('POST', '/orgs', { name: 'Acme Retail', slug: 'acme-retail' });
  await call('PATCH', `/projects/${made.project.id}`, { name: 'Online store' });
  project = made.project;
}
save('ACME_PROJECT_ID', project.id);

const { services } = await call('GET', `/projects/${project.id}/services`);
for (const name of SERVICES) {
  const there = services.some((s) => s.name === name);
  if (there && !saved.has(envName(name))) throw new Error(`${name} exists but its key is not in ${KEYS_FILE}`);
  if (!there) save(envName(name), (await call('POST', `/projects/${project.id}/services`, { name })).apiKey);
}

const baseline = JSON.parse(readFileSync(new URL('baseline.json', import.meta.url), 'utf8'));
await call('PUT', `/projects/${project.id}/topology/baseline`, { baseline });
if (!saved.has('ACME_LIVE_SINCE')) save('ACME_LIVE_SINCE', new Date().toISOString());
console.log(`Ready: Acme Retail, project ${project.id}, ${SERVICES.length} services. Keys are in ${KEYS_FILE}`);
