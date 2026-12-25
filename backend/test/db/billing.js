/**
 * Checkout, the customer portal and webhooks, through the real routes and a real (throwaway)
 * database. Stripe is its own stand-in, stripe-mock, on STRIPE_MOCK_PORT (12111): it rejects calls
 * its current API doesn't know. No Stripe account is used.
 * Run: DATABASE_URL=... npm run test:billing   (after prisma migrate deploy)
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import Stripe from 'stripe';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is needed (an empty test database)');
const secret = 'whsec_test';
Object.assign(process.env, {
  SESSION_SECRET: 'test-only',
  NODE_ENV: 'test',
  STRIPE_SECRET_KEY: 'sk_test_123',
  STRIPE_WEBHOOK_SECRET: secret,
  STRIPE_PRICE_PRO: 'price_123',
  STRIPE_MOCK_PORT: process.env.STRIPE_MOCK_PORT || '12111',
});

const { default: app } = await import('../../server.js');
const { default: prisma } = await import('../../lib/prisma.js');
const { ensurePersonalOrg } = await import('../../lib/orgs.js');
const { sign } = createRequire(createRequire(import.meta.url).resolve('express-session'))('cookie-signature');

let server;
let base;
let user;
let cookie;

const post = async (path, body = {}) => {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': 'csrf' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

/** What Stripe would send, signed as Stripe signs it (or with another secret). */
const webhook = async (type, object, signedWith = secret) => {
  const payload = JSON.stringify({
    id: 'evt_1', object: 'event', api_version: '2024-06-20', type, data: { object },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: signedWith });
  const res = await fetch(`${base}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': signature },
    body: payload,
  });
  return res.status;
};
const subscription = (status) => ({
  id: 'sub_1', object: 'subscription', status, customer: 'cus_1', metadata: { userId: user.id, planSlug: 'pro' },
});
const plan = async () => {
  const u = await prisma.user.findUnique({ where: { id: user.id } });
  return [u.planSlug, u.stripeSubscriptionId];
};

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/billing`;
  user = await prisma.user.create({
    data: { email: `billing-${crypto.randomUUID()}@example.com`, emailVerifiedAt: new Date() },
  });
  await ensurePersonalOrg(user);
  const sid = crypto.randomUUID();
  const sess = { cookie: { originalMaxAge: 3_600_000 }, userId: user.id, csrfToken: 'csrf' };
  await prisma.$executeRaw`INSERT INTO "session" (sid, sess, expire)
    VALUES (${sid}, ${JSON.stringify(sess)}::json, now() + interval '1 hour')`;
  cookie = `connect.sid=s:${sign(sid, 'test-only')}`;
});

after(async () => {
  server?.closeAllConnections();
  server?.close();
  await prisma.$disconnect();
  setImmediate(() => process.exit()); // the session store keeps its own pool open
});

describe('billing', () => {
  it('the portal needs a customer first', async () => {
    assert.equal((await post('/portal')).status, 400);
  });

  it('checkout makes a Stripe customer and a session, then the portal opens', async () => {
    const checkout = await post('/checkout', { planSlug: 'pro' });
    assert.equal(checkout.status, 200);
    assert.match(checkout.body.sessionId, /^cs_/);
    const { stripeCustomerId } = await prisma.user.findUnique({ where: { id: user.id } });
    assert.match(stripeCustomerId, /^cus_/);
    const portal = await post('/portal');
    assert.equal(portal.status, 200);
    assert.match(portal.body.url, /^https:/);
  });

  it('a webhook that is not signed by Stripe changes nothing', async () => {
    assert.equal(await webhook('customer.subscription.created', subscription('active'), 'whsec_other'), 400);
    assert.deepEqual(await plan(), ['free', null]);
  });

  it('paying gives Pro, cancelling gives Free', async () => {
    const session = {
      id: 'cs_1', object: 'checkout.session', client_reference_id: user.id, customer: `cus_${user.id}`,
      subscription: 'sub_1', metadata: { userId: user.id, planSlug: 'pro' },
    };
    assert.equal(await webhook('checkout.session.completed', session), 200);
    assert.deepEqual(await plan(), ['pro', 'sub_1']);
    assert.equal(await webhook('customer.subscription.updated', subscription('active')), 200);
    assert.deepEqual(await plan(), ['pro', 'sub_1']);
    assert.equal(await webhook('customer.subscription.deleted', subscription('canceled')), 200);
    assert.deepEqual(await plan(), ['free', null]);
  });
});
