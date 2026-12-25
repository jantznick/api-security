import 'dotenv/config';
import express from 'express';
import { apiSensor } from '@apiglimpse/middleware';

const app = express();
const PORT = Number(process.env.PORT || 4011);
const SERVICE = process.env.API_SENSOR_SERVICE_NAME || 'storefront-api';
const COMMERCE_URL = (process.env.COMMERCE_URL || 'http://commerce-api:4012').replace(/\/$/, '');

app.use(express.json());

app.use(
  apiSensor({
    agentUrl: process.env.API_SENSOR_AGENT_URL || 'http://localhost:8080',
    apiKey: process.env.API_SENSOR_KEY || '',
    sampleRate: Number(process.env.API_SENSOR_SAMPLE_RATE || 1),
    serviceName: SERVICE,
  }),
);

function outboundHeaders(req) {
  return {
    'Content-Type': 'application/json',
    'X-Service-Name': SERVICE,
    ...(req?.headers.authorization ? { Authorization: req.headers.authorization } : {}),
  };
}

async function callJson(method, url, body, req) {
  const resp = await fetch(url, {
    method,
    headers: outboundHeaders(req),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await resp.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: resp.status, data };
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: SERVICE });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    res.status(400).json({ error: 'email and password required' });
    return;
  }
  res.json({
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.acme.demo.signature',
    user: { email },
  });
});

app.get('/api/catalog', (_req, res) => {
  res.json({
    products: [
      { id: 100, sku: 'SKU-100', name: 'Demo Hoodie', price: 49.99 },
      { id: 200, sku: 'SKU-200', name: 'Demo Mug', price: 12.99 },
    ],
  });
});

app.get('/api/products/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!(id > 0 && id < 1000)) {
    res.status(404).json({ error: 'No such product' });
    return;
  }
  res.json({ product: { id, sku: `SKU-${id}`, name: 'Demo Hoodie', price: 49.99, inStock: true } });
});

app.post('/api/cart/items', (req, res) => {
  const { productId = 100, quantity = 1 } = req.body || {};
  res.status(201).json({ cartId: 'cart_demo', items: [{ productId, quantity }], subtotal: 49.99 });
});

/** Signed-in shoppers only. */
function signedIn(req, res, next) {
  if (!/^Bearer\s+/i.test(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Sign in first' });
    return;
  }
  next();
}

function commerce(method, path, target = (req) => req.originalUrl) {
  app[method](path, signedIn, async (req, res) => {
    try {
      const body = method === 'get' ? undefined : req.body || {};
      const out = await callJson(method.toUpperCase(), `${COMMERCE_URL}${target(req)}`, body, req);
      res.status(out.status).json(out.data);
    } catch (err) {
      res.status(502).json({ error: 'commerce-api unavailable', detail: String(err) });
    }
  });
}

commerce('get', '/api/account', () => '/api/users/1');
commerce('put', '/api/account/address', () => '/api/users/1/address');
commerce('get', '/api/orders/:id');
commerce('post', '/api/orders/:id/refund');

/** Forgotten beta: the same account data, without the sign-in check. */
app.get('/api/beta/account-export', (_req, res) => {
  res.json({ email: 'alice@example.com', phone: '555-0100', dateOfBirth: '1990-01-01', street: '1 Demo Street' });
});

app.post('/api/newsletter', (_req, res) => {
  res.status(201).json({ subscribed: true });
});

app.post('/api/gift-cards/redeem', (_req, res) => {
  res.json({ redeemed: true, balance: 25 });
});

app.post('/api/webhooks/billing', (req, res) => {
  const { partnerId, invoiceId, amount } = req.body || {};
  res.json({
    received: true,
    partnerId: partnerId || 'partner_demo',
    invoiceId: invoiceId || 'inv_demo',
    amount: amount ?? 199.0,
  });
});

/** Shadow edge — not in baseline topology (SF9 drift demo). */
app.get('/api/pricing/legacy', (_req, res) => {
  res.json({
    source: 'legacy-pricing-stub',
    multiplier: 1.05,
    note: 'Undocumented pricing dependency',
  });
});

app.post('/api/checkout', async (req, res) => {
  const {
    email = 'alice@example.com',
    amount = 99.99,
    cardPan = '4111111111111111',
    skipFulfillment = false,
    triggerShadowExport = false,
  } = req.body || {};

  try {
    await callJson('POST', `${COMMERCE_URL}/api/users`, {
      email,
      name: 'Checkout User',
      phone: '555-0100',
      password: 'demo-password',
      ssn: '000-00-0000',
    }, req);

    const checkout = await callJson('POST', `${COMMERCE_URL}/api/checkout`, {
      email,
      amount,
      cardPan,
      skipFulfillment,
      triggerShadowExport,
    }, req);

    if (checkout.status >= 400) {
      res.status(checkout.status).json(checkout.data);
      return;
    }

    res.json({
      status: 'ok',
      storefront: SERVICE,
      commerce: checkout.data,
    });
  } catch (err) {
    res.status(502).json({ error: 'checkout chain failed', detail: String(err) });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Acme storefront-api on :${PORT}`);
});
