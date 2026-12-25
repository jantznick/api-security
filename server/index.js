/**
 * API Glimpse as one process, for a small host: core API, ingest, collector and the three
 * static sites, picked by host name. Postgres is the only other service.
 *
 *   SITE_DOMAIN     apiglimpse.com       api. collect. app. docs. are served under it
 *   MARKETING_HOST  www.apiglimpse.com   the apex and www redirect to this one
 *   PORT            8080                 LISTEN_PORTS (comma list) adds more, for the home copy
 *   CLIENT_IP_HEADER x-real-ip           header the host's proxy sets to the visitor's address
 *   NOINDEX         true on staging      keeps search engines out
 *   PREVIEW_TOKEN   unset normally       see previewHost()
 *
 * Ingest listens on 127.0.0.1 only: the collector is its one caller.
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const domain = (process.env.SITE_DOMAIN || 'apiglimpse.com').toLowerCase();
const marketingHost = (process.env.MARKETING_HOST || `www.${domain}`).toLowerCase();
const INGEST_PORT = Number(process.env.INGEST_PORT || 3002);
// Read by the collector when it is imported below.
process.env.INGEST_URL = `http://127.0.0.1:${INGEST_PORT}`;

const { siteFor } = await import('./hosts.js');
const { createSite, marketingPages } = await import('./static.js');
const { default: core, onCoreStart } = await import('../backend/server.js');
const { default: prisma } = await import('../backend/lib/prisma.js');
const { default: ingest } = await import('../ingest/server.js');
const { default: collect, flushToIngest } = await import('../agent/src/server.js');

const sites = process.env.SITES_DIR || path.join(here, '../sites');
const noindex = process.env.NOINDEX === 'true';
const siteUrl = `https://${marketingHost}`;
const pages = JSON.parse(readFileSync(path.join(sites, 'pageMeta.json'), 'utf8'));

function siteHeaders({ inlineScripts = false, index = true } = {}) {
  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      `script-src 'self'${inlineScripts ? " 'unsafe-inline'" : ''}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self' https://api.${domain}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(index && !noindex ? {} : { 'X-Robots-Tag': 'noindex' }),
  };
}

const routes = {
  core,
  collect,
  marketing: createSite({
    root: path.join(sites, 'marketing'),
    mode: 'spa',
    virtual: marketingPages({ root: path.join(sites, 'marketing'), pages, siteUrl, noindex }),
    knownRoute: (p) => p in pages,
    headers: siteHeaders(),
  }),
  app: createSite({
    root: path.join(sites, 'app'),
    mode: 'spa',
    virtual: { '/robots.txt': 'User-agent: *\nDisallow: /\n' },
    headers: siteHeaders({ index: false }),
  }),
  docs: createSite({
    root: path.join(sites, 'docs'),
    mode: 'pages',
    // VitePress puts its page data and theme switch in inline scripts.
    headers: siteHeaders({ inlineScripts: true }),
  }),
  redirect(req, res) {
    res.writeHead(301, { Location: `${siteUrl}${req.url}` }).end();
  },
};

/**
 * Try a deployment before DNS points at it: with PREVIEW_TOKEN set, a request carrying the
 * token may name the host it wants. Without the variable the headers are ignored.
 */
function previewHost(req) {
  const want = process.env.PREVIEW_TOKEN;
  const got = req.headers['x-preview-token'];
  if (!want || want.length < 24 || typeof got !== 'string' || got.length !== want.length) return null;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want)) ? req.headers['x-preview-host'] : null;
}

const ipHeader = process.env.CLIENT_IP_HEADER?.toLowerCase();

async function health(res) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
  } catch {
    res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"status":"database unavailable"}');
  }
}

function onRequest(req, res) {
  if (req.url === '/healthz') {
    health(res);
    return;
  }
  const site = siteFor(previewHost(req) || req.headers.host, { domain, marketingHost });
  delete req.headers['x-preview-token'];
  if (!site) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found\n');
    return;
  }
  if (ipHeader && req.headers[ipHeader]) {
    // The apps read the visitor's address from X-Forwarded-For (one trusted hop).
    req.headers['x-forwarded-for'] = req.headers[ipHeader];
  }
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  routes[site](req, res);
}

const ingestServer = http.createServer(ingest).listen(INGEST_PORT, '127.0.0.1');
const ports = [
  ...new Set([process.env.PORT || '8080', ...(process.env.LISTEN_PORTS || '').split(',')]),
].map((p) => Number(p)).filter(Boolean);
const servers = ports.map((port) =>
  http.createServer(onRequest).listen(port, () => console.log(`API Glimpse (${domain}) on :${port}`)),
);
onCoreStart();

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(0), 8000).unref();
  await Promise.all(
    servers.map((s) => new Promise((done) => {
      s.close(done);
      s.closeIdleConnections();
    })),
  );
  // Samples the collector has accepted but not written yet.
  await flushToIngest({ final: true }).catch(() => {});
  ingestServer.close();
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
