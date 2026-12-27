/**
 * The Leads tab through the real routes and a real (throwaway) database: from the contact form to an
 * email, a status, a note, a next step and gone again, and who may not get in.
 * Run: DATABASE_URL=... npm run test:leads   (after prisma migrate deploy)
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');
const run = crypto.randomBytes(4).toString('hex');
const TOOLS = `tools-${'t'.repeat(40)}`;
const AGENT = `agent-${'a'.repeat(40)}`;
Object.assign(process.env, {
  SESSION_SECRET: 'test-only', NODE_ENV: 'test', API_RATE_LIMIT_MAX: '100000', AUTH_RATE_LIMIT: 'off',
  ADMIN_EMAIL: `boss-${run}@example.com`, FRONTEND_URL: 'https://app.shop.example',
  COMPANY_API_TOKEN: TOOLS, LEADS_AGENT_TOKEN: AGENT,
  RESEND_API_KEY: 'stand-in', RESEND_FROM_EMAIL: 'API Glimpse <no-reply@shop.example>',
});
delete process.env.LEADS_NOTIFY_EMAIL;

// Stands in for Resend: nothing leaves this machine.
const mails = [];
let mailDown = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    if (mailDown) return new Response('down', { status: 500 });
    mails.push(JSON.parse(options.body));
    return Response.json({ id: 'x' });
  }
  return realFetch(url, options);
};

const { default: app } = await import('../../server.js');
const { default: prisma } = await import('../../lib/prisma.js');
const { EMAILS_A_DAY } = await import('../../lib/leads.js');
const { linkMessages, MAX_PREPARED } = await import('../../lib/crm.js');
const { sign } = createRequire(createRequire(import.meta.url).resolve('express-session'))('cookie-signature');

let server;
let base;
const cookies = {};

async function session(name, verified = true) {
  const user = await prisma.user.create({
    data: { email: `${name}-${run}@example.com`, emailVerifiedAt: verified ? new Date() : null },
  });
  const sid = crypto.randomUUID();
  const sess = { cookie: { originalMaxAge: 3_600_000 }, userId: user.id, csrfToken: 'csrf' };
  await prisma.$executeRaw`INSERT INTO "session" (sid, sess, expire)
    VALUES (${sid}, ${JSON.stringify(sess)}::json, now() + interval '1 hour')`;
  cookies[name] = `connect.sid=s:${sign(sid, 'test-only')}`;
}

async function call(who, method, path, body, headers = {}) {
  const res = await realFetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookies[who] ? { cookie: cookies[who], 'x-csrf-token': 'csrf' } : {}),
      ...(who?.startsWith('Bearer ') ? { authorization: who } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* CSV */
  }
  return { status: res.status, body: json, text, headers: res.headers };
}
const write = (over, who) =>
  call(who, 'POST', '/billing/contact-sales', {
    name: 'Ann Lee', email: `ann-${run}@shop.example`, company: 'Shop', message: 'How much for 40 services?',
    planSlug: 'enterprise', source: 'marketing', elapsedMs: 9000, ...over,
  });
const person = (over = {}) => prisma.leadPerson.findUnique({ where: { email: over.email ?? `ann-${run}@shop.example` } });
const until = async (ok) => {
  for (let i = 0; i < 100 && !(await ok()); i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.ok(await ok());
};

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
  await session('boss');
  await session('user');
});
after(async () => {
  await prisma.leadPerson.deleteMany({ where: { email: { contains: run } } });
  await prisma.user.deleteMany({ where: { email: { contains: run } } });
  server.close();
  await prisma.$disconnect();
  process.exit(process.exitCode ?? 0);
});

describe('a message', () => {
  it('becomes a new person and an email with a link and their address to reply to', async () => {
    assert.equal((await write()).status, 201);
    const { id, status } = await person();
    assert.equal(status, 'new');
    await until(() => mails.length === 1);
    assert.deepEqual(mails[0].to, [process.env.ADMIN_EMAIL]);
    assert.equal(mails[0].reply_to, `ann-${run}@shop.example`);
    assert.ok(mails[0].html.includes(`https://app.shop.example/admin/leads/${id}`));
    assert.ok(mails[0].text.includes('> Message: How much for 40 services?'));
  });
  it('goes to LEADS_NOTIFY_EMAIL when that is set', async () => {
    process.env.LEADS_NOTIFY_EMAIL = 'sales@shop.example';
    await write({ email: `bob-${run}@shop.example`, name: 'Bob' });
    await until(() => mails.length === 2);
    assert.deepEqual(mails[1].to, ['sales@shop.example']);
    delete process.env.LEADS_NOTIFY_EMAIL;
  });
  it('is saved when the email fails, and once when sent twice', async () => {
    mailDown = true;
    const message = 'Second question';
    const first = await write({ message, name: 'Someone Else' });
    const again = await write({ message });
    mailDown = false;
    assert.equal(first.status, 201);
    assert.equal(again.body.id, first.body.id);
    const { id, name } = await person();
    assert.equal(name, 'Ann Lee', 'a later message must not rename the person');
    const { body } = await call('boss', 'GET', `/admin/leads/${id}`);
    assert.deepEqual(body.person.messages.map((m) => m.name), ['Someone Else', 'Ann Lee']);
  });
  it('stops emailing at the limit for a day, and still saves', async () => {
    const saved = await prisma.contactLead.count();
    const filler = Array.from({ length: EMAILS_A_DAY - saved - 1 }, (_, i) => ({ name: 'x', email: `fill${i}-${run}@x.example` }));
    await prisma.contactLead.createMany({ data: filler });
    const before = mails.length;
    await write({ message: 'the last one' });
    await until(() => mails.length === before + 1);
    assert.match(mails.at(-1).text, /last email for now/);
    assert.equal((await write({ message: 'one too many' })).status, 201);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(mails.length, before + 1);
    await prisma.contactLead.deleteMany({ where: { name: 'x', email: { contains: run } } });
  });
  it('is the only way to become a lead: signing up is not', async () => {
    assert.equal(await prisma.leadPerson.count({ where: { email: { startsWith: `user-${run}` } } }), 0);
    const { body } = await call('boss', 'GET', '/admin/leads');
    assert.ok(!body.people.some((p) => p.email.startsWith('user-')));
  });
  it('says nothing about an account, not even when the message came from one', async () => {
    await write({ email: `user-${run}@example.com`, name: 'Us Er', message: 'signed in' }, 'user');
    const { id } = await person({ email: `user-${run}@example.com` });
    for (const res of [
      await call('boss', 'GET', `/admin/leads/${id}`),
      await call(null, 'GET', `/company/people/${id}`, undefined, { authorization: `Bearer ${AGENT}` }),
    ]) {
      assert.equal(res.status, 200);
      assert.equal(res.body.person.messages.length, 1);
      assert.doesNotMatch(JSON.stringify(res.body), /account|signedIn|userId/i);
    }
    assert.equal(await prisma.contactLead.count({ where: { userId: { not: null } } }), 0);
  });
});

describe('following up', () => {
  it('keeps a status, a note, a next step, and puts an overdue one on top', async () => {
    const { id } = await person();
    const change = (body) => call('boss', 'PATCH', `/admin/leads/${id}`, body);
    assert.equal((await change({ status: 'contacted' })).body.person.status, 'contacted');
    assert.equal((await change({ status: 'lost' })).status, 400);
    assert.equal((await change({ nextStep: 'Call' })).status, 400);
    assert.equal((await change({ nextStep: 'Call Ann', nextStepOn: '2026-12-20' })).status, 200);
    const note = await call('boss', 'POST', `/admin/leads/${id}/notes`, { text: 'Uses Kong.' });
    assert.equal(note.body.note.author, process.env.ADMIN_EMAIL);
    assert.equal((await call('boss', 'POST', `/admin/leads/${id}/notes`, { text: ' ' })).status, 400);

    const list = (await call('boss', 'GET', '/admin/leads?today=2026-12-25')).body;
    assert.equal(list.people[0].id, id);
    assert.equal(list.people[0].due, 'overdue');
    assert.equal(list.people[0].nextStepOn, '2026-12-20');
    assert.equal((await call('boss', 'GET', '/admin/leads?today=2026-12-20')).body.people[0].due, 'today');
    const one = (await call('boss', 'GET', '/admin/leads?status=contacted')).body;
    assert.ok(one.people.length && one.people.every((p) => p.status === 'contacted'));

    assert.equal((await call('boss', 'DELETE', `/admin/leads/${id}/notes/${note.body.note.id}`)).status, 200);
    assert.equal((await call('boss', 'DELETE', `/admin/leads/${id}/notes/${note.body.note.id}`)).status, 404);
    assert.equal((await call('boss', 'GET', '/admin/leads/nobody')).status, 404);
  });
  it('makes someone who was lost new again when they write', async () => {
    const { id } = await person();
    await call('boss', 'PATCH', `/admin/leads/${id}`, { nextStep: 'Call', nextStepOn: '2026-12-20' });
    await call('boss', 'PATCH', `/admin/leads/${id}`, { status: 'lost', lostReason: 'Too early' });
    assert.equal((await call('boss', 'GET', `/admin/leads/${id}`)).body.person.nextStep, null, 'nothing left to be overdue');
    await write({ message: 'We are ready now' });
    const { body } = await call('boss', 'GET', `/admin/leads/${id}`);
    assert.equal(body.person.status, 'new');
    assert.match(body.person.notes[0].text, /Too early/);
  });
});

describe('who may not get in', () => {
  it('only the admin sees or changes a lead', async () => {
    const { id } = await person();
    const note = await prisma.leadNote.findFirst({ where: { personId: id } });
    const routes = [
      ['GET', '/admin/leads'], ['GET', '/admin/leads.csv'], ['GET', `/admin/leads/${id}`],
      ['PATCH', `/admin/leads/${id}`, { status: 'won' }], ['DELETE', `/admin/leads/${id}`],
      ['POST', `/admin/leads/${id}/notes`, { text: 'x' }], ['DELETE', `/admin/leads/${id}/notes/${note.id}`],
    ];
    const before = JSON.stringify(await prisma.leadPerson.findUnique({ where: { id }, include: { notes: true, messages: true } }));
    for (const [method, path, body] of routes) {
      assert.equal((await call(null, method, path, body)).status, 401, `nobody ${method} ${path}`);
      assert.equal((await call('user', method, path, body)).status, 403, `user ${method} ${path}`);
      for (const token of [TOOLS, AGENT]) {
        assert.equal((await call(`Bearer ${token}`, method, path, body)).status, 401, `token ${method} ${path}`);
      }
      if (method !== 'GET') {
        assert.equal((await call('boss', method, path, body, { 'x-csrf-token': 'wrong' })).status, 403, `other site ${method} ${path}`);
        assert.equal((await call('boss', method, path, body, { origin: 'https://evil.example' })).status, 403);
      }
    }
    await prisma.user.update({ where: { email: process.env.ADMIN_EMAIL }, data: { emailVerifiedAt: null } });
    assert.equal((await call('boss', 'GET', `/admin/leads/${id}`)).status, 403, 'the admin address, not proven');
    await prisma.user.update({ where: { email: process.env.ADMIN_EMAIL }, data: { emailVerifiedAt: new Date() } });
    assert.equal(JSON.stringify(await prisma.leadPerson.findUnique({ where: { id }, include: { notes: true, messages: true } })), before);
  });
  it('the agents read and add prepared notes, and nothing else', async () => {
    const { id } = await person();
    const agent = `Bearer ${AGENT}`;
    assert.ok((await call(agent, 'GET', '/company/people?status=new')).body.people.some((p) => p.id === id));
    assert.equal((await call(agent, 'GET', `/company/people/${id}`)).body.person.messages.at(-1).message, 'How much for 40 services?');
    const { status, body } = await call(agent, 'POST', `/company/people/${id}/notes`, { text: 'Shop runs Kong.', author: 'Nick', prepared: false });
    assert.equal(status, 201);
    assert.deepEqual([body.note.author, body.note.prepared], ['Agent', true]);
    for (const [method, path] of [
      ['GET', '/company/leads'], ['GET', '/company/funnel'], ['PATCH', `/company/people/${id}`], ['DELETE', `/company/people/${id}`],
      ['DELETE', `/company/people/${id}/notes/${body.note.id}`], ['POST', `/company/people/${id}/reply`], ['POST', '/company/people'],
    ]) {
      assert.equal((await call(agent, method, path, method === 'GET' ? undefined : { status: 'won' })).status, 404, `${method} ${path}`);
    }
    const mailsBefore = mails.length;
    for (let i = 1; i < MAX_PREPARED; i += 1) await call(agent, 'POST', `/company/people/${id}/notes`, { text: `n${i}` });
    assert.equal((await call(agent, 'POST', `/company/people/${id}/notes`, { text: 'more' })).status, 409);
    assert.equal(mails.length, mailsBefore);
  });
  it('the read token reads messages with a link, not people; no token or an unset one reads nothing', async () => {
    const { id } = await person();
    const tools = `Bearer ${TOOLS}`;
    const { body } = await call(tools, 'GET', '/company/leads');
    assert.equal(body.leads.find((l) => l.email === `ann-${run}@shop.example`).url, `https://app.shop.example/admin/leads/${id}`);
    assert.equal((await call(tools, 'GET', '/company/people')).status, 404);
    assert.equal((await call(tools, 'POST', `/company/people/${id}/notes`, { text: 'x' })).status, 404);
    assert.equal((await call(null, 'GET', '/company/people')).status, 404);
    assert.equal((await call('boss', 'GET', '/company/people')).status, 404);
    delete process.env.LEADS_AGENT_TOKEN;
    for (const token of [AGENT, '', 'undefined']) assert.equal((await call(`Bearer ${token}`, 'GET', '/company/people')).status, 404);
  });
});

describe('export and delete', () => {
  it('exports without formulas', async () => {
    await write({ email: `eve-${run}@shop.example`, name: '=cmd|calc', company: '@x', message: '=HYPERLINK("a")\n+1' });
    const { text, headers } = await call('boss', 'GET', '/admin/leads.csv');
    assert.match(headers.get('content-disposition'), /^attachment/);
    const row = text.split('\r\n').find((r) => r.includes(`eve-${run}`));
    assert.ok(row.includes(`"'=cmd|calc"`) && row.includes(`"'@x"`));
    for (const cell of text.replace(/^\ufeff/, '').trim().split(/","|"\r\n"/)) assert.doesNotMatch(cell, /^"?[=+@-]/);
  });
  it('gives messages from an older version their person', async () => {
    const at = new Date('2026-12-01');
    await prisma.contactLead.createMany({ data: [
      { name: 'Old', email: `OLD-${run}@shop.example`, message: 'a', createdAt: at },
      { name: 'Older', email: `old-${run}@shop.example`, message: 'b', createdAt: new Date('2026-11-01') },
    ] });
    await linkMessages();
    await linkMessages();
    const old = await prisma.leadPerson.findUnique({ where: { email: `old-${run}@shop.example` }, include: { messages: true } });
    assert.equal(old.messages.length, 2);
    assert.equal(old.name, 'Older');
    assert.equal(old.lastMessageAt.getTime(), at.getTime());
  });
  it('leaves nothing of a deleted person in any table', async () => {
    const { id } = await person();
    await prisma.contactLead.create({ data: { name: 'Ann', email: `Ann-${run}@shop.example`, message: 'not linked yet' } });
    assert.equal((await call('boss', 'DELETE', `/admin/leads/${id}`)).status, 200);
    const tables = await prisma.$queryRaw`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    assert.ok(tables.length > 15);
    for (const { name } of tables) {
      const [{ n }] = await prisma.$queryRawUnsafe(
        `SELECT count(*)::int AS n FROM "${name}" t WHERE t::text ILIKE $1 OR t::text LIKE $2`, `%ann-${run}%`, `%${id}%`);
      assert.equal(n, 0, name);
    }
    assert.equal((await call('boss', 'DELETE', `/admin/leads/${id}`)).status, 404);
  });
  it('deleting a lead leaves their account alone', async () => {
    const { id } = await person({ email: `user-${run}@example.com` });
    assert.equal((await call('boss', 'DELETE', `/admin/leads/${id}`)).status, 200);
    assert.equal(await prisma.user.count({ where: { email: `user-${run}@example.com` } }), 1);
  });
});
