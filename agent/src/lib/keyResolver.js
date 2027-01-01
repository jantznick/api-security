/**
 * Resolve service API keys via ingest introspect, with a short TTL cache.
 * Invalid keys are not cached as valid; brief negative cache reduces stampede.
 */

const DEFAULT_TTL_MS = 60_000;
const NEGATIVE_TTL_MS = 5_000;

export function createKeyResolver({ ingestUrl, ttlMs = DEFAULT_TTL_MS, fetchImpl = fetch }) {
  /** @type {Map<string, { expiresAt: number, value: object | null }>} */
  const cache = new Map();

  async function introspect(apiKey) {
    const url = `${ingestUrl.replace(/\/$/, '')}/v1/auth/introspect`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey,
      },
    });

    if (res.status === 401 || res.status === 403) {
      return null;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Introspect failed (${res.status}): ${text}`);
    }
    return res.json();
  }

  /** Drop expired entries — unique invalid keys must not grow the map forever. */
  function sweep() {
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (entry.expiresAt <= now) cache.delete(key);
    }
  }

  const sweepTimer = setInterval(sweep, Math.max(ttlMs, 30_000));
  if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

  /**
   * @param {string} apiKey
   * @returns {Promise<{ serviceId: string, serviceName?: string, projectId: string, projectName?: string, apiKeyId?: string, apiKey: string } | null>}
   */
  async function resolve(apiKey) {
    if (!apiKey || typeof apiKey !== 'string') return null;

    const cached = cache.get(apiKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    let identity;
    try {
      identity = await introspect(apiKey);
    } catch (err) {
      // Don't cache transport errors as invalid — allow retry
      throw err;
    }

    const serviceId = identity?.serviceId || identity?.projectId;
    if (!serviceId) {
      cache.set(apiKey, { expiresAt: Date.now() + NEGATIVE_TTL_MS, value: null });
      return null;
    }

    const value = {
      serviceId,
      serviceName: identity.serviceName || identity.projectName,
      /** @deprecated alias — Service is the inventory unit */
      projectId: serviceId,
      projectName: identity.serviceName || identity.projectName,
      apiKeyId: identity.apiKeyId,
      signInRules: identity.signInRules ?? null,
      apiKey,
    };
    cache.set(apiKey, { expiresAt: Date.now() + ttlMs, value });
    return value;
  }

  function clear() {
    cache.clear();
  }

  return { resolve, clear, sweep };
}
