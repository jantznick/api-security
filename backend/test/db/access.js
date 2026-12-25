/**
 * Who may do what, through the real routes and a real (throwaway) database.
 * Run: DATABASE_URL=... npm run test:access   (after prisma migrate deploy)
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');
process.env.SESSION_SECRET = 'test-only';
process.env.NODE_ENV = 'test';
process.env.API_RATE_LIMIT_MAX = '100000';

const { default: app } = await import('../../server.js');
const { default: prisma } = await import('../../lib/prisma.js');
const { hashApiKey } = await import('../../lib/apiKeys.js');
const { hashLinkToken } = await import('../../lib/magicTokens.js');
const { createTeamOrganization } = await import('../../lib/orgs.js');
const { sign } = createRequire(createRequire(import.meta.url).resolve('express-session'))('cookie-signature');

const run = crypto.randomBytes(4).toString('hex');
const people = {};
let server;
let base;
let org;
let other;
let project;
let service;
let keyId;
const roles = {};

async function person(name) {
  const user = await prisma.user.create({
    data: { email: `${name}-${run}@example.com`, emailVerifiedAt: new Date() },
  });
  const sid = crypto.randomUUID();
  const sess = { cookie: { originalMaxAge: 3_600_000 }, userId: user.id, csrfToken: 'csrf' };
  await prisma.$executeRaw`INSERT INTO "session" (sid, sess, expire)
    VALUES (${sid}, ${JSON.stringify(sess)}::json, now() + interval '1 hour')`;
  people[name] = { id: user.id, email: user.email, cookie: `connect.sid=s:${sign(sid, 'test-only')}` };
  return people[name];
}

async function call(who, method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(who ? { cookie: people[who]?.cookie ?? who } : {}),
      'content-type': 'application/json',
      'x-csrf-token': 'csrf',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 204 */
  }
  return { status: res.status, body: json, text, cookie: res.headers.get('set-cookie') };
}

const status = async (...args) => (await call(...args)).status;
const join = (name, role, customRoleId = null) =>
  prisma.membership.create({
    data: { organizationId: org.id, userId: people[name].id, role, customRoleId },
  });
const roleOf = async (name) => {
  const m = await prisma.membership.findFirst({
    where: { organizationId: org.id, userId: people[name].id },
  });
  return m && (m.customRoleId || m.role);
};
const customRole = async (key, permissions) => {
  roles[key] = (
    await prisma.orgRoleDefinition.create({
      data: { organizationId: org.id, key, name: key, permissions },
    })
  ).id;
};

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const n of ['owner', 'admin', 'member', 'viewer', 'nothing', 'people', 'editor', 'maker', 'billing', 'stranger']) {
    await person(n);
  }
  ({ organization: org, project } = await createTeamOrganization(people.owner, { name: `A ${run}` }));
  await prisma.organization.update({ where: { id: org.id }, data: { seatLimit: 100 } });
  ({ organization: other } = await createTeamOrganization(people.stranger, { name: `B ${run}` }));
  await customRole('nothing', []);
  await customRole('people', ['org.manage_members', 'inventory.read']);
  await customRole('editor', ['org.manage_roles', 'org.manage_members', 'inventory.read']);
  await customRole('maker', ['service.create', 'inventory.read']);
  await customRole('billing', ['org.manage_billing', 'inventory.read']);
  await customRole('settings', ['org.manage_settings']);
  await customRole('reader', ['inventory.read']);
  for (const n of ['admin', 'member', 'viewer']) await join(n, n);
  for (const n of ['nothing', 'people', 'editor', 'maker', 'billing']) await join(n, 'member', roles[n]);

  service = (
    await call('owner', 'POST', `/projects/${project.id}/services`, { name: 'api' })
  ).body.service;
  keyId = service.apiKeys[0].id;
  await call('owner', 'PATCH', `/projects/${project.id}`, { webhookUrl: 'https://hooks.example.com/project-secret' });
  await call('owner', 'PATCH', `/services/${service.id}`, { webhookUrl: 'https://hooks.example.com/service-secret' });
});

after(async () => {
  server?.closeAllConnections();
  server?.close();
  await prisma.$disconnect();
  setImmediate(() => process.exit()); // the session store keeps its own pool open
});

describe('API keys', () => {
  const roots = () => [`/services/${service.id}`, `/projects/${project.id}/services/${service.id}`];

  it('only people with the key permission create or revoke, on both addresses', async () => {
    const refused = { viewer: 403, nothing: 403, people: 403, maker: 403, stranger: 404, '': 401 };
    for (const root of roots()) {
      for (const [who, want] of Object.entries(refused)) {
        assert.equal(await status(who, 'POST', `${root}/api-keys`, {}), want, `${who} creates`);
        assert.equal(await status(who, 'POST', `${root}/api-keys/${keyId}/revoke`), want, `${who} revokes`);
      }
    }
    const keys = await prisma.apiKey.findMany({ where: { serviceId: service.id } });
    assert.deepEqual(keys.map((k) => [k.id, k.revokedAt]), [[keyId, null]]);
  });

  it('owner, admin and member still can', async () => {
    for (const root of roots()) {
      for (const who of ['owner', 'admin', 'member']) {
        const made = await call(who, 'POST', `${root}/api-keys`, { name: who });
        assert.equal(made.status, 201);
        assert.match(made.body.rawKey, /^ask_/);
        assert.equal(await status(who, 'POST', `${root}/api-keys/${made.body.apiKey.id}/revoke`), 200);
      }
    }
  });

  it('a service in the URL must be in the project in the URL', async () => {
    const elsewhere = await prisma.project.create({ data: { organizationId: org.id, name: 'x' } });
    assert.equal(await status('owner', 'POST', `/projects/${elsewhere.id}/services/${service.id}/api-keys`, {}), 404);
  });

  it('someone who may create a service but not keys gets no key with it', async () => {
    const res = await call('maker', 'POST', `/projects/${project.id}/services`, { name: 'made' });
    assert.equal(res.status, 201);
    assert.equal(res.body.apiKey, null);
    assert.equal(await prisma.apiKey.count({ where: { serviceId: res.body.service.id } }), 0);
    const viaCreate = await call('maker', 'POST', '/projects', { name: 'm2', organizationId: org.id, projectId: project.id });
    assert.equal(viaCreate.body.apiKey, null);
  });

  it('a key outlives its maker and key managers can see that', async () => {
    await person('leaver');
    await join('leaver', 'member');
    const made = await call('leaver', 'POST', `/services/${service.id}/api-keys`, { name: 'left' });
    const seenBy = async (who) =>
      (await call(who, 'GET', `/services/${service.id}`)).body.service.apiKeys.find((k) => k.name === 'left');
    assert.equal((await seenBy('member')).createdBy.canManageKeys, true);
    assert.equal(await status('owner', 'DELETE', `/orgs/${org.id}/members/${people.leaver.id}`), 204);
    const after = await seenBy('member');
    assert.deepEqual([after.revokedAt, after.createdBy.canManageKeys], [null, false]);
    assert.equal('createdBy' in (await seenBy('viewer')), false);
    assert.equal(await status('leaver', 'POST', `/services/${service.id}/api-keys/${made.body.apiKey.id}/revoke`), 404);
  });
});

describe('roles', () => {
  const setRole = (who, target, body) =>
    status(who, 'PATCH', `/orgs/${org.id}/members/${people[target].id}`, body);

  it('a member manager gives nobody more than they have, themselves included', async () => {
    for (const target of ['people', 'viewer', 'nothing']) {
      const had = await roleOf(target);
      for (const role of ['editor', 'billing', 'settings', 'maker']) {
        assert.equal(await setRole('people', target, { customRoleId: roles[role] }), 403, `${role} to ${target}`);
        assert.equal(await setRole('people', target, { roleRef: `custom:${roles[role]}` }), 403);
      }
      for (const role of ['admin', 'member', 'owner']) {
        assert.equal(await setRole('people', target, { role }), 403, `${role} to ${target}`);
      }
      assert.equal(await roleOf(target), had);
    }
    const invite = (body) =>
      status('people', 'POST', `/orgs/${org.id}/invites`, { email: `new-${run}@example.com`, ...body });
    assert.equal(await invite({ customRoleId: roles.billing }), 403);
    assert.equal(await invite({ role: 'admin' }), 403);
    assert.equal(await invite({ role: 'member' }), 403);
    assert.equal(await prisma.orgInvite.count({ where: { organizationId: org.id } }), 0);
  });

  it('a member manager can still give what they have and take away', async () => {
    assert.equal(await setRole('people', 'nothing', { customRoleId: roles.reader }), 200);
    assert.equal(await setRole('people', 'nothing', { customRoleId: roles.nothing }), 200);
    await person('demoted');
    await join('demoted', 'member');
    assert.equal(await setRole('people', 'demoted', { role: 'viewer' }), 200);
    assert.equal(await status('people', 'DELETE', `/orgs/${org.id}/members/${people.demoted.id}`), 204);
  });

  it('a member manager leaves stronger people alone', async () => {
    for (const target of ['owner', 'admin', 'editor', 'billing']) {
      const had = await roleOf(target);
      assert.equal(await setRole('people', target, { customRoleId: roles.nothing }), 403, target);
      assert.equal(await status('people', 'DELETE', `/orgs/${org.id}/members/${people[target].id}`), 403, target);
      assert.equal(await roleOf(target), had);
    }
  });

  it('a role editor adds no permission they lack, to a new role or their own', async () => {
    const path = `/orgs/${org.id}/roles`;
    for (const permission of ['org.manage_billing', 'org.manage_settings', 'service.manage_keys']) {
      assert.equal(await status('editor', 'POST', path, { name: `r ${permission}`, permissions: [permission] }), 403);
      const own = { permissions: ['org.manage_roles', 'org.manage_members', permission] };
      assert.equal(await status('editor', 'PATCH', `${path}/${roles.editor}`, own), 403);
    }
    assert.equal(await status('editor', 'POST', path, { name: 'fine', permissions: ['inventory.read'] }), 201);
    assert.equal(await status('editor', 'PATCH', `${path}/${roles.settings}`, { name: 'renamed', permissions: ['org.manage_settings'] }), 200);
  });

  it('billing comes from an owner only, also by assigning', async () => {
    assert.equal(await setRole('admin', 'viewer', { customRoleId: roles.billing }), 403);
    assert.equal(await setRole('admin', 'viewer', { customRoleId: roles.settings }), 200);
    assert.equal(await setRole('owner', 'viewer', { customRoleId: roles.billing }), 200);
    assert.equal(await setRole('owner', 'viewer', { role: 'viewer' }), 200);
  });

  it('another organization is not found', async () => {
    assert.equal(await setRole('stranger', 'viewer', { role: 'member' }), 404);
    assert.equal(await status('stranger', 'POST', `/orgs/${org.id}/roles`, { name: 'x' }), 404);
    const theirs = await status('stranger', 'PATCH', `/orgs/${other.id}/members/${people.stranger.id}`, {
      customRoleId: roles.reader,
    });
    assert.equal(theirs, 400); // a role from another organization can't be used
  });
});

describe('reading and changing', () => {
  it('blocking can\'t be switched on: we only watch', async () => {
    const path = `/services/${service.id}`;
    for (const body of [{ protectEnabled: true }, { protectMode: 'block' }, { protectRule: 'deny_unauth_sensitive' }]) {
      const res = await call('owner', 'PATCH', path, { name: 'other', ...body });
      assert.equal(res.status, 400);
      assert.match(res.text, /only watches/);
    }
    const res = await call('owner', 'GET', path);
    assert.equal(res.body.service.name, 'api');
    assert.ok(!/protect/.test(res.text));
  });

  it('webhook URLs go to people who manage them only', async () => {
    const paths = () => [
      '/projects',
      `/projects/${project.id}`,
      `/projects/${project.id}/services`,
      `/projects/${service.id}`,
      `/projects/${project.id}/services/${service.id}`,
      `/services/${service.id}`,
    ];
    for (const path of paths()) {
      for (const who of ['viewer', 'nothing', 'people', 'maker']) {
        const res = await call(who, 'GET', path);
        assert.equal(res.status, 200);
        assert.ok(!/-secret|webhookUrl/.test(res.text), `${who} ${path}`);
      }
      assert.match((await call('member', 'GET', path)).text, /-secret/, path);
    }
  });

  it('a viewer reads and exports the inventory; a role without that permission does not', async () => {
    for (const path of ['endpoints', 'findings', 'events', 'topology', 'openapi', 'evidence']) {
      assert.equal(await status('viewer', 'GET', `/inventory/${service.id}/${path}`), 200, path);
      assert.equal(await status('nothing', 'GET', `/inventory/${service.id}/${path}`), 403, path);
      assert.equal(await status('stranger', 'GET', `/inventory/${service.id}/${path}`), 404, path);
    }
    assert.equal(await status('people', 'GET', `/inventory/${service.id}/openapi`), 403);
    // What the list leaves out, as counts.
    const day = new Date();
    await prisma.unmatchedDay.createMany({
      data: [['404', 5, day], ['401', 2, day], ['404', 9, new Date(day - 9 * 24 * 3_600_000)]].map(([status, count, at]) => ({ serviceId: service.id, status, count, day: at })),
    });
    await prisma.uncheckedEndpoint.create({ data: { serviceId: service.id, method: 'GET', pathTemplate: '/x', lastSeenAt: day } });
    const list = async () => {
      const { unmatched, unchecked } = (await call('viewer', 'GET', `/inventory/${service.id}/endpoints`)).body;
      return [unmatched, unchecked];
    };
    assert.deepEqual(await list(), [7, 0]); // the plan still has room
    const { endpointLimit } = await prisma.service.findUnique({ where: { id: service.id } });
    const used = await prisma.endpoint.count({ where: { serviceId: service.id } });
    for (let i = used; i < 2; i += 1) await prisma.endpoint.create({ data: { serviceId: service.id, method: 'GET', pathTemplate: `/full/${i}` } });
    await prisma.service.update({ where: { id: service.id }, data: { endpointLimit: 2 } });
    assert.deepEqual(await list(), [7, 1]);
    await prisma.service.update({ where: { id: service.id }, data: { endpointLimit } });
    await prisma.endpoint.deleteMany({ where: { serviceId: service.id, pathTemplate: { startsWith: '/full/' } } });
    assert.equal(await status('nothing', 'GET', `/projects/${project.id}/topology/baseline`), 403);
  });

  it('findings: everyone reads them, people who manage the service change them', async () => {
    const now = new Date();
    const endpoint = await prisma.endpoint.create({ data: { serviceId: service.id, method: 'GET', pathTemplate: '/api/customers/{id}', lastSeenAt: now } });
    const make = (check, data = {}) => prisma.finding.create({
      data: {
        serviceId: service.id, endpointId: endpoint.id, check, severity: 'high', title: check, why: 'w', proof: 'In the last 7 days: 3', fix: 'f',
        kinds: ['email'], firstSeenAt: now, lastSeenAt: now, openedAt: now, ...data,
      },
    });
    const finding = await make('data_without_sign_in');
    await make('change_without_sign_in');
    const secret = await make('secret_in_answer', { severity: 'medium', lastSeenAt: new Date(now - 9 * 24 * 3_600_000) });
    const root = `/inventory/${service.id}/findings`;
    const change = (who, body, id = finding.id) => call(who, 'POST', `${root}/${id}/status`, body);
    const list = async () => (await call('viewer', 'GET', root)).body;

    const first = await list();
    assert.deepEqual(first.findings.map((f) => f.check), ['data_without_sign_in', 'secret_in_answer'], 'the same cause once');
    assert.deepEqual([first.open, first.fixed, first.accepted, first.checks.length], [{ high: 1, medium: 1, low: 0 }, 0, 0, 6]);
    assert.match((await call('viewer', 'GET', `${root}/${secret.id}`)).body.finding.proof, /^In the 7 days up to \{date:/);

    for (const [who, code] of [['viewer', 403], ['nothing', 403], ['stranger', 404]]) {
      assert.equal((await change(who, { status: 'checking' })).status, code, who);
    }
    assert.equal(await status('stranger', 'GET', `${root}/${finding.id}`), 404);
    const seen = (await call('viewer', 'GET', `${root}/${finding.id}`)).body;
    assert.equal(seen.canManage, false);
    assert.match(seen.finding.code.express.code, /app\.get\('\/api\/customers\/:id', requireSignIn/);
    assert.equal(seen.finding.tryIt, 'curl -i https://YOUR-SITE/api/customers/1');

    const marked = (await change('member', { status: 'checking' })).body.finding;
    assert.deepEqual([marked.status, marked.changes[0].to, marked.changes[0].by], ['checking', 'checking', people.member.email]);
    assert.equal((await change('member', { status: 'checking' })).status, 409);
    for (const body of [{ status: 'accepted' }, { status: 'accepted', reason: 'toString' }, { status: 'accepted', reason: 'public', until: '2020-01-01' }, { status: 'fixed' }, {}]) {
      assert.equal((await change('member', body)).status, 400, JSON.stringify(body));
    }
    const before = (await prisma.dailyTotal.findFirst({ where: { event: 'accepted:wrong' } }))?.count ?? 0;
    const accepted = (await change('member', { status: 'accepted', reason: 'wrong', note: 'test data', until: new Date(Date.now() + 60_000) })).body.finding;
    assert.deepEqual([accepted.status, accepted.acceptReason, accepted.acceptNote], ['accepted', 'This finding is wrong', 'test data']);
    assert.equal((await prisma.dailyTotal.findFirst({ where: { event: 'accepted:wrong' } })).count, before + 1);
    assert.deepEqual((await list()).findings.length, 2, 'accepted still covers the same cause');

    await prisma.finding.update({ where: { id: finding.id }, data: { acceptUntil: new Date(Date.now() - 1) } });
    const reopened = (await list()).findings.find((f) => f.id === finding.id);
    assert.deepEqual([reopened.status, reopened.acceptReason], ['open', null], 'the end date passed');
    assert.equal((await call('viewer', 'GET', `${root}/${finding.id}`)).body.finding.changes[0].by, null);

    const pack = (await call('viewer', 'GET', `/inventory/${service.id}/evidence`)).body;
    assert.deepEqual([pack.findings.length, pack.posture.score], [2, 'high']);
    const listed = (await call('viewer', 'GET', `/inventory/${service.id}/endpoints`)).body.endpoints.find((e) => e.id === endpoint.id);
    assert.deepEqual(listed.findings.map((f) => f.title), ['data_without_sign_in', 'secret_in_answer']);
    await prisma.endpoint.delete({ where: { id: endpoint.id } });
  });

  it('a viewer changes nothing', async () => {
    for (const [method, path, body] of [
      ['PATCH', `/projects/${project.id}`, { name: 'x' }],
      ['DELETE', `/projects/${project.id}`],
      ['POST', `/projects/${project.id}/services`, { name: 'x' }],
      ['PUT', `/projects/${project.id}/topology/baseline`, { baseline: {} }],
      ['PATCH', `/services/${service.id}`, { name: 'x' }],
      ['DELETE', `/services/${service.id}`],
      ['DELETE', `/projects/${project.id}/services/${service.id}`],
      ['PATCH', `/orgs/${org.id}`, { name: 'x' }],
      ['DELETE', `/orgs/${org.id}`],
    ]) {
      assert.equal(await status('viewer', method, path, body), 403, `${method} ${path}`);
      assert.equal(await status('stranger', method, path, body), 404, `${method} ${path}`);
    }
  });
});

describe('invite links and email sign-in', () => {
  it('the first emailed sign-in ends every session opened before it', async () => {
    const email = `invited-${run}@example.com`;
    const token = crypto.randomBytes(16).toString('hex');
    await prisma.orgInvite.create({
      data: {
        organizationId: org.id,
        email,
        role: 'viewer',
        tokenHash: hashApiKey(token),
        invitedById: people.owner.id,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const byLink = (await call(null, 'POST', `/invites/${token}/redeem`)).cookie.split(';')[0];
    assert.equal(await status(byLink, 'GET', `/orgs/${org.id}`), 200);

    const signIn = async () => {
      const raw = crypto.randomUUID();
      await prisma.magicToken.create({
        data: { token: hashLinkToken(raw), email, kind: 'link', expiresAt: new Date(Date.now() + 60_000) },
      });
      const res = await call(null, 'POST', '/auth/magic-token/login', { token: raw });
      assert.equal(res.status, 200);
      return res.cookie.split(';')[0];
    };
    const byEmail = await signIn();
    assert.equal(await status(byLink, 'GET', `/orgs/${org.id}`), 401);
    assert.equal(await status(byEmail, 'GET', `/orgs/${org.id}`), 200);

    // Once the address is proven, signing in on a second device leaves the first one alone.
    await signIn();
    assert.equal(await status(byEmail, 'GET', `/orgs/${org.id}`), 200);
  });
});

describe('someone who left the team', () => {
  const invite = (who, email, role = 'member') =>
    call(who, 'POST', `/orgs/${org.id}/invites`, { email, role });
  const tokenOf = (res) => res.body.inviteUrl.split('/').pop();
  const remove = (name) => status('owner', 'DELETE', `/orgs/${org.id}/members/${people[name].id}`);
  const comesBack = async (name, token) => {
    for (const how of ['redeem', 'accept']) {
      assert.equal(await status(name, 'POST', `/invites/${token}/${how}`), 410, how);
    }
    assert.equal(await roleOf(name), null);
  };

  it('does not get back in with the invite they once joined with', async () => {
    await person('guest');
    const token = tokenOf(await invite('owner', people.guest.email));
    assert.equal(await status('guest', 'POST', `/invites/${token}/redeem`), 201);
    assert.equal(await status('guest', 'POST', `/invites/${token}/redeem`), 200, 'twice is fine for a member');
    assert.equal(await remove('guest'), 204);
    await comesBack('guest', token);
  });

  it('does not get back in with an invite they sent to another address of theirs', async () => {
    for (const [name, end] of [
      ['exadmin', () => remove('exadmin')],
      ['demotedadmin', () => status('owner', 'PATCH', `/orgs/${org.id}/members/${people.demotedadmin.id}`, { role: 'viewer' })],
    ]) {
      await person(name);
      await join(name, 'admin');
      await person(`${name}2`);
      const token = tokenOf(await invite(name, people[`${name}2`].email));
      assert.ok([200, 204].includes(await end()));
      await comesBack(`${name}2`, token);
    }
  });

  it('leaves their keys to people who manage keys, with the maker and the last use', async () => {
    await person('keymaker');
    await join('keymaker', 'member');
    const made = await call('keymaker', 'POST', `/services/${service.id}/api-keys`, { name: 'theirs' });
    const { id } = made.body.apiKey;
    const list = async () => (await call('member', 'GET', `/orgs/${org.id}/keys`)).body.keys;
    const theirs = async () => (await list()).find((k) => k.id === id);
    assert.equal((await theirs()).maker.inTeam, true);
    assert.equal(await remove('keymaker'), 204);
    await prisma.apiKey.update({ where: { id }, data: { lastUsedAt: new Date() } });
    const key = await theirs();
    assert.deepEqual(key.maker, { userId: people.keymaker.id, name: people.keymaker.email, inTeam: false });
    assert.deepEqual([key.service.name, Boolean(key.lastUsedAt)], ['api', true]);
    assert.ok(!JSON.stringify(key).includes(hashApiKey(made.body.rawKey)));
    for (const [who, want] of Object.entries({ viewer: 403, people: 403, keymaker: 404, stranger: 404, '': 401 })) {
      assert.equal(await status(who, 'GET', `/orgs/${org.id}/keys`), want, who);
    }
    await prisma.user.delete({ where: { id: people.keymaker.id } });
    assert.equal((await theirs()).maker, null);
    assert.equal(await status('member', 'POST', `/services/${service.id}/api-keys/${id}/revoke`), 200);
    assert.equal(await theirs(), undefined);
  });

  it('sees and changes nothing of the team any more', async () => {
    await person('gone');
    await join('gone', 'admin');
    assert.equal(await status('gone', 'GET', `/services/${service.id}`), 200);
    assert.equal(await remove('gone'), 204);
    for (const path of [
      `/orgs/${org.id}`, `/orgs/${org.id}/members`, `/orgs/${org.id}/invites`, `/orgs/${org.id}/roles`,
      `/projects/${project.id}`, `/projects/${project.id}/topology`, `/services/${service.id}`,
      ...['endpoints', 'findings', 'events', 'openapi', 'evidence', 'status', 'topology'].map((p) => `/inventory/${service.id}/${p}`),
    ]) assert.equal(await status('gone', 'GET', path), 404, path);
    for (const path of ['/projects', '/auth/me', '/usage/me', '/billing/me']) {
      const { text } = await call('gone', 'GET', path);
      assert.ok(!text.includes(org.id) && !text.includes(service.id), path);
    }
  });
});

describe('signing in', () => {
  // The dashboard's own form uses this answer as is: without organizations every button stays grey.
  it('answers with the same account as /me, organizations included', async () => {
    const email = `form-${run}@example.com`;
    const password = 'long-enough-1';
    const asMe = async (res) => {
      assert.ok(res.status < 300, res.text);
      const me = await call(res.cookie.split(';')[0], 'GET', '/auth/me');
      assert.deepEqual(res.body.user, me.body.user);
      assert.equal(res.body.user.orgs.length, 1);
      assert.equal(res.body.user.orgs[0].role, 'owner');
    };
    await asMe(await call(null, 'POST', '/auth/register', { email, password }));
    await asMe(await call(null, 'POST', '/auth/login', { email, password }));

    const token = crypto.randomUUID();
    await prisma.magicToken.create({
      data: { token: hashLinkToken(token), email, kind: 'link', expiresAt: new Date(Date.now() + 60_000) },
    });
    await asMe(await call(null, 'POST', '/auth/magic-token/login', { token }));
  });
});
