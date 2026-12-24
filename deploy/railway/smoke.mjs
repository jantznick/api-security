/**
 * node smoke.mjs BASE_URL SITE_DOMAIN MARKETING_HOST
 * Asks one deployment for every host it serves, using PREVIEW_TOKEN so it works before DNS does.
 * Read-only: makes no accounts.
 */
const [base, domain, marketing] = process.argv.slice(2);
const token = process.env.PREVIEW_TOKEN || '';
let failed = 0;

async function check(name, host, path, want, opts = {}) {
  let res;
  let body = '';
  try {
    res = await fetch(base + path, {
      redirect: 'manual',
      ...opts,
      headers: { 'x-preview-host': host, 'x-preview-token': token, ...opts.headers },
    });
    body = await res.text();
  } catch (e) {
    body = e.message;
  }
  const ok = res && want(res, body);
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${res?.status} ${body.slice(0, 120)})`}`);
}
const is = (status, text) => (r, b) => r.status === status && (!text || b.includes(text));
const json = { 'content-type': 'application/json' };

await check('health, with the database', '', '/healthz', is(200, 'ok'));
await check('unknown host is refused', 'nobody.example', '/', is(404));
await check('marketing home', marketing, '/', is(200, '<title>API Glimpse'));
await check('missing page is a 404', marketing, '/no-such-page', is(404));
await check('apex goes to the site', domain, '/pricing', (r) => r.status === 301 && r.headers.get('location') === `https://${marketing}/pricing`);
await check('robots', marketing, '/robots.txt', is(200, 'User-agent'));
await check('sitemap', marketing, '/sitemap.xml', is(200, `https://${marketing}/pricing`));
await check('dashboard', `app.${domain}`, '/projects', is(200, '<div id="root">'));
await check('docs', `docs.${domain}`, '/quick-start', is(200, 'Quick start'));
await check('plans, Enterprise with contact sales', `api.${domain}`, '/api/billing/plans', (r, b) =>
  r.status === 200 && JSON.parse(b).plans.some((p) => p.slug === 'enterprise' && p.contactSales) && !b.includes('mailto:'));
await check('no session, no data', `api.${domain}`, '/api/projects', is(401));
await check('admin needs sign-in', `api.${domain}`, '/api/admin/overview', is(401));
await check('company API needs its token', `api.${domain}`, '/api/company/leads', (r) => [401, 404].includes(r.status));
await check('writes from another site are refused', `api.${domain}`, '/api/auth/login', is(403), {
  method: 'POST', body: '{}', headers: { ...json, origin: 'https://evil.example' },
});
await check('unsigned Stripe webhooks are refused', `api.${domain}`, '/api/billing/webhook', (r) => [400, 503].includes(r.status), {
  method: 'POST', body: '{}', headers: json,
});
await check('collector is up', `collect.${domain}`, '/health', is(200, 'ok'));
await check('collector refuses a made-up key', `collect.${domain}`, '/v1/samples', is(401), {
  method: 'POST', body: '{"version":1,"samples":[]}', headers: { ...json, 'x-api-key': 'ask_not_real' },
});
process.exit(failed ? 1 : 0);
