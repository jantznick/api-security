/**
 * How many messages someone may send (per key / IP). Up to `maxRequests` at once; after that one more
 * comes free every windowMs / maxRequests, so a busy app waits a moment and not a whole minute.
 */
export function createRateLimiter({ windowMs = 60_000, maxRequests = 120, now = Date.now } = {}) {
  const msEach = windowMs / maxRequests;
  /** @type {Map<string, number>} per key: when all of it is free again */
  const fullAt = new Map();

  /** @returns {number} 0 when it is fine, otherwise the seconds to wait */
  function check(key) {
    const at = now();
    const full = Math.max(fullAt.get(key) || 0, at) + msEach;
    if (full - at > windowMs) return Math.ceil((full - at - windowMs) / 1000) || 1;
    fullAt.set(key, full);
    return 0;
  }

  function sweep() {
    const at = now();
    for (const [key, full] of fullAt) if (full <= at) fullAt.delete(key);
  }
  setInterval(sweep, Math.max(windowMs, 30_000)).unref?.();

  return { check };
}
