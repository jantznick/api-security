#!/usr/bin/env node
/**
 * Steady, gentle traffic for a dashboard that should look alive: one short made-up visit at a
 * time, for months. For a single run on demand use traffic.mjs.
 *
 *   WEB_URL, STOREFRONT_URL, COMMERCE_URL, FULFILLMENT_URL, LEDGER_URL
 *   LIVE_PAUSE_MS   20000   average wait between visits
 *   LIVE_SINCE      ISO date the demo started; RELEASES below appear that long after it, so the
 *                   dashboard keeps getting news. Unset: everything is on from the start.
 *
 * Only ids that the collector folds into {id} vary, so the inventory has a fixed size.
 */
const at = (name, port) => (process.env[name] || `http://localhost:${port}`).replace(/\/$/, '');
const WEB = at('WEB_URL', 4010);
const STOREFRONT = at('STOREFRONT_URL', 4011);
const COMMERCE = at('COMMERCE_URL', 4012);
const FULFILLMENT = at('FULFILLMENT_URL', 4013);
const LEDGER = at('LEDGER_URL', 4014);
const PAUSE_MS = Math.max(1000, Number(process.env.LIVE_PAUSE_MS) || 20_000);
const SINCE = process.env.LIVE_SINCE ? Date.parse(process.env.LIVE_SINCE) : 0;
if (Number.isNaN(SINCE)) throw new Error('LIVE_SINCE is not a date');

const HOUR = 3_600_000;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const number = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const PEOPLE = ['alice', 'bob', 'carol', 'dave', 'erin'].map((n) => `${n}@example.com`);
const TOKEN = 'Bearer eyJhbGciOiJIUzI1NiJ9.demo.signature';

const totals = { ok: 0, refused: 0, failed: 0 };

async function send(method, url, { as, token, body } = {}) {
  try {
    const resp = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(as ? { 'X-Service-Name': as } : { 'User-Agent': 'Mozilla/5.0 (made-up shopper)' }),
        ...(token ? { Authorization: TOKEN } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    await resp.arrayBuffer();
    if (resp.status >= 500) totals.failed += 1;
    else if (resp.status >= 400) totals.refused += 1;
    else totals.ok += 1;
  } catch {
    totals.failed += 1;
  }
}

const checkout = (extra) => ({
  email: pick(PEOPLE),
  amount: number(1200, 19900) / 100,
  cardPan: '4111111111111111',
  ...extra,
});

/** [how often, visit] */
const VISITS = [
  [8, async () => {
    await send('GET', `${WEB}/`);
    await send('GET', `${WEB}/api/catalog`);
    await send('GET', `${WEB}/products/${number(100, 180)}`);
    await send('GET', `${WEB}/api/products/${number(100, 180)}`);
  }],
  [4, async () => {
    await send('POST', `${WEB}/api/auth/login`, { body: { email: pick(PEOPLE), password: 'demo-password' } });
    await send('POST', `${WEB}/api/cart/items`, { token: true, body: { productId: number(100, 180), quantity: 1 } });
    await send('POST', `${WEB}/api/checkout`, { token: true, body: checkout() });
    await send('GET', `${WEB}/api/orders/${number(1000, 9999)}`, { token: true });
  }],
  [5, async () => {
    const mobile = { as: 'mobile-app', token: true };
    await send('GET', `${STOREFRONT}/api/catalog`, { as: 'mobile-app' });
    await send('GET', `${STOREFRONT}/api/products/${number(100, 180)}`, { as: 'mobile-app' });
    await send('GET', `${STOREFRONT}/api/account`, mobile);
    await send('GET', `${STOREFRONT}/api/orders/${number(1000, 9999)}`, mobile);
  }],
  [1, () => send('PUT', `${STOREFRONT}/api/account/address`, {
    as: 'mobile-app', token: true, body: { street: '1 Demo Street', city: 'Demoville', postalCode: '00000' },
  })],
  [1, () => send('POST', `${STOREFRONT}/api/orders/${number(1000, 9999)}/refund`, {
    as: 'mobile-app', token: true, body: { reason: 'wrong size', amount: 49.99 },
  })],
  [2, () => send('POST', `${STOREFRONT}/api/webhooks/billing`, {
    as: 'partner-billing', body: { partnerId: 'partner_demo', invoiceId: `inv_${number(1000, 9999)}`, amount: 199 },
  })],
  // Ordinary mistakes: signed out, or a product that is gone.
  [1, () => send('GET', `${STOREFRONT}/api/account`, { as: 'mobile-app' })],
  [1, () => send('GET', `${WEB}/api/products/${number(1000, 1999)}`)],
];

/** [hours after LIVE_SINCE, how often, visit]: things a team would want to hear about. */
const RELEASES = [
  [1, 0.5, () => send('GET', `${STOREFRONT}/api/pricing/legacy`, { as: 'web-storefront' })],
  [2, 0.3, () => send('POST', `${STOREFRONT}/api/checkout`, {
    as: 'mobile-app', token: true, body: checkout({ triggerShadowExport: true }),
  })],
  [4, 0.4, () => send('GET', `${LEDGER}/api/ledger/payouts`, { as: 'reporting-job' })],
  [12, 0.6, () => send('POST', `${STOREFRONT}/api/newsletter`, { as: 'web-storefront', body: { email: pick(PEOPLE) } })],
  [24, 0.3, () => send('GET', `${STOREFRONT}/api/beta/account-export`, { as: 'mobile-app' })],
  // Was always called with a sign-in; this job forgets it.
  [48, 0.1, () => send('GET', `${COMMERCE}/api/users/1`, { as: 'storefront-api' })],
  [72, 0.5, () => send('POST', `${STOREFRONT}/api/gift-cards/redeem`, {
    as: 'mobile-app', token: true, body: { giftCardSecret: 'demo-0000', email: pick(PEOPLE) },
  })],
  [120, 0.5, () => send('POST', `${FULFILLMENT}/api/shipments/${number(1000, 9999)}/scans`, {
    as: 'fulfillment-handheld', body: { depot: 'Demo depot', driverPhone: '555-0101' },
  })],
  [168, 0.3, () => send('GET', `${LEDGER}/api/ledger/accounts/${number(100, 199)}/balance`, { as: 'reporting-job' })],
];

function nextVisit(now) {
  const open = [
    ...VISITS,
    ...RELEASES.filter(([hours]) => now >= SINCE + hours * HOUR).map(([, often, visit]) => [often, visit]),
  ];
  let left = Math.random() * open.reduce((sum, [often]) => sum + often, 0);
  return (open.find(([often]) => (left -= often) < 0) || open[0])[1];
}

console.log(`Acme live traffic: one visit about every ${PAUSE_MS / 1000}s`);
setInterval(() => console.log(new Date().toISOString(), JSON.stringify(totals)), HOUR).unref();
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));

for (;;) {
  await nextVisit(Date.now())();
  await new Promise((done) => setTimeout(done, PAUSE_MS * (0.5 + Math.random())));
}
