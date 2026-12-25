/**
 * Change events, through the real route and a real (throwaway) database.
 * Run: DATABASE_URL=... npm run test:db   (after prisma migrate deploy)
 */
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');

const { default: app } = await import('../server.js');
const { default: prisma } = await import('../lib/prisma.js');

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

const batch = (authMode) =>
  upsert({ endpoints: [{ method: 'GET', pathTemplate: '/api/users/{id}', hitCount: 1, authModes: authMode ? [authMode] : [] }] });

const regressions = () =>
  prisma.inventoryEvent.count({ where: { serviceId: service.id, type: 'auth.regressed' } });

it('reports a lost sign-in once a day, not once per batch', async () => {
  await batch('bearer');
  await batch(null); // only refused calls
  assert.equal(await regressions(), 0);
  await batch('none');
  await batch('none');
  await batch('bearer');
  await batch('none');
  assert.equal(await regressions(), 1);

  await prisma.inventoryEvent.updateMany({
    where: { serviceId: service.id, type: 'auth.regressed' },
    data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
  });
  await batch('none');
  assert.equal(await regressions(), 2);
});

it('does not list a service as its own caller', async () => {
  const edge = (callerKey) => ({ callerKey, callerLabel: callerKey.slice(4), method: 'GET', pathTemplate: '/api/users/{id}' });
  await upsert({ edges: [edge('svc:events'), edge('svc:mobile-app')] });
  const rows = await prisma.trafficEdge.findMany({ where: { serviceId: service.id } });
  assert.deepEqual(rows.map((r) => r.callerLabel), ['mobile-app']);
});
