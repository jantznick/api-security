/**
 * "Open without sign-in": who is on the list, and "Meant to be public". Real routes, throwaway database.
 * Run: DATABASE_URL=... npm run test:open   (after prisma migrate deploy)
 */
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');
process.env.SESSION_SECRET = 'test-only';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../../server.js');
const { default: prisma } = await import('../../lib/prisma.js');
const { createTeamOrganization } = await import('../../lib/orgs.js');

const run = crypto.randomBytes(4).toString('hex');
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

const HOUR = 60 * 60 * 1000;
const ago = (hours) => new Date(Date.now() - hours * HOUR);
const dayOf = (at) => new Date(at.toISOString().slice(0, 10));

it('lists every endpoint that answered without sign-in, and only a manager can mark one as public', async () => {
  const { call, user } = await signUp('olga');
  const { organization: org } = await createTeamOrganization(user, { name: `Team ${run}` });
  const project = await prisma.project.create({ data: { name: 'P', organizationId: org.id } });
  const service = await prisma.service.create({ data: { name: 'S', projectId: project.id, firstRequestAt: ago(24 * 20), lastRequestAt: ago(1) } });
  const add = (pathTemplate, days, method = 'GET') =>
    prisma.endpoint.create({
      data: {
        serviceId: service.id, method, pathTemplate,
        answerDays: { create: days.map(([hours, signIn, ok, refused = 0]) => ({ day: dayOf(ago(hours)), signIn, ok, refused, firstOkAt: ok ? ago(hours) : null, lastOkAt: ok ? ago(hours) : null })) },
      },
    });
  const old = await add('/api/old', [[24 * 15, 'none', 9], [2, 'none', 4], [2, 'bearer', 7]]);
  await add('/api/new', [[3, 'none', 1]]);
  await add('/auth/login', [[24 * 15, 'none', 3], [3, 'none', 3]], 'POST');
  await add('/api/locked', [[3, 'bearer', 5], [3, 'none', 0, 6]]);
  await add('/api/unsure', [[3, 'unsure', 5]]);
  await add('/api/long-ago', [[24 * 12, 'none', 5]]);
  const withFinding = await add('/api/leak', [[3, 'none', 5]]);
  const finding = await prisma.finding.create({
    data: {
      serviceId: service.id, endpointId: withFinding.id, check: 'data_without_sign_in', severity: 'high', title: 't', why: 'w', proof: 'p', fix: 'f',
      firstSeenAt: ago(3), lastSeenAt: ago(3), openedAt: ago(3),
    },
  });

  const list = async (who = call) => (await who('GET', `/inventory/${service.id}/findings`)).openEndpoints;
  assert.deepEqual(
    (await list()).map((one) => [one.pathTemplate, one.times, one.isNew, one.isSignIn, one.isPublic]),
    [['/api/new', 1, true, false, false], ['/api/old', 4, false, false, false], ['/auth/login', 3, false, true, false]],
  );

  // A finding that was fixed no longer says it, so an endpoint that is still open is on the list again.
  await prisma.finding.update({ where: { id: finding.id }, data: { status: 'fixed' } });
  assert.ok((await list()).some((one) => one.pathTemplate === '/api/leak'));

  const put = (who, id, body) => who('PUT', `/inventory/${service.id}/endpoints/${id}/public`, body);
  assert.equal((await put(call, old.id, { public: 'yes' })).status, 400);
  assert.equal((await put(call, crypto.randomUUID(), { public: true })).status, 404);
  const marked = await put(call, old.id, { public: true });
  assert.equal(marked.openEndpoints.find((one) => one.id === old.id).isPublic, true);
  assert.equal((await prisma.endpoint.findUnique({ where: { id: old.id } })).publicBy, user.id);
  assert.equal((await put(call, old.id, { public: false })).openEndpoints.find((one) => one.id === old.id).isPublic, false);

  // Someone who may only look sees the list and can't change it; a stranger sees nothing.
  const viewer = await signUp('vera');
  await prisma.membership.create({ data: { userId: viewer.user.id, organizationId: org.id, role: 'viewer' } });
  assert.equal((await list(viewer.call)).length, 4);
  assert.equal((await put(viewer.call, old.id, { public: true })).status, 403);
  const stranger = await signUp('sam');
  assert.equal((await put(stranger.call, old.id, { public: true })).status, 404);
  assert.equal(await list(stranger.call), undefined);
});
