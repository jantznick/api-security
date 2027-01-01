/**
 * From sign-up to the first request, through the real routes and a real (throwaway) database.
 * Run: DATABASE_URL=... npm run test:connect   (after prisma migrate deploy)
 */
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');
process.env.SESSION_SECRET = 'test-only';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../../server.js');
const { default: prisma } = await import('../../lib/prisma.js');
const { hashApiKey } = await import('../../lib/apiKeys.js');
const { createTeamOrganization } = await import('../../lib/orgs.js');
const { totalsSince } = await import('../../lib/totals.js');

const run = crypto.randomBytes(4).toString('hex');
const today = new Date(new Date().toISOString().slice(0, 10));
let server;
let base;

/** A browser: cookies and the CSRF token, nothing else. */
function browser() {
  const jar = new Map();
  let csrf;
  return async function call(method, path, body) {
    const cookie = [...jar].map((pair) => pair.join('=')).join('; ');
    if (method !== 'GET' && !csrf && jar.size) {
      csrf = (await (await fetch(`${base}/auth/csrf`, { headers: { cookie } })).json()).csrfToken;
    }
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie, ...(csrf ? { 'x-csrf-token': csrf } : {}) },
      body: body && JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) jar.set(...line.split(';')[0].split('='));
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
}
const signUp = async (name) => {
  const call = browser();
  const { status, user } = await call('POST', '/auth/register', { email: `${name}-${run}@example.com`, password: 'made-up-pass' });
  assert.equal(status, 200);
  return { call, user };
};

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@example.com` } } });
  server.closeAllConnections();
  server.close();
  await prisma.$disconnect();
  setImmediate(() => process.exit()); // the session store keeps its own pool open
});

it('a new account gets a service and a working key, once, without a form', async () => {
  const before = (await totalsSince(today)).sign_up;
  const { call } = await signUp('new');
  assert.equal((await totalsSince(today)).sign_up, before + 1);

  // Two tabs at once.
  const [a, b] = await Promise.all([call('POST', '/projects/start', {}), call('POST', '/projects/start', {})]);
  assert.equal(a.serviceId, b.serviceId);
  const keys = [a.apiKey, b.apiKey].filter(Boolean);
  assert.equal(keys.length, 1);
  assert.equal((await prisma.apiKey.findUnique({ where: { keyHash: hashApiKey(keys[0]) } })).serviceId, a.serviceId);
  const { service } = await call('GET', `/projects/${a.projectId}/services/${a.serviceId}`);
  assert.deepEqual([service.name, service.endpointLimit > 0, service.can], ['My API', true, { manage: true, manageKeys: true }]);

  const again = await call('POST', '/projects/start', {});
  assert.deepEqual([again.serviceId, again.apiKey, again.connected], [a.serviceId, undefined, false]);
  await prisma.service.update({ where: { id: a.serviceId }, data: { firstRequestAt: new Date() } });
  assert.equal((await call('POST', '/projects/start', {})).connected, true);
});

it('says so when the email is known', async () => {
  await signUp('twice');
  const res = await browser()('POST', '/auth/register', { email: `twice-${run}@example.com`, password: 'made-up-pass' });
  assert.deepEqual([res.status, res.code, res.error], [400, 'EMAIL_TAKEN', 'You already have an account.']);
});

it('opens the team that has services, not an empty workspace of your own', async () => {
  const { call, user } = await signUp('team');
  const { organization, project } = await createTeamOrganization(user, { name: `Team ${run}` });
  const start = (organizationId) => call('POST', '/projects/start', { organizationId });
  assert.deepEqual(await start(), { status: 200 }, 'a team without services: nothing is made');

  const make = (name, projectId, firstRequestAt = null) => prisma.service.create({ data: { name, projectId, firstRequestAt } });
  const first = await make('one', project.id);
  const personal = user.orgs.find((org) => org.isPersonal).id;
  assert.deepEqual([(await start(personal)).serviceId, (await start(personal)).organizationId], [first.id, organization.id]);
  await make('two', project.id, new Date());
  assert.deepEqual([(await start()).several, (await start()).serviceId], [true, undefined]);

  // The organization you looked at last wins, if there is something in it.
  const own = await prisma.project.findFirst({ where: { organizationId: personal } });
  const mine = await make('mine', own.id, new Date());
  assert.equal((await start(personal)).serviceId, mine.id);
  assert.equal((await start(organization.id)).several, true);
});

it('opens the running team, not the service we made for you before you were invited', async () => {
  const { call, user } = await signUp('invited');
  const personal = user.orgs.find((org) => org.isPersonal).id;
  const made = await call('POST', '/projects/start', {});
  const { organization, project } = await createTeamOrganization(user, { name: `Running ${run}` });
  const flags = async () => (await call('GET', '/auth/me')).user.orgs.map((org) => [org.isPersonal, org.hasServices]);
  assert.deepEqual(await flags(), [[true, true], [false, false]]);
  assert.equal((await call('POST', '/projects/start', { organizationId: personal })).serviceId, made.serviceId, 'nothing runs in the team yet');

  await prisma.service.create({ data: { name: 'shop', projectId: project.id, firstRequestAt: new Date(), createdAt: new Date('2026-01-01') } });
  assert.deepEqual(await flags(), [[true, true], [false, true]]);
  for (const last of [undefined, personal, 'gone']) {
    assert.equal((await call('POST', '/projects/start', { organizationId: last })).organizationId, organization.id, `last: ${last}`);
  }
  // Once your own app has said hello, your workspace counts when you looked at it last.
  await prisma.service.update({ where: { id: made.serviceId }, data: { helloAt: new Date() } });
  assert.equal((await call('POST', '/projects/start', { organizationId: personal })).serviceId, made.serviceId);
});

it('the status box: waiting, help, connected, first request, first result', async () => {
  const { call } = await signUp('status');
  const { projectId, serviceId } = await call('POST', '/projects/start', {});
  const status = async () => {
    const { status: code, ...rest } = await call('GET', `/inventory/${serviceId}/status`);
    assert.equal(code, 200);
    return rest;
  };
  const service = (data) => prisma.service.update({ where: { id: serviceId }, data });
  assert.deepEqual(await status(), { state: 'waiting', endpoints: 0, stuck: false });
  await prisma.apiKey.updateMany({ where: { serviceId }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
  assert.equal((await status()).stuck, true);
  await service({ helloAt: new Date() });
  assert.equal((await status()).state, 'connected');
  await prisma.unmatchedDay.create({ data: { serviceId, day: today, status: '404', count: 1 } });
  assert.equal((await status()).state, 'no_routes');

  await service({ firstRequestAt: new Date() });
  const endpoint = await prisma.endpoint.create({ data: { serviceId, method: 'GET', pathTemplate: '/api/products', statusCodes: { 404: 1, 200: 1 } } });
  assert.deepEqual(await status(), {
    state: 'looking', endpoints: 1, finding: null, request: { method: 'GET', pathTemplate: '/api/products', status: 200 },
  });
  await service({ firstRequestAt: new Date(Date.now() - 20_000) });
  assert.equal((await status()).state, 'nothing_found');

  const now = new Date();
  const finding = await prisma.finding.create({
    data: { serviceId, endpointId: endpoint.id, check: 'data_without_sign_in', severity: 'high', title: 'It gives out email', why: '', proof: '', fix: '', firstSeenAt: now, lastSeenAt: now, openedAt: now },
  });
  const found = await status();
  assert.deepEqual([found.state, found.finding], ['finding', { id: finding.id, title: 'It gives out email' }]);

  // The framework picked on the page is kept, for the fixes.
  const path = `/projects/${projectId}/services/${serviceId}`;
  assert.equal((await call('PATCH', path, { framework: 'fastify' })).service.framework, 'fastify');
  assert.equal((await call('PATCH', path, { framework: 'rails' })).status, 400);
});

it('"Something else?" is only a total', async () => {
  const { call } = await signUp('uses');
  const before = (await totalsSince(today))['uses:python'] ?? 0;
  assert.equal((await call('POST', '/projects/uses', { language: 'python' })).status, 204);
  assert.equal((await call('POST', '/projects/uses', { language: 'my secret' })).status, 400);
  assert.equal((await totalsSince(today))['uses:python'], before + 1);
});

it('how users sign in: saved per service, checked, and the endpoint pages count afresh', async () => {
  const { call } = await signUp('signs');
  const { projectId, serviceId } = await call('POST', '/projects/start', {});
  const path = `/projects/${projectId}/services/${serviceId}`;
  assert.deepEqual((await call('GET', path)).service.signInRules, { off: [], names: [] });

  const hour = 3_600_000;
  const before = new Date(Date.now() - hour);
  const endpoint = await prisma.endpoint.create({ data: { serviceId, method: 'GET', pathTemplate: '/api/me', authModes: ['unsure'] } });
  const signIn = (word, at) => prisma.endpointAnswerDay.create({ data: { endpointId: endpoint.id, day: today, signIn: word, ok: 1, firstOkAt: at, lastOkAt: at } });
  await signIn('unsure', before);
  const shown = async () => {
    const one = (await call('GET', `/inventory/${serviceId}/endpoints/${endpoint.id}`)).endpoint;
    const [listed] = (await call('GET', `/inventory/${serviceId}/endpoints`)).endpoints;
    assert.deepEqual(listed.authModes, one.authModes);
    return [one.authModes, one.unknownSignIn];
  };
  assert.deepEqual(await shown(), [['unsure'], true]);

  const signInRules = { off: ['basic'], names: [{ in: 'header', name: 'X-Telegram-Init-Data', signIn: true }] };
  assert.deepEqual((await call('PATCH', path, { signInRules })).service.signInRules, signInRules);
  const wrong = await call('PATCH', path, { signInRules: { names: [{ in: 'header', name: 'X-Staff: jo', signIn: true }] } });
  assert.deepEqual([wrong.status, /not the value/.test(wrong.error)], [400, true]);
  assert.deepEqual((await call('GET', path)).service.signInRules, signInRules);
  assert.deepEqual(await shown(), [['unsure'], true], 'nobody called it since');

  await prisma.service.update({ where: { id: serviceId }, data: { signInRulesAt: new Date(Date.now() - hour / 2) } });
  await signIn('custom', new Date());
  assert.deepEqual(await shown(), [['custom'], false]);

  const stranger = await signUp('stranger');
  assert.equal((await stranger.call('PATCH', path, { signInRules })).status, 404);
});
