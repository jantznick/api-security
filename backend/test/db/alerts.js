/**
 * Alerts through the real routes and a real (throwaway) database, with stand-ins for Resend and Slack:
 * nothing leaves this machine.
 * Run: DATABASE_URL=... npm run test:alerts   (after prisma migrate deploy)
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');
const run = crypto.randomBytes(4).toString('hex');
Object.assign(process.env, {
  SESSION_SECRET: 'test-only', NODE_ENV: 'test', API_RATE_LIMIT_MAX: '100000', AUTH_RATE_LIMIT: 'off',
  FRONTEND_URL: 'https://app.shop.example', SITE_DOMAIN: 'shop.example', ADMIN_EMAIL: `boss-${run}@example.com`,
  RESEND_API_KEY: 'stand-in', RESEND_FROM_EMAIL: 'API Glimpse <no-reply@shop.example>',
});

/** From parts, so nothing that looks for leaked secrets mistakes it for a real one. */
const slackAddress = (end) => ['https://hooks.slack.com', 'services', 'T0TEST', 'B0TEST', end.padStart(24, 'x')].join('/');

const mails = [];
const slacks = [];
let mailStatus = 200;
let slackStatus = 200;
let slackDelay = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const { hostname } = new URL(url);
  if (hostname === 'api.resend.com') {
    if (mailStatus !== 200) return new Response('no', { status: mailStatus });
    mails.push(JSON.parse(options.body));
    return Response.json({ id: 'x' });
  }
  if (hostname === 'hooks.slack.com') {
    if (slackDelay) await new Promise((done) => setTimeout(done, slackDelay));
    slacks.push({ url: String(url), ...JSON.parse(options.body) });
    return new Response(slackStatus === 200 ? 'ok' : 'no_service', { status: slackStatus });
  }
  assert.equal(hostname, '127.0.0.1', `a call to ${hostname}`);
  return realFetch(url, options);
};

const { default: app } = await import('../../server.js');
const { default: prisma } = await import('../../lib/prisma.js');
const { sendDueAlerts, EMAILS_A_DAY } = await import('../../lib/alerts.js');
const { createTeamOrganization } = await import('../../lib/orgs.js');
const { applyPlanToOrganization, ensureDefaultPlans } = await import('../../lib/plans.js');
const { hashCode } = await import('../../lib/magicTokens.js');
const { sign } = createRequire(createRequire(import.meta.url).resolve('express-session'))('cookie-signature');

const MIN = 60_000;
const people = {};
let server;
let base;
let org;
let project;
let service;
let clock = Date.now();
const wait = (minutes) => sendDueAlerts(new Date((clock += minutes * MIN)));

async function person(name, { confirmed = true, method = 'email' } = {}) {
  const user = await prisma.user.create({
    data: { email: `${name}-${run}@example.com`, emailVerifiedAt: confirmed ? new Date() : null, password: 'hash' },
  });
  const sid = crypto.randomUUID();
  const sess = { cookie: { originalMaxAge: 3_600_000 }, userId: user.id, csrfToken: 'csrf', authMethod: method };
  await prisma.$executeRaw`INSERT INTO "session" (sid, sess, expire)
    VALUES (${sid}, ${JSON.stringify(sess)}::json, now() + interval '1 hour')`;
  people[name] = { id: user.id, email: user.email, cookie: `connect.sid=s:${sign(sid, 'test-only')}` };
}
async function call(who, method, path, body, headers = {}) {
  const res = await realFetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { cookie: people[who].cookie, 'x-csrf-token': 'csrf' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}
const join = (name, role) => prisma.membership.create({ data: { organizationId: org.id, userId: people[name].id, role } });
const alerts = (path = '') => `/services/${service.id}/alerts${path}`;
const settings = async (who = 'olive') => (await call(who, 'GET', alerts())).body.alerts;
const mailsTo = (name) => mails.filter((m) => m.to[0] === people[name].email);

let made = 0;
/** A finding as the ingest server stores it, opened "now". */
async function finding(over = {}) {
  made += 1;
  const at = new Date(clock);
  const path = `/api/customers${made}/{id}`;
  const endpoint = await prisma.endpoint.create({ data: { serviceId: service.id, method: 'GET', pathTemplate: path } });
  return prisma.finding.create({
    data: {
      serviceId: service.id, endpointId: endpoint.id, check: 'data_without_sign_in', severity: 'high',
      title: `GET ${path} gives out email and phone without sign-in`, why: 'w', proof: 'p', fix: 'f',
      kinds: ['email', 'phone'], times: 14, firstSeenAt: at, lastSeenAt: at, openedAt: at, ...over,
    },
  });
}
const reopen = (id) =>
  prisma.finding.update({ where: { id }, data: { status: 'open', openedAt: new Date(clock), timesOpened: { increment: 1 } } });

async function newService(name = 'My API') {
  service = (await call('olive', 'POST', `/projects/${project.id}/services`, { name })).body.service;
  const long = new Date(clock - 90 * MIN);
  service = await prisma.service.update({ where: { id: service.id }, data: { createdAt: long, firstRequestAt: long } });
  await prisma.alertTarget.updateMany({ where: { serviceId: service.id }, data: { since: long } });
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
  await ensureDefaultPlans();
  for (const name of ['olive', 'max', 'vera', 'stranger']) await person(name);
  await person('new', { confirmed: false, method: 'password' });
  ({ organization: org, project } = await createTeamOrganization(people.olive, { name: `Shop ${run}` }));
  await prisma.organization.update({ where: { id: org.id }, data: { seatLimit: 100 } });
  await join('max', 'member');
  await join('vera', 'viewer');
  await join('new', 'member');
});
beforeEach(async () => {
  await prisma.finding.deleteMany({});
  await prisma.alertSent.deleteMany({});
  await prisma.alertTarget.deleteMany({});
  await prisma.dailyTotal.deleteMany({ where: { event: 'email' } });
  await applyPlanToOrganization(org.id, 'pro');
  clock = Date.now();
  mails.length = 0;
  slacks.length = 0;
  mailStatus = 200;
  slackStatus = 200;
  slackDelay = 0;
  await newService();
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await prisma.$disconnect();
  setImmediate(() => process.exit());
});

describe('messages', () => {
  it('ten at once make one message, by email and in Slack, and only once', async () => {
    assert.equal((await call('olive', 'PUT', alerts('/slack'), { address: slackAddress('abcd') })).status, 200);
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    for (let i = 0; i < 12; i += 1) await finding();
    await finding({ severity: 'medium' });
    await wait(5);
    assert.equal(mails.length + slacks.length, 0, 'too soon');
    await wait(5);
    assert.deepEqual([mails.length, slacks.length], [1, 1]);
    assert.equal(mails[0].subject, 'My API: 12 new high findings');
    assert.deepEqual(mails[0].to, [people.olive.email]);
    assert.match(mails[0].text, /And 2 more/);
    assert.match(slacks[0].text, /^\*My API\*: 12 new high findings\n• GET \/api\/customers/);
    for (const minutes of [1, 60, 1440, 1440]) await wait(minutes);
    assert.deepEqual([mails.length, slacks.length], [1, 1]);
  });

  it('says what and how often, with links, and no value', async () => {
    const { id } = await finding();
    await wait(10);
    const [mail] = mails;
    assert.match(mail.subject, /^My API: GET \/api\/customers\d+\/\{id\} gives out email and phone without sign-in$/);
    assert.match(mail.text, /Seen 14 times, first on \d+ \w+, \d+:\d\d [AP]M UTC\./);
    const page = `https://app.shop.example/projects/${project.id}/services/${service.id}`;
    assert.ok(mail.text.includes(`${page}/findings/${id}`) && mail.html.includes(`${page}/findings/${id}`));
    assert.match(mail.text, /You get this because you connected My API\.\nStop these emails: https:\/\/app\.shop\.example\/alerts\/off#/);
    assert.match(mail.headers['List-Unsubscribe'], /^<https:\/\/api\.shop\.example\/api\/alerts\/off\?token=/);
    assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  });

  it('one that comes and goes for a day sends at most two', async () => {
    const { id } = await finding();
    for (let i = 0; i < 40; i += 1) {
      await wait(30);
      await prisma.finding.update({ where: { id }, data: { status: 'fixed' } });
      await wait(1);
      await reopen(id);
    }
    assert.equal(mails.length, 2);
    assert.match(mails[1].text, /It was closed and is open again/);
  });

  it('a name that someone typed makes no link, no mention and no second line', async () => {
    await newService('<!channel> https://evil.example "><img src=x>');
    await call('olive', 'PUT', alerts('/slack'), { address: slackAddress('abcd') });
    await prisma.alertTarget.updateMany({ where: { serviceId: service.id }, data: { since: new Date(clock - MIN) } });
    await finding();
    await wait(10);
    assert.ok(!mails[0].html.includes('<img') && !mails[0].subject.includes('://'));
    assert.ok(!slacks[0].text.includes('<!'));
  });

  it('two servers at once send one message', async () => {
    await finding();
    clock += 10 * MIN;
    const other = await import('../../lib/alerts.js?second');
    await Promise.all([sendDueAlerts(new Date(clock)), other.sendDueAlerts(new Date(clock))]);
    assert.equal(mails.length, 1);
  });
});

describe('who gets the emails', () => {
  it('only people in the team who confirmed their address', async () => {
    for (const name of ['max', 'new']) {
      assert.equal((await call('olive', 'PUT', alerts('/email'), { userId: people[name].id, on: true })).status, 200);
    }
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    assert.equal((await call('olive', 'PUT', alerts('/email'), { userId: people.stranger.id, on: true })).status, 404);
    // Straight into the database: still not.
    await prisma.alertTarget.create({ data: { serviceId: service.id, kind: 'email', userId: people.stranger.id, since: new Date(0) } });
    await finding();
    await wait(10);
    assert.deepEqual(mails.map((m) => m.to[0]).sort(), [people.max.email, people.olive.email].sort());

    // Someone leaves: at once nothing more, and coming back doesn't switch it on.
    assert.equal((await call('olive', 'DELETE', `/orgs/${org.id}/members/${people.max.id}`)).status, 204);
    await finding();
    await wait(70);
    assert.equal(mailsTo('max').length, 1);
    assert.equal(mailsTo('olive').length, 2);
    await join('max', 'member');
    assert.equal((await settings()).email.people.find((p) => p.userId === people.max.id).on, false);
  });

  it('confirming the address with a code lets them through, and keeps the password they signed in with', async () => {
    await call('new', 'PUT', alerts('/email'), { on: true });
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    await finding();
    await wait(10);
    assert.equal(mailsTo('new').length, 0);
    assert.match((await call('new', 'GET', `/inventory/${service.id}/findings`)).body.alertNotes.join(), /Confirm your email address/);
    const row = { kind: 'code', email: people.new.email, expiresAt: new Date(Date.now() + 5 * MIN) };
    await prisma.magicToken.create({ data: { ...row, token: hashCode(people.new.email, '123456') } });
    assert.equal((await call('new', 'POST', '/auth/verify-email', { code: '654321' })).status, 400);
    assert.equal((await call(null, 'POST', '/auth/verify-email', { code: '123456' })).status, 401);
    assert.equal((await call('olive', 'POST', '/auth/verify-email', { code: '123456' })).status, 400, 'someone else’s code');
    assert.equal((await call('new', 'POST', '/auth/verify-email', { code: '123456' })).status, 200);
    const user = await prisma.user.findUnique({ where: { id: people.new.id } });
    assert.ok(user.emailVerifiedAt && user.password);
    await wait(10);
    assert.equal(mailsTo('new').length, 1);
  });

  it('the link stops them without signing in: this person, this service', async () => {
    await call('olive', 'PUT', alerts('/email'), { userId: people.max.id, on: true });
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    await finding();
    await wait(10);
    const token = mailsTo('max')[0].text.match(/alerts\/off#(\S+)/)[1];
    const first = service;
    await newService('Other API');
    await call('olive', 'PUT', alerts('/email'), { userId: people.max.id, on: true });

    assert.equal((await realFetch(`${base}/alerts/off?token=${token}`)).status, 404, 'opening it does nothing');
    assert.equal((await call(null, 'POST', '/alerts/off', { token: token.replace(/^./, 'z') })).status, 404);
    assert.deepEqual((await call(null, 'POST', '/alerts/off', { token })).body, { service: 'My API', on: false });
    const on = async (name, id) =>
      (await prisma.alertTarget.findFirst({ where: { serviceId: id, userId: people[name].id } })).on;
    assert.deepEqual([await on('max', first.id), await on('olive', first.id), await on('max', service.id)], [false, true, true]);

    // Nobody else switches it on again; they can, also from the page of the link.
    service = first;
    assert.equal((await call('olive', 'PUT', alerts('/email'), { userId: people.max.id, on: true })).status, 409);
    assert.equal((await call(null, 'POST', '/alerts/off', { token, on: true })).body.on, true);
    // The button of the mail program: a form, no Origin, no cookie.
    const form = { 'content-type': 'application/x-www-form-urlencoded' };
    assert.equal((await call(null, 'POST', `/alerts/off?token=${token}`, 'List-Unsubscribe=One-Click', form)).status, 200);
    assert.equal(await on('max', first.id), false);
    await finding();
    await wait(70);
    assert.equal(mailsTo('max').length, 1);
  });

  it('stops at the day’s limit, says so, and sends it the next day', async () => {
    const day = new Date(new Date(clock).toISOString().slice(0, 10));
    await prisma.dailyTotal.create({ data: { day, event: 'email', count: EMAILS_A_DAY } });
    await finding();
    clock = Number(day) + 12 * 60 * MIN; // noon, so the next step is the same day
    await prisma.finding.updateMany({ data: { openedAt: new Date(clock) } });
    await prisma.service.update({ where: { id: service.id }, data: { firstRequestAt: new Date(clock - 90 * MIN) } });
    await prisma.alertTarget.updateMany({ data: { since: day } });
    await wait(10);
    await wait(10);
    assert.equal(mailsTo('olive').length, 0);
    assert.equal(mails.filter((m) => /wait until tomorrow/.test(m.subject)).length, 1);
    assert.match((await settings()).email.people.find((p) => p.me).note, /all the emails we can/);
    await wait(24 * 60);
    assert.equal(mailsTo('olive').length, 1);
    assert.equal((await settings()).email.people.find((p) => p.me).note, null);
  });

  it('tries again when an email fails, and says so until then', async () => {
    mailStatus = 500;
    await finding();
    await wait(10);
    assert.match((await call('olive', 'GET', `/inventory/${service.id}/findings`)).body.alertNotes.join(), /couldn’t be sent/);
    mailStatus = 200;
    await wait(5);
    assert.equal(mails.length, 0);
    await wait(6);
    assert.equal(mails.length, 1);
    assert.deepEqual((await call('olive', 'GET', `/inventory/${service.id}/findings`)).body.alertNotes, []);
  });
});

describe('Slack', () => {
  const save = (address = slackAddress('abcd')) => call('olive', 'PUT', alerts('/slack'), { address });
  const target = () => prisma.alertTarget.findFirst({ where: { kind: 'slack' } });

  it('keeps the address secret: encrypted, and only its end is shown, to people who manage the service', async () => {
    const address = slackAddress('abcd');
    const { text, body } = await save(address);
    assert.equal(body.alerts.slack.saved.hint, 'abcd');
    assert.ok(!text.includes('hooks.slack.com'));
    const stored = JSON.stringify(await prisma.alertTarget.findMany());
    assert.ok(!stored.includes('hooks.slack.com') && !stored.includes(address.slice(-10)));
    for (const path of [alerts(), `/services/${service.id}`, `/projects/${project.id}`, `/inventory/${service.id}/findings`]) {
      const seen = await call('vera', 'GET', path);
      assert.ok(seen.status === 200 && !seen.text.includes('abcd'), path);
    }
    assert.equal((await settings('vera')).slack.saved.on, true);
  });

  it('is for people who manage the service', async () => {
    await save();
    for (const [who, want] of [['vera', 403], ['stranger', 404]]) {
      assert.equal((await call(who, 'PUT', alerts('/slack'), { address: slackAddress('evil') })).status, want);
      assert.equal((await call(who, 'PUT', alerts('/slack'), { on: false })).status, want);
      assert.equal((await call(who, 'DELETE', alerts('/slack'))).status, want);
      assert.equal((await call(who, 'POST', alerts('/slack/test'))).status, want);
      assert.equal((await call(who, 'PUT', alerts('/email'), { userId: people.olive.id, on: false })).status, want);
    }
    assert.equal((await call('vera', 'PUT', alerts('/email'), { on: true })).status, 200, 'their own email is theirs');
    assert.equal((await target()).hint, 'abcd');
  });

  it('takes only an address of Slack', async () => {
    for (const bad of ['http://127.0.0.1/x', 'https://example.com/services/T/B/abcdefghijk', 'nonsense']) {
      const { status, body } = await save(bad);
      assert.deepEqual([status, body.error], [400, 'That isn’t a Slack webhook address. It starts with https://hooks.slack.com/']);
    }
    assert.equal(slacks.length, 0);
  });

  it('has a test that says what Slack said', async () => {
    assert.equal((await call('olive', 'POST', alerts('/slack/test'))).status, 404);
    await save();
    assert.equal((await call('olive', 'POST', alerts('/slack/test'))).body.message, 'Sent. Check your channel.');
    assert.match(slacks[0].text, /this is a test from API Glimpse/);
    slackStatus = 404;
    const { body } = await call('olive', 'POST', alerts('/slack/test'));
    assert.deepEqual([body.ok, body.message], [false, 'Slack said no (404). The address may have been removed. Make a new one in Slack.']);
  });

  it('stops after 5 failures with a note and one email, and a test that works starts it again', async () => {
    await save();
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    slackStatus = 404;
    await finding();
    for (let i = 0; i < 300; i += 5) await wait(5);
    assert.equal(slacks.length, 5);
    const notices = mailsTo('olive').filter((m) => m.subject === 'My API: alerts to Slack have stopped');
    assert.equal(notices.length, 1);
    assert.equal(mailsTo('olive').length, 2, 'the finding itself, once, and the notice');
    assert.match((await call('vera', 'GET', `/inventory/${service.id}/findings`)).body.alertNotes.join(), /Alerts to Slack have stopped/);

    slackStatus = 200;
    slacks.length = 0;
    assert.equal((await call('olive', 'POST', alerts('/slack/test'))).body.ok, true);
    await wait(5);
    assert.equal(slacks.length, 2, 'the test, and what it missed');
    assert.equal((await settings()).slack.saved.note, null);
  });

  it('switched off or removed, nothing is sent; on again, only what is new', async () => {
    await save();
    await prisma.service.update({ where: { id: service.id }, data: { firstRequestAt: new Date(clock - 90 * MIN) } });
    await call('olive', 'PUT', alerts('/slack'), { on: false });
    await finding();
    await wait(10);
    assert.equal(slacks.length, 0);
    await prisma.finding.updateMany({ data: { openedAt: new Date(Date.now() - MIN) } });
    await call('olive', 'PUT', alerts('/slack'), { on: true });
    await wait(70);
    assert.equal(slacks.length, 0);
    await finding();
    await wait(10);
    assert.equal(slacks.length, 1);
    assert.equal((await call('olive', 'DELETE', alerts('/slack'))).body.alerts.slack.saved, null);
    assert.equal(await target(), null);
    await finding();
    await wait(70);
    assert.equal(slacks.length, 1);
  });

  it('belongs to the plan: not on Free, and it stops when the plan ends', async () => {
    await save();
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    await applyPlanToOrganization(org.id, 'free');
    await finding();
    await wait(10);
    assert.deepEqual([slacks.length, mails.length], [0, 1], 'email is in every plan');
    assert.equal((await settings()).slack.inPlan, false);
    assert.equal((await save()).status, 403);
    assert.equal((await call('olive', 'PUT', alerts('/slack'), { on: false })).status, 200, 'off always works');
  });

  it('slow, it holds up neither the emails nor the dashboard', async () => {
    await save();
    await prisma.alertTarget.updateMany({ data: { since: new Date(clock - MIN) } });
    slackDelay = 1500;
    await finding();
    const sending = wait(10);
    await new Promise((done) => setTimeout(done, 500));
    const start = Date.now();
    assert.equal((await call('olive', 'GET', `/inventory/${service.id}/findings`)).status, 200);
    assert.ok(Date.now() - start < 700);
    assert.deepEqual([mails.length, slacks.length], [1, 0]);
    await sending;
    assert.equal(slacks.length, 1);
  });
});
