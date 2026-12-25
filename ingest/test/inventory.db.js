/**
 * Change events, through the real route and a real (throwaway) database.
 * Run: DATABASE_URL=... npm run test:db   (after prisma migrate deploy)
 */
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { checkEndpoint } from '@apiglimpse/shared';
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

async function upsert(body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/v1/inventory/upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200);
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
    'GET /api/customers/7': [['none', 200, object({ ssn: text('ssn') })], ['bearer', 200, object({ ssn: text('ssn') })]],
    'POST /api/auth/login': [['none', 200, object({ token: text('jwt'), email: text('email') })], ['none', 401, null]],
    'GET /api/products': [['none', 200, object({ name: text() })], ['cookie', 200, object({ name: text() })]],
    'GET /api/me': [['bearer', 200, object({ hasPassword: { type: 'boolean' } })]],
    'POST /api/checkout': [['none', 200, object({ status: text() }), object({ cardNumber: text('card') })]],
    'POST /api/webhooks/billing': [['none', 200, object({ received: { type: 'boolean' } })]],
    'PUT /api/profile/7': [['api_key', 200, null], ['basic', 200, null], ['unsure', 200, null]],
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
  const endpoints = await prisma.endpoint.findMany({
    where: { serviceId: service.id, NOT: { pathTemplate: { in: ['/api/sums', '/api/catalog', '/api/users/{id}'] } } },
    include: { answerDays: true, fieldDays: true },
  });
  assert.equal(endpoints.length, Object.keys(calls).length);
  const found = endpoints.flatMap((e) => checkEndpoint({ ...e, answers: e.answerDays, fields: e.fieldDays }));
  assert.deepEqual(found.map((f) => [f.severity, f.title]), [['high', 'GET /api/customers/{id} gives out social security number without sign-in']]);
});

it('does not list a service as its own caller', async () => {
  const edge = (callerKey) => ({ callerKey, callerLabel: callerKey.slice(4), method: 'GET', pathTemplate: '/api/users/{id}' });
  await upsert({ edges: [edge('svc:events'), edge('svc:mobile-app')] });
  const rows = await prisma.trafficEdge.findMany({ where: { serviceId: service.id } });
  assert.deepEqual(rows.map((r) => r.callerLabel), ['mobile-app']);
});
