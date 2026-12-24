import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { siteFor } from '../hosts.js';
import { settingsProblems } from '../settings.js';
import { createSite, marketingPages } from '../static.js';

const cfg = { domain: 'apiglimpse.com', marketingHost: 'www.apiglimpse.com' };

test('hosts map to the right part', () => {
  const cases = {
    'api.apiglimpse.com': 'core',
    'COLLECT.apiglimpse.com:443': 'collect',
    'app.apiglimpse.com': 'app',
    'docs.apiglimpse.com': 'docs',
    'www.apiglimpse.com': 'marketing',
    'apiglimpse.com': 'redirect',
    'x.up.railway.app': null,
    'api.apiglimpse.com.evil.test': null,
  };
  for (const [h, want] of Object.entries(cases)) assert.equal(siteFor(h, cfg), want, h);
});

test('public settings are checked, private copies only need the basics', () => {
  const ok = {
    DATABASE_URL: 'x',
    SESSION_SECRET: 's'.repeat(40),
    ADMIN_EMAIL: 'owner@company.dev',
    RESEND_API_KEY: 'k',
    RESEND_FROM_EMAIL: 'f',
  };
  assert.deepEqual(settingsProblems(ok), []);
  assert.equal(settingsProblems({ ...ok, ADMIN_EMAIL: 'admin@example.com' }).length, 1);
  assert.equal(settingsProblems({ ...ok, AUTH_LOG_CODES: 'true' }).length, 1);
  assert.equal(settingsProblems({ ...ok, RESEND_API_KEY: '' }).length, 1);
  assert.deepEqual(
    settingsProblems({ DATABASE_URL: 'x', SESSION_SECRET: ok.SESSION_SECRET, PRIVATE_INSTALL: 'true', AUTH_LOG_CODES: 'true' }),
    [],
  );
});

async function serve(handler, fn) {
  const s = http.createServer(handler).listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  try {
    await fn((p) => fetch(`http://127.0.0.1:${s.address().port}${p}`));
  } finally {
    s.close();
    s.closeAllConnections();
  }
}

test('marketing: page titles, real 404s, robots and sitemap', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ag-'));
  mkdirSync(path.join(root, 'assets'));
  writeFileSync(path.join(root, 'assets/a.js'), 'ok');
  writeFileSync(path.join(root, '_redirects'), 'x');
  writeFileSync(
    path.join(root, 'index.html'),
    '<head><title>T</title><meta name="description" content="d" /><link rel="canonical" href="x" /></head>',
  );
  const pages = {
    '/': { title: 'Home', description: 'h' },
    '/pricing': { title: 'Pricing <1>', description: 'p' },
    '/login': { title: 'Sign in', description: 's', noindex: true },
  };
  const opts = { root, pages, siteUrl: 'https://www.apiglimpse.com' };
  const site = createSite({
    root,
    mode: 'spa',
    virtual: marketingPages(opts),
    knownRoute: (p) => p in pages,
    headers: { 'X-Test': '1' },
  });
  await serve(site, async (get) => {
    const pricing = await get('/pricing?utm_source=x');
    assert.equal(pricing.status, 200);
    const html = await pricing.text();
    assert.match(html, /<title>Pricing &lt;1&gt;<\/title>/);
    assert.match(html, /href="https:\/\/www\.apiglimpse\.com\/pricing"/);
    assert.equal((await get('/pricing/')).status, 200);
    assert.equal((await get('/nope')).status, 404);
    assert.equal((await get('/assets/missing.js')).status, 404);
    assert.equal((await get('/_redirects')).status, 404);
    assert.equal((await get('/..%2f..%2fetc%2fpasswd')).status, 404);
    assert.equal((await get('/%E0%A4%A')).status, 400);
    assert.match((await get('/assets/a.js')).headers.get('cache-control'), /immutable/);
    assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/www/);
    const map = await (await get('/sitemap.xml')).text();
    assert.ok(map.includes('/pricing') && !map.includes('/login'));
  });
  assert.match(marketingPages({ ...opts, noindex: true })['/robots.txt'], /Disallow: \//);
});
