/**
 * Change events, through the real route and a real (throwaway) database.
 * Run: DATABASE_URL=... npm run test:db   (after prisma migrate deploy)
 */
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { InventoryAggregator } from '../../agent/src/pipeline/aggregate.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');

const { default: app } = await import('../server.js');
const { default: prisma } = await import('../lib/prisma.js');
const { dropOldCounts } = await import('../lib/dailyCounts.js');

const key = `ask_${crypto.randomBytes(24).toString('hex')}`;
let server;
let org;
let service;

before(async () => {
  org = await prisma.organization.create({ data: { name: 'Events', slug: `events-${key.slice(4, 12)}` } });
  const project = await prisma.project.create({ data: { name: 'Events', organizationId: org.id } });
  service = await prisma.service.create({ data: { name: 'Events', projectId: project.id } });
  await prisma.apiKey.create({ data: { serviceId: service.id, keyHash: crypto.createHash('sha256').update(key).digest('hex'), keyPrefix: key.slice(0, 8) } });
  server = app.listen(0);
  await new Promise((done) => server.once('listening', done));
});

after(async () => {
  await prisma.organization.delete({ where: { id: org.id } });
  server.close();
  await prisma.$disconnect();
});

async function upsert(body, apiKey = key) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/v1/inventory/upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200);
  return res.json();
}

const DAY = 24 * 60 * 60 * 1000;
const endpointAt = (pathTemplate) => prisma.endpoint.findFirst({ where: { serviceId: service.id, pathTemplate } });
const answered = (pathTemplate, signIn, counts) =>
  upsert({ endpoints: [{ method: 'GET', pathTemplate, hitCount: 1, answers: [{ signIn, ...counts }] }] });

const regressions = () =>
  prisma.inventoryEvent.count({ where: { serviceId: service.id, type: 'auth.regressed' } });

it('adds batches up per day and kind of sign-in, also when they arrive at once', async () => {
  const path = '/api/sums';
  await answered(path, 'none', { refused: 1, errors: 1 });
  const one = () => upsert({
    endpoints: [{
      method: 'GET', pathTemplate: path, hitCount: 2,
      answers: [{ signIn: 'none', ok: 1 }, { signIn: 'bearer', ok: 1, other: 1 }],
      fields: [{ fieldPath: 'response.body.email', category: 'email', byValue: true, notSignedIn: 1, signedIn: 1 }],
    }],
  });
  await Promise.all([one(), one(), one(), one(), one()]);
  const { id } = await endpointAt(path);
  const days = await prisma.endpointAnswerDay.findMany({ where: { endpointId: id }, orderBy: { signIn: 'asc' } });
  assert.deepEqual(days.map((d) => [d.signIn, d.ok, d.refused, d.other, d.errors]), [['bearer', 5, 0, 5, 0], ['none', 5, 1, 0, 1]]);
  assert.ok(days[1].lastRefusedAt < days[1].firstOkAt && days[1].firstOkAt <= days[1].lastOkAt);
  assert.equal(days[0].lastRefusedAt, null);
  const [field] = await prisma.endpointFieldDay.findMany({ where: { endpointId: id } });
  assert.deepEqual([field.notSignedIn, field.signedIn, field.unsure, field.inErrors, field.byValue], [5, 5, 0, 0, true]);
});

it('reports a lost sign-in once, however long it lasts, and never for a catalog', async () => {
  const path = '/api/users/{id}';
  await answered(path, 'bearer', { ok: 25 });
  const { id } = await endpointAt(path);
  // Two days pass.
  const earlier = new Date(Date.now() - 2 * DAY);
  await prisma.endpointAnswerDay.updateMany({
    where: { endpointId: id },
    data: { day: earlier, firstOkAt: earlier, lastOkAt: earlier },
  });
  await answered(path, 'none', { refused: 9 });
  await answered(path, 'none', { ok: 2 });
  assert.equal(await regressions(), 0);
  await answered(path, 'none', { ok: 1 });
  await answered(path, 'none', { ok: 5 });
  await answered(path, 'bearer', { ok: 5 });
  await answered(path, 'none', { ok: 5 });
  assert.equal(await regressions(), 1);

  for (let i = 0; i < 3; i += 1) {
    await answered('/api/catalog', 'bearer', { ok: 25 });
    await answered('/api/catalog', 'none', { ok: 25 });
  }
  assert.equal(await regressions(), 1);
});

it('keeps counts for 30 days', async () => {
  const { id } = await endpointAt('/api/sums');
  const daysAgo = (n) => new Date(Date.now() - n * DAY);
  await prisma.endpointAnswerDay.createMany({ data: [29, 32].map((n) => ({ endpointId: id, day: daysAgo(n), signIn: 'basic', ok: 1 })) });
  await prisma.endpointFieldDay.createMany({ data: [29, 32].map((n) => ({ endpointId: id, day: daysAgo(n), fieldPath: 'x', category: 'email', lastAt: daysAgo(n) })) });
  await dropOldCounts(new Date(Date.now() + 60_000)); // already cleaned today: nothing happens
  assert.equal(await prisma.endpointAnswerDay.count({ where: { endpointId: id, signIn: 'basic' } }), 2);
  await dropOldCounts(new Date(Date.now() + DAY));
  assert.equal(await prisma.endpointAnswerDay.count({ where: { endpointId: id, signIn: 'basic' } }), 1);
  assert.equal(await prisma.endpointFieldDay.count({ where: { endpointId: id, fieldPath: 'x' } }), 1);
});

/** From what a connector sends to what the dashboard says. */
it('gives the right result for the cases in the product definition', async () => {
  const text = (format) => ({ type: 'string', ...(format ? { format } : {}) });
  const object = (properties) => ({ type: 'object', properties });
  const calls = {
    'GET /api/admin/users': [['none', 401, null]],
    'GET /api/customers/{id}': [['none', 200, object({ ssn: text('ssn') })], ['bearer', 200, object({ ssn: text('ssn') })]],
    'POST /api/auth/login': [['none', 200, object({ token: text('jwt'), email: text('email') })], ['none', 401, null]],
    'GET /api/products': [['none', 200, object({ name: text() })], ['cookie', 200, object({ name: text() })]],
    'GET /api/me': [['bearer', 200, object({ hasPassword: { type: 'boolean' } })]],
    'POST /api/checkout': [['none', 200, object({ status: text() }), object({ cardNumber: text('card') })]],
    'POST /api/webhooks/billing': [['none', 200, object({ received: { type: 'boolean' } })]],
    'PUT /api/profile/{id}': [['api_key', 200, null], ['basic', 200, null], ['unsure', 200, null]],
  };
  const collector = new InventoryAggregator();
  for (const [name, answers] of Object.entries(calls)) {
    const [method, path] = name.split(' ');
    for (let i = 0; i < 5; i += 1) {
      for (const [authObserved, statusCode, response, request] of answers) {
        collector.ingestSample({ method, path, authObserved, statusCode, request: { bodyShape: request }, response: { bodyShape: response } });
      }
    }
  }
  await upsert(collector.drain());
  const paths = [...Object.keys(calls)].map((name) => name.split(' ')[1]);
  assert.equal(await prisma.endpoint.count({ where: { serviceId: service.id, pathTemplate: { in: paths } } }), paths.length);
  const found = await prisma.finding.findMany({ where: { serviceId: service.id, endpoint: { pathTemplate: { in: paths } } } });
  assert.deepEqual(found.map((f) => [f.severity, f.title]), [['high', 'GET /api/customers/{id} gives out social security number without sign-in']]);
});

const findingsOf = async (pathTemplate) => {
  const rows = await prisma.finding.findMany({ where: { serviceId: service.id, endpoint: { pathTemplate } }, orderBy: { check: 'asc' } });
  return rows.map((f) => `${f.check} ${f.severity} ${f.status}`);
};
const findingOf = (pathTemplate, check) =>
  prisma.finding.findFirst({ where: { serviceId: service.id, check, endpoint: { pathTemplate } }, include: { changes: { orderBy: { at: 'asc' } } } });
const gaveOut = (pathTemplate, category, times, extra = {}) => ({
  method: 'GET', pathTemplate, hitCount: times, answers: [{ signIn: 'none', ok: times }],
  fields: [{ fieldPath: `response.body.${category}`, category, byValue: true, notSignedIn: times }], ...extra,
});

it('a finding opens, closes with a 401, comes back, and is told once', async () => {
  const path = '/api/people/{id}';
  const counted = async (event) => (await prisma.dailyTotal.aggregate({ where: { event }, _sum: { count: true } }))._sum.count ?? 0;
  const fixedBefore = await counted('fixed');
  // Several collectors at once make one finding.
  await Promise.all([1, 2, 3, 4].map(() => upsert({ endpoints: [gaveOut(path, 'email', 2)] })));
  assert.deepEqual(await findingsOf(path), ['data_without_sign_in high open']);
  const first = await findingOf(path, 'data_without_sign_in');
  assert.equal(first.changes.length, 1);

  await answered(path, 'bearer', { ok: 3 });
  assert.deepEqual(await findingsOf(path), ['data_without_sign_in high open'], 'three good answers prove nothing');
  await answered(path, 'none', { refused: 1 });
  assert.deepEqual(await findingsOf(path), ['data_without_sign_in high fixed']);
  assert.equal(await counted('fixed'), fixedBefore + 1);
  for (let i = 0; i < 4; i += 1) await answered(path, 'none', { refused: 1 });
  assert.deepEqual(await findingsOf(path), ['data_without_sign_in high fixed'], 'being fixed is not a new problem');

  await upsert({ endpoints: [gaveOut(path, 'email', 1)] });
  const again = await findingOf(path, 'data_without_sign_in');
  assert.deepEqual([again.status, again.severity, again.timesOpened, again.alsoRefuses], ['open', 'high', 2, false]);
  assert.deepEqual(again.changes.map((c) => c.to), ['open', 'fixed', 'open']);
  await answered(path, 'none', { refused: 1 });
  assert.equal((await findingOf(path, 'data_without_sign_in')).status, 'fixed', 'the second fix closes it, too');
});

it('fixed and broken again stays high; let in and refused in turns is medium, and one refusal is no proof', async () => {
  const people = { type: 'object', properties: { ssn: { type: 'string', format: 'ssn' } } };
  /** Each word is one batch: "o" got the data, "r" was refused. */
  const visits = async (path, ...batches) => {
    for (const batch of batches) {
      const collector = new InventoryAggregator();
      for (const one of batch) {
        collector.ingestSample({ method: 'GET', path, statusCode: one === 'o' ? 200 : 401, authObserved: 'none', responseBodyCaptured: true, response: { bodyShape: one === 'o' ? people : null } });
      }
      await upsert(collector.drain());
    }
    const { status, severity } = await findingOf(path, 'data_without_sign_in');
    return `${severity} ${status}`;
  };
  assert.equal(await visits('/api/claims/{id}', 'ooo', 'rrrrrr'), 'high fixed');
  assert.equal(await visits('/api/claims/{id}', 'ooo'), 'high open');
  assert.equal(await visits('/api/claims/{id}', 'rr'), 'high fixed');
  assert.equal(await visits('/api/locked-first/{id}', 'rrr', 'rr', 'ooooo'), 'high open');
  assert.equal(await visits('/api/tokens-we-do-not-know/{id}', 'oorooro', 'oroo'), 'medium open');
  assert.equal(await visits('/api/tokens-we-do-not-know/{id}', 'r'), 'medium open');
});

it('counts good answers nobody could read', async () => {
  const collector = new InventoryAggregator();
  for (const contentType of ['text/csv', 'text/csv', 'text/html']) {
    collector.ingestSample({ method: 'GET', path: '/api/export', statusCode: 200, authObserved: 'none', responseBodyCaptured: false, response: { contentType, bodyShape: null } });
  }
  await upsert(collector.drain());
  const { id } = await endpointAt('/api/export');
  const [{ unread, partly }] = await prisma.endpointAnswerDay.findMany({ where: { endpointId: id } });
  assert.deepEqual([unread, partly], [2, 0]);
});

it('accepted stays accepted until a new kind of field is given out', async () => {
  const path = '/api/shops';
  await upsert({ endpoints: [gaveOut(path, 'phone', 3)] });
  const { id } = await findingOf(path, 'data_without_sign_in');
  await prisma.finding.update({ where: { id }, data: { status: 'accepted', acceptReason: 'public', acceptedKinds: ['phone'] } });
  await upsert({ endpoints: [gaveOut(path, 'phone', 3)] });
  assert.deepEqual(await findingsOf(path), ['data_without_sign_in medium accepted']);
  await upsert({ endpoints: [gaveOut(path, 'ssn', 1)] });
  const reopened = await findingOf(path, 'data_without_sign_in');
  assert.deepEqual([reopened.status, reopened.severity, reopened.acceptReason], ['open', 'high', null]);
});

it('an old version is found from either side', async () => {
  const call = (version, signIn, counts) => answered(`/${version}/reports`, signIn, counts);
  await call('v1', 'none', { ok: 4 });
  assert.deepEqual(await findingsOf('/v1/reports'), []);
  await call('v2', 'bearer', { ok: 4 });
  assert.deepEqual(await findingsOf('/v1/reports'), ['old_version low open']);
  await call('v2', 'none', { refused: 4 });
  await call('v1', 'none', { ok: 1 });
  assert.deepEqual(await findingsOf('/v1/reports'), ['old_version high open']);
  assert.deepEqual(await findingsOf('/v2/reports'), []);
  // A week later only the new one is used.
  const { id } = await findingOf('/v1/reports', 'old_version');
  await prisma.finding.update({ where: { id }, data: { lastSeenAt: new Date(Date.now() - 7 * DAY) } });
  await call('v2', 'bearer', { ok: 1 });
  assert.deepEqual(await findingsOf('/v1/reports'), ['old_version high fixed']);
});

it('errors that show the code, until 5 of them do not', async () => {
  const collector = new InventoryAggregator();
  const fail = (properties) => collector.ingestSample({
    method: 'GET', path: '/api/exports', statusCode: 500, authObserved: 'bearer', response: { bodyShape: { type: 'object', properties } },
  });
  fail({ error: { type: 'string' }, stack: { type: 'string' } });
  await upsert(collector.drain());
  assert.deepEqual(await findingsOf('/api/exports'), ['error_details medium open']);
  for (let i = 0; i < 5; i += 1) fail({ error: { type: 'string' } });
  await upsert(collector.drain());
  assert.deepEqual(await findingsOf('/api/exports'), ['error_details medium fixed']);
});

it('does not list a service as its own caller', async () => {
  const edge = (callerKey) => ({ callerKey, callerLabel: callerKey.slice(4), method: 'GET', pathTemplate: '/api/users/{id}' });
  await upsert({ edges: [edge('svc:events'), edge('svc:mobile-app')] });
  const rows = await prisma.trafficEdge.findMany({ where: { serviceId: service.id } });
  assert.deepEqual(rows.map((r) => r.callerLabel), ['mobile-app']);
});

it('keeps a field that was seen once', async () => {
  const text = { type: 'string' };
  const answer = (body) => {
    const collector = new InventoryAggregator();
    collector.ingestSample({ method: 'GET', path: '/api/carts/{id}', statusCode: 200, authObserved: 'bearer', response: { bodyShape: body } });
    return upsert(collector.drain());
  };
  const object = (properties) => ({ type: 'object', properties });
  await answer(object({ id: text, coupon: text, customer: object({ email: text }), '{key}': text }));
  await answer(object({ id: { type: 'integer' }, customer: { type: 'null' }, torque: text }));
  const { responseSchema } = await endpointAt('/api/carts/{id}');
  assert.deepEqual(Object.keys(responseSchema.properties).sort(), ['coupon', 'customer', 'id', 'torque']);
  assert.deepEqual(Object.keys(responseSchema.properties.customer.properties), ['email']);
  assert.deepEqual(responseSchema.required.sort(), ['customer', 'id']);
});

it('pages that do not exist are one total, not endpoints', async () => {
  const collector = new InventoryAggregator();
  const call = (path, statusCode) => collector.ingestSample({ method: 'GET', path, statusCode, authObserved: 'none', caller: { serviceName: 'bot' } });
  const before = await prisma.endpoint.count({ where: { serviceId: service.id } });
  for (const path of ['/wp-login.php', '/.env', '/.env', 'unmatched', 'unmatched']) call(path, 404);
  call('unmatched', 401);
  await upsert(collector.drain());
  assert.equal(await prisma.endpoint.count({ where: { serviceId: service.id } }), before);
  const totals = () => prisma.unmatchedDay.findMany({ where: { serviceId: service.id }, orderBy: { status: 'asc' } });
  assert.deepEqual((await totals()).map((t) => [t.status, t.count]), [['401', 1], ['404', 5]]);
  assert.equal(await prisma.trafficEdge.count({ where: { serviceId: service.id, callerKey: 'svc:bot' } }), 0);

  // "Not found" on an endpoint that is there still counts for it.
  call('/api/carts/{id}', 404);
  await upsert(collector.drain());
  assert.deepEqual((await endpointAt('/api/carts/{id}')).statusCodes, { 200: 2, 404: 1 });
  assert.equal((await totals()).at(-1).count, 5);

  // Requests the app had no room to send.
  collector.addLost(7);
  collector.addLost(2);
  await upsert(collector.drain());
  assert.deepEqual((await totals()).map((t) => [t.status, t.count]).at(-1), ['lost', 9]);
});

it('at the limit of the plan the message is still accepted, and the rest is counted once', async () => {
  const used = await prisma.endpoint.count({ where: { serviceId: service.id } });
  await prisma.service.update({ where: { id: service.id }, data: { endpointLimit: used } });
  const call = (pathTemplate) => ({ method: 'GET', pathTemplate, hitCount: 1, statusCodes: { 200: 1 } });
  const unchecked = () => prisma.uncheckedEndpoint.count({ where: { serviceId: service.id } });
  const edges = [{ callerKey: 'svc:late', method: 'GET', pathTemplate: '/api/new/1' }];
  assert.equal((await upsert({ endpoints: [call('/api/new/1'), call('/api/new/2')], edges })).skippedNew, 2);
  await upsert({ endpoints: [call('/api/new/1')] });
  await upsert({ endpoints: [{ ...call('/wp-admin'), statusCodes: { 404: 1 } }] });
  assert.equal(await unchecked(), 2);
  assert.equal(await prisma.trafficEdge.count({ where: { serviceId: service.id, callerKey: 'svc:late' } }), 0);

  await prisma.service.update({ where: { id: service.id }, data: { endpointLimit: null } });
  await upsert({ endpoints: [call('/api/new/1')] });
  assert.equal(await unchecked(), 1);
});

it('counts that waited over midnight land on their own day', async () => {
  const collector = new InventoryAggregator();
  const noon = Math.floor(Date.now() / DAY) * DAY - DAY / 2;
  const call = (path, at) => collector.ingestSample({ method: 'GET', path, statusCode: 200, authObserved: 'bearer' }, new Date(at));
  call('/api/late', noon);
  call('/api/late', noon);
  call('/api/late', Date.now());
  const { endpoints } = collector.drain();
  collector.requeue({ endpoints }); // the first try failed
  await upsert(collector.drain());
  const { id, hitCount } = await endpointAt('/api/late');
  assert.equal(hitCount, 3);
  const days = await prisma.endpointAnswerDay.findMany({ where: { endpointId: id }, orderBy: { day: 'asc' } });
  assert.deepEqual(days.map((d) => d.ok), [2, 1]);
  assert.equal(days[0].lastOkAt.getTime(), noon);
  assert.ok(days[0].day < days[1].day);
});

it('knows how far a service is, and counts first times once per organization', async () => {
  const total = async (event) => (await prisma.dailyTotal.aggregate({ where: { event }, _sum: { count: true } }))._sum.count ?? 0;
  const fresh = await prisma.organization.create({ data: { name: 'Fresh', slug: `fresh-${key.slice(4, 12)}` } });
  const project = await prisma.project.create({ data: { name: 'Fresh', organizationId: fresh.id } });
  const add = async (name) => {
    const raw = `ask_${crypto.randomBytes(24).toString('hex')}`;
    const { id } = await prisma.service.create({
      data: { name, projectId: project.id, apiKeys: { create: { keyHash: crypto.createHash('sha256').update(raw).digest('hex'), keyPrefix: 'ask_' } } },
    });
    const at = async () => {
      const row = await prisma.service.findUnique({ where: { id } });
      return [row.helloAt, row.firstRequestAt, row.lastRequestAt].map(Boolean);
    };
    return { send: (body) => upsert(body, raw), at };
  };
  const [hellos, requests] = [await total('first_hello'), await total('first_request')];

  const one = await add('One');
  assert.deepEqual(await one.at(), [false, false, false]);
  await Promise.all([one.send({ hello: true }), one.send({ hello: true })]);
  assert.deepEqual(await one.at(), [true, false, false]);
  await one.send({ unmatched: [{ status: '404', count: 1 }] });
  await one.send({ endpoints: [{ method: 'GET', pathTemplate: '/.env', statusCodes: { 404: 1 } }] });
  assert.deepEqual(await one.at(), [true, false, true], 'a page that does not exist is not a first request');
  const findings = await total('first_finding');
  await one.send({ endpoints: [{ ...gaveOut('/a', 'email', 1), statusCodes: { 200: 1 } }, gaveOut('/b', 'email', 1)] });
  assert.equal(await total('first_finding'), findings + 1);
  assert.deepEqual(await one.at(), [true, true, true]);
  const two = await add('Two');
  await two.send({ endpoints: [{ method: 'GET', pathTemplate: '/a', statusCodes: { 200: 1 } }] });
  assert.deepEqual(await two.at(), [true, true, true]);
  assert.deepEqual([await total('first_hello'), await total('first_request')], [hellos + 1, requests + 1]);
  await prisma.organization.delete({ where: { id: fresh.id } });
});
