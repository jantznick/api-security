/**
 * Small in-memory fixed-window rate limiter (one process; fine for a single core instance).
 * For several core instances behind a load balancer, move this to Postgres or Redis.
 */

export function createLimiter({ windowMs, max }) {
  const hits = new Map();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  if (typeof sweep.unref === 'function') sweep.unref();

  return {
    /** Count one hit for key; returns { ok, retryAfterSec }. */
    hit(key) {
      const now = Date.now();
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) {
        return { ok: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
      }
      return { ok: true, retryAfterSec: 0 };
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

const disabled = () => process.env.AUTH_RATE_LIMIT === 'off';

/**
 * Express middleware: limit by client IP (and by body email when present).
 * Needs `trust proxy` set correctly so req.ip is the real client behind the proxy.
 */
export function rateLimit({ name, windowMs, max, byEmail = false }) {
  const limiter = createLimiter({ windowMs, max });
  return (req, res, next) => {
    if (disabled()) return next();
    const keys = [`ip:${req.ip}`];
    if (byEmail && typeof req.body?.email === 'string') {
      keys.push(`email:${req.body.email.trim().toLowerCase()}`);
    }
    for (const key of keys) {
      const r = limiter.hit(key);
      if (!r.ok) {
        res.set('Retry-After', String(r.retryAfterSec));
        res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
        console.warn(`[rate-limit] ${name} blocked ${key.startsWith('ip:') ? key : 'email'}`);
        return;
      }
    }
    next();
  };
}
