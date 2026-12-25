import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { validateEnvelope } from '@apiglimpse/shared';
import { InventoryAggregator } from './pipeline/aggregate.js';
import { splitDelta, upsertInventory } from './lib/ingestClient.js';
import { createKeyResolver } from './lib/keyResolver.js';
import { createRateLimiter } from './lib/rateLimit.js';

const PORT = Number(process.env.PORT || 8080);
const INGEST_URL = process.env.INGEST_URL || 'http://localhost:3002';
const DEBUG_BUFFER = process.env.AGENT_DEBUG_BUFFER === 'true';
const FLUSH_MS = Number(process.env.AGENT_FLUSH_MS || 2000);
const RATE_WINDOW_MS = Number(process.env.AGENT_RATE_LIMIT_WINDOW_MS || 60_000);
const RATE_MAX = Number(process.env.AGENT_RATE_LIMIT_MAX || 120);

const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));
}

// Per client IP, before the body is read or a key is looked up, so made-up keys stay cheap.
const ipLimiter = createRateLimiter({
  windowMs: RATE_WINDOW_MS,
  maxRequests: Number(process.env.AGENT_IP_RATE_LIMIT_MAX || 1200),
});
app.use('/v1', (req, res, next) => {
  if (ipLimiter.allow(req.ip)) return next();
  res.status(429).json({ error: 'Rate limit exceeded' });
});

app.use(express.json({ limit: '2mb' }));

const keyResolver = createKeyResolver({ ingestUrl: INGEST_URL });
const rateLimiter = createRateLimiter({
  windowMs: RATE_WINDOW_MS,
  maxRequests: RATE_MAX,
});

/**
 * Per-serviceId aggregator buckets. Each stores the API key used for flush.
 * @type {Map<string, { aggregator: InventoryAggregator, apiKey: string }>}
 */
const buckets = new Map();
const debugRing = [];
const DEBUG_MAX = 50;
let flushTimer = null;

function getBucket(serviceId, apiKey) {
  let bucket = buckets.get(serviceId);
  if (!bucket) {
    bucket = { aggregator: new InventoryAggregator(), apiKey };
    buckets.set(serviceId, bucket);
  } else {
    bucket.apiKey = apiKey;
  }
  return bucket;
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    await flushToIngest();
  }, FLUSH_MS);
  if (typeof flushTimer.unref === 'function') flushTimer.unref();
}

/** Drop buckets with nothing pending so the Map cannot retain idle tenants forever. */
function dropBucketIfIdle(serviceId, bucket) {
  if (bucket.aggregator.isEmpty && buckets.get(serviceId) === bucket) {
    buckets.delete(serviceId);
  }
}

/** Nothing gets lost while ingest is away, but it is asked less and less often: up to once a minute. */
function waitAfterFailure(bucket) {
  bucket.failures = (bucket.failures || 0) + 1;
  bucket.retryAt = Date.now() + Math.min(FLUSH_MS * 2 ** bucket.failures, 60_000);
}

async function flushBucket(serviceId, bucket) {
  const { aggregator, apiKey } = bucket;
  if (aggregator.dropped) {
    console.warn(`[agent] No room for ${aggregator.dropped} sample(s) of ${serviceId}: too many endpoints are waiting`);
    aggregator.dropped = 0;
  }
  const parts = splitDelta(aggregator.drain());
  while (parts.length) {
    try {
      const result = await upsertInventory({ ingestUrl: INGEST_URL, apiKey, ...parts[0] });
      const { endpoints = [], edges = [] } = parts[0];
      console.log(
        `[agent] Upserted ${endpoints.length} endpoint delta(s), ${edges.length} edge(s) for ${serviceId}`,
        result?.upserted ?? '',
      );
      bucket.failures = 0;
      bucket.retryAt = 0;
    } catch (err) {
      console.error(`[agent] Ingest flush error (${serviceId}):`, err.message);
      if (!err.refused) {
        for (const part of parts) aggregator.requeue(part);
        waitAfterFailure(bucket);
        scheduleFlush();
        return;
      }
    }
    parts.shift();
  }
  dropBucketIfIdle(serviceId, bucket);
}

/** @param {{ final?: boolean }} [options] final: the last chance before the process stops */
export async function flushToIngest({ final = false } = {}) {
  for (const [serviceId, bucket] of [...buckets.entries()]) {
    if (final || Date.now() >= (bucket.retryAt || 0)) await flushBucket(serviceId, bucket);
    else scheduleFlush();
  }
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'agent', time: new Date().toISOString() });
});

/**
 * Proxy protect policy from ingest (API-key auth). Connectors poll ~every 15m.
 */
app.get('/v1/policy', async (req, res) => {
  const headerKey = req.headers['x-api-key'];
  const apiKey = typeof headerKey === 'string' ? headerKey : '';
  if (!apiKey) {
    res.status(401).json({ error: 'Missing API key' });
    return;
  }
  try {
    const url = `${INGEST_URL.replace(/\/$/, '')}/v1/auth/policy`;
    const upstream = await fetch(url, {
      method: 'GET',
      headers: { 'X-API-Key': apiKey },
    });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader('Content-Type', 'application/json');
    res.send(text || '{}');
  } catch (err) {
    console.error('[agent] Policy proxy error:', err.message);
    res.status(503).json({ error: 'Policy service unavailable' });
  }
});

/**
 * Accept a batch of samples.
 * Auth + rate limit before 202; process async into per-service aggregators.
 */
app.post('/v1/samples', async (req, res) => {
  const headerKey = req.headers['x-api-key'];
  const apiKey =
    (typeof headerKey === 'string' && headerKey) ||
    (typeof req.body?.apiKey === 'string' && req.body.apiKey) ||
    '';

  if (!apiKey) {
    res.status(401).json({ error: 'Missing API key' });
    return;
  }

  let identity;
  try {
    identity = await keyResolver.resolve(apiKey);
  } catch (err) {
    console.error('[agent] Introspect transport error:', err.message);
    res.status(503).json({ error: 'Auth service unavailable' });
    return;
  }

  if (!identity) {
    res.status(401).json({ error: 'Invalid API key' });
    return;
  }

  if (!rateLimiter.allow(apiKey)) {
    res.status(429).json({ error: 'Rate limit exceeded' });
    return;
  }

  const check = validateEnvelope(req.body);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  const serviceId = identity.serviceId;
  res.status(202).json({ accepted: req.body.samples.length });

  setImmediate(() => {
    try {
      const bucket = getBucket(serviceId, apiKey);
      for (const sample of req.body.samples) {
        bucket.aggregator.ingestSample(sample);
        if (DEBUG_BUFFER) {
          debugRing.push({
            at: new Date().toISOString(),
            serviceId,
            method: sample.method,
            path: sample.path,
          });
          if (debugRing.length > DEBUG_MAX) debugRing.shift();
        }
      }
      scheduleFlush();
    } catch (err) {
      console.error('[agent] Process error:', err);
    }
  });
});

if (DEBUG_BUFFER) {
  app.get('/debug/ring', (_req, res) => {
    res.json({ samples: debugRing });
  });
}

/** Listen only when run directly; server/index.js mounts this app in the single-service build. */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[agent] Listening on :${PORT}`);
    console.log(`[agent] Ingest URL: ${INGEST_URL}`);
    console.log(`[agent] Debug buffer: ${DEBUG_BUFFER}`);
    console.log(`[agent] Rate limit: ${RATE_MAX}/${RATE_WINDOW_MS}ms`);
  });
}

export default app;
