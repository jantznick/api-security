/**
 * Small static file handler for the three sites (marketing, dashboard, docs).
 * The file list is read once at start, so a request can only ever name a file that was
 * built into the image; .br and .gz twins made by precompress.js are used when accepted.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function walk(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    return d.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/**
 * @param {object} o
 * @param {string} o.root       folder with the built site
 * @param {'spa'|'pages'} o.mode spa: unknown paths get index.html; pages: real .html files + 404.html
 * @param {Record<string, string>} [o.virtual] path -> text that replaces or adds a file
 * @param {(p: string) => boolean} [o.knownRoute] spa: is this a real page? (else index.html with status 404)
 * @param {Record<string, string>} o.headers sent with every response
 */
export function createSite({ root, mode, virtual = {}, knownRoute = () => true, headers }) {
  const files = new Map();
  for (const rel of walk(root)) {
    if (/\.(br|gz)$/.test(rel) || path.basename(rel).startsWith('_')) continue;
    const full = path.join(root, rel);
    const { size } = statSync(full);
    files.set(`/${rel}`, {
      full,
      size,
      type: TYPES[path.extname(rel).toLowerCase()] || 'application/octet-stream',
      etag: `"${createHash('sha1').update(readFileSync(full)).digest('base64url').slice(0, 20)}"`,
      br: existsSync(`${full}.br`),
      gz: existsSync(`${full}.gz`),
    });
  }
  for (const [p, text] of Object.entries(virtual)) {
    const body = Buffer.from(text);
    files.set(p, {
      body,
      size: body.length,
      type: TYPES[path.extname(p).toLowerCase()] || TYPES['.html'],
      etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`,
    });
  }

  function lookup(p) {
    if (files.has(p)) return { file: files.get(p), status: 200 };
    const bare = p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
    if (mode === 'pages') {
      const file = files.get(`${bare}.html`) || files.get(`${bare === '/' ? '' : bare}/index.html`);
      return file ? { file, status: 200 } : { file: files.get('/404.html'), status: 404 };
    }
    // A missing asset is a plain 404, never the app shell.
    if (path.extname(bare) || p.startsWith('/assets/')) return { file: null, status: 404 };
    return {
      file: files.get(bare) || files.get('/index.html'),
      status: knownRoute(bare) ? 200 : 404,
    };
  }

  return function handle(req, res) {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let p;
    try {
      p = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const { file, status } = lookup(p);
    if (!file) {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found\n');
      return;
    }
    res.setHeader('Content-Type', file.type);
    res.setHeader('ETag', file.etag);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader(
      'Cache-Control',
      p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    if (status === 200 && req.headers['if-none-match'] === file.etag) {
      res.writeHead(304).end();
      return;
    }
    if (file.body) {
      res.writeHead(status, { 'Content-Length': file.size });
      res.end(req.method === 'HEAD' ? undefined : file.body);
      return;
    }
    const accept = String(req.headers['accept-encoding'] || '');
    let { full } = file;
    if (file.br && /\bbr\b/.test(accept)) {
      full += '.br';
      res.setHeader('Content-Encoding', 'br');
    } else if (file.gz && /\bgzip\b/.test(accept)) {
      full += '.gz';
      res.setHeader('Content-Encoding', 'gzip');
    }
    res.writeHead(status);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(full)
      .on('error', () => res.destroy())
      .pipe(res);
  };
}

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Per-page copies of the marketing index.html with that page's title, description and canonical
 * URL, plus robots.txt and sitemap.xml. `pages` is marketing/src/lib/pageMeta.json.
 */
export function marketingPages({ root, pages, siteUrl, noindex }) {
  const template = readFileSync(path.join(root, 'index.html'), 'utf8');
  const out = {};
  for (const [route, meta] of Object.entries(pages)) {
    const url = `${siteUrl}${route}`;
    let html = template
      .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(meta.title)}</title>`)
      .replace(/(<link rel="canonical" href=")[^"]*/, (_m, a) => a + esc(url));
    for (const [attr, value] of [
      ['name="description"', meta.description],
      ['property="og:title"', meta.title],
      ['property="og:description"', meta.description],
      ['property="og:url"', url],
      ['property="og:image"', `${siteUrl}/og.png`],
      ['name="twitter:title"', meta.title],
      ['name="twitter:description"', meta.description],
      ['name="twitter:image"', `${siteUrl}/og.png`],
    ]) {
      html = html.replace(new RegExp(`(<meta\\s+${attr}\\s+content=")[^"]*`), (_m, a) => a + esc(value));
    }
    if (noindex || meta.noindex) {
      html = html.replace('</head>', '  <meta name="robots" content="noindex" />\n  </head>');
    }
    out[route] = html;
  }
  out['/index.html'] = out['/'];
  out['/robots.txt'] = noindex
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
  const urls = Object.entries(pages)
    .filter(([, m]) => !m.noindex)
    .map(([r]) => `  <url><loc>${esc(siteUrl + r)}</loc></url>`);
  out['/sitemap.xml'] =
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  return out;
}
