import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { Pool } from 'pg';
import cookieParser from 'cookie-parser';

import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import topologyRoutes from './routes/topology.js';
import serviceRoutes from './routes/services.js';
import inventoryRoutes from './routes/inventory.js';
import adminRoutes from './routes/admin.js';
import billingRoutes, { stripeWebhookHandler } from './routes/billing.js';
import usageRoutes from './routes/usage.js';
import orgRoutes from './routes/orgs.js';
import inviteRoutes from './routes/invites.js';
import companyRoutes from './routes/company.js';
import funnelRoutes from './routes/funnel.js';
import alertRoutes from './routes/alerts.js';
import { startAlerts } from './lib/alerts.js';
import { ensureDefaultPlans } from './lib/plans.js';
import { linkMessages } from './lib/crm.js';
import { csrfProtection } from './lib/csrf.js';
import { rateLimit } from './lib/rateLimit.js';

const app = express();
const PORT = process.env.PORT || 3001;
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');

if (isProduction) {
  // Number of proxies in front (Caddy/Render/LB = 1). Needed for real client IPs in rate limits.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));
}

const sessionSecret = process.env.SESSION_SECRET || '';
if (isProduction && (sessionSecret.length < 32 || /change|dev-secret/i.test(sessionSecret))) {
  console.error('SESSION_SECRET must be set to a long random value (32+ characters) in production.');
  process.exit(1);
}

app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cross-Origin-Resource-Policy', 'same-site');
  next();
});

function resolveCorsOrigins() {
  const fromList = (process.env.FRONTEND_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromList.length) return fromList;

  const singles = [
    process.env.FRONTEND_URL,
    process.env.MARKETING_URL,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  if (singles.length) return [...new Set(singles)];

  // Local defaults: app (:5173) + marketing (:5174)
  return ['http://localhost:5173', 'http://localhost:5174'];
}

const corsOrigins = resolveCorsOrigins();

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (no Origin) and configured frontends
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  }),
);

// Stripe webhooks need the raw body for signature verification — mount BEFORE json parser.
app.post(
  '/api/billing/webhook',
  express.raw({ type: 'application/json' }),
  stripeWebhookHandler,
);

app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '1mb' }));
// Express 5 leaves req.body undefined when there is no JSON body; routes expect an object.
app.use((req, _res, next) => {
  if (req.body === undefined) req.body = {};
  next();
});
app.use(cookieParser());

// Ceiling per client IP for the whole API; sign-in and sign-up have tighter limits of their own.
app.use(
  '/api',
  rateLimit({ name: 'api', windowMs: 60_000, max: Number(process.env.API_RATE_LIMIT_MAX || 600) }),
);

const PgSession = connectPgSimple(session);
// Separate from Prisma's pool (sessions via connect-pg-simple). Keep tiny at idle.
const pgPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX || 2),
  idleTimeoutMillis: Number(process.env.PG_POOL_IDLE_MS || 10_000),
});

const cookieDomain = process.env.COOKIE_DOMAIN || undefined;

app.use(
  session({
    store: new PgSession({
      pool: pgPool,
      tableName: 'session',
      createTableIfMissing: false,
    }),
    secret: sessionSecret || 'dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    name: 'connect.sid',
    cookie: {
      secure: isProduction,
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      sameSite: isProduction ? 'none' : 'lax',
      domain: cookieDomain,
      path: '/',
    },
    proxy: isProduction,
  }),
);

app.use(csrfProtection(corsOrigins));

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/projects', topologyRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/usage', usageRoutes);
app.use('/api/orgs', orgRoutes);
app.use('/api/invites', inviteRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/funnel', funnelRoutes);
app.use('/api/alerts', alertRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'core', date: new Date().toISOString() });
});

export function onCoreStart() {
  startAlerts();
  ensureDefaultPlans().catch((err) => {
    console.warn('ensureDefaultPlans on boot failed:', err.message);
  });
  linkMessages().catch((err) => {
    console.warn('linkMessages on boot failed:', err.message);
  });
}

/** Listen only when run directly; server/index.js mounts this app in the single-service build. */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Core API running on port ${PORT}`);
    onCoreStart();
  });
}

export default app;
