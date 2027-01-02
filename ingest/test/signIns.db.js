/**
 * A customer's own sign-in, all the way: an add-on in an app, the real collector, the real routes and a real
 * (throwaway) database. What the app sends is read on the way, to see that no value is in it.
 * Run: DATABASE_URL=... npm run test:db   (after prisma migrate deploy)
 */
import { after, before, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { RULES_ARRIVE_MS, createSample, createSender, resolveSettings } from '@apiglimpse/shared';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');

const { default: app } = await import('../server.js');
const { default: prisma } = await import('../lib/prisma.js');
const listen = (one) => new Promise((done) => { const server = one.listen(0, '127.0.0.1', () => done(server)); });
const hash = (key) => crypto.createHash('sha256').update(key).digest('hex');

let servers;
let collector;
let org;
let service;
const sent = [];
const realFetch = globalThis.fetch;

before(async () => {
  const ingest = await listen(app);
  process.env.INGEST_URL = `http://127.0.0.1:${ingest.address().port}`;
  process.env.AGENT_FLUSH_MS = '20';
  collector = await listen((await import('../../agent/src/server.js')).default);
  servers = [ingest, collector];
  const name = `signins-${crypto.randomBytes(4).toString('hex')}`;
  org = await prisma.organization.create({ data: { name, slug: name } });
  const project = await prisma.project.create({ data: { name, organizationId: org.id } });
  service = await prisma.service.create({ data: { name, projectId: project.id } });
  globalThis.fetch = (url, init) => {
    if (String(url).endsWith('/v1/samples')) sent.push(init.body);
    return realFetch(url, init);
  };
});
after(async () => {
  globalThis.fetch = realFetch;
  await prisma.organization.delete({ where: { id: org.id } });
  for (const server of servers) server.close();
  await prisma.$disconnect();
});

async function appStarts() {
  const key = `ask_${crypto.randomBytes(24).toString('hex')}`;
  await prisma.apiKey.create({ data: { serviceId: service.id, keyHash: hash(key), keyPrefix: 'ask_' } });
  return createSender(resolveSettings({ apiKey: key, agentUrl: `http://127.0.0.1:${collector.address().port}` }));
}
function answers(sender, calls) {
  for (const [path, headers] of calls) {
    sender.add(createSample({
      method: 'GET', route: path, path, statusCode: 200, requestHeaders: headers,
      responseHeaders: { 'content-type': 'application/json' }, responseBody: { email: 'jane@example.com' }, responseBodyCaptured: true,
    }), { headers, url: path });
  }
}
/** The app starts, answers these calls and stops. A new key each time, because the collector remembers one for a minute. */
async function appRuns(calls) {
  const sender = await appStarts();
  answers(sender, calls);
  await sender.stop();
}
async function kinds(path, expected) {
  for (let i = 0; i < 100; i += 1) {
    const rows = await prisma.endpointAnswerDay.findMany({ where: { endpoint: { serviceId: service.id, pathTemplate: path } }, orderBy: { signIn: 'asc' } });
    const found = Object.fromEntries(rows.map((row) => [row.signIn, row.ok]));
    if (i === 99 || JSON.stringify(found) === JSON.stringify(expected)) return assert.deepEqual(found, expected, path);
    await new Promise((done) => setTimeout(done, 50));
  }
}
const findings = (path) => prisma.finding.findMany({ where: { endpoint: { serviceId: service.id, pathTemplate: path } } });
/** Findings are written right after the counts. */
async function finding(path) {
  for (let i = 0; i < 100 && !(await findings(path)).length; i += 1) await new Promise((done) => setTimeout(done, 50));
  return findings(path);
}

const TELEGRAM = { 'x-telegram-init-data': 'query_id=s3cr3t&user=jane&hash=s3cr3t' };
const VISITOR = { cookie: 'visitor_session_id=s3cr3t' };

it('one rule takes an app from "unsure" to signed in, and shows what a visitor cookie was hiding', async () => {
  const calls = [['/api/profile', TELEGRAM], ['/api/customers', VISITOR], ['/api/customers', VISITOR], ['/api/customers', VISITOR]];
  await appRuns(calls);
  await kinds('/api/profile', { unsure: 1 });
  await kinds('/api/customers', { unsure: 3 });
  assert.equal((await findings('/api/customers')).length, 0);

  const names = [{ in: 'header', name: 'X-Telegram-Init-Data', signIn: true }, { in: 'cookie', name: 'visitor_session_id', signIn: false }];
  await prisma.service.update({ where: { id: service.id }, data: { signInRules: { off: [], names }, signInRulesAt: new Date() } });
  await appRuns(calls);
  await kinds('/api/profile', { custom: 1, unsure: 1 });
  await kinds('/api/customers', { none: 3, unsure: 3 });
  assert.deepEqual((await finding('/api/customers')).map((f) => [f.check, f.status]), [['data_without_sign_in', 'open']]);
  assert.equal((await findings('/api/profile')).length, 0);

  assert.ok(sent.length >= 4);
  for (const body of sent) for (const value of ['s3cr3t', 'jane', 'query_id']) assert.ok(!body.includes(value), `${value} was sent`);
});

it('an app that keeps running and hears nothing in between is right on the first call after a rule', async () => {
  const calls = [['/api/quiet/profile', TELEGRAM], ['/api/quiet/customers', VISITOR]];
  await prisma.service.update({ where: { id: service.id }, data: { signInRules: { off: [], names: [] }, signInRulesAt: null } });
  const sender = await appStarts();
  sender.start();
  answers(sender, calls);
  await sender.flush();
  await kinds('/api/quiet/profile', { unsure: 1 });
  await kinds('/api/quiet/customers', { unsure: 1 });

  const names = [{ in: 'header', name: 'X-Telegram-Init-Data', signIn: true }, { in: 'cookie', name: 'visitor_session_id', signIn: false }];
  const changed = Date.now();
  await prisma.service.update({ where: { id: service.id }, data: { signInRules: { off: [], names }, signInRulesAt: new Date(changed) } });
  const before = sent.length;
  mock.timers.enable({ apis: ['Date'], now: changed + RULES_ARRIVE_MS + 1000 }); // two minutes without a call
  try {
    answers(sender, calls);
    await sender.flush();
    await kinds('/api/quiet/profile', { custom: 1, unsure: 1 });
    await kinds('/api/quiet/customers', { none: 1, unsure: 1 });
    assert.deepEqual((await finding('/api/quiet/customers')).map((f) => [f.check, f.status]), [['data_without_sign_in', 'open']]);
    // The endpoint page shows only what was counted from RULES_ARRIVE_MS after the change.
    const shown = await prisma.endpointAnswerDay.findMany({
      where: { endpoint: { serviceId: service.id, pathTemplate: '/api/quiet/profile' }, lastOkAt: { gt: new Date(changed + RULES_ARRIVE_MS) } },
    });
    assert.deepEqual(shown.map((row) => row.signIn), ['custom']);
  } finally {
    mock.timers.reset();
    await sender.stop();
  }
  for (const body of sent.slice(before)) assert.ok(!body.includes('s3cr3t'), 'a value was sent');
});
