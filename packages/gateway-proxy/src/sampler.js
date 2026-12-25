import { createSample, createSender, observeSignIn, resolveSettings } from '@apiglimpse/shared';

export const DEFAULTS = {
  /** Max bytes buffered for JSON request/response body shaping. */
  maxBodyBytes: 64 * 1024,
};

/**
 * Takes requests in and sends them in the background, like the other Node connectors.
 * Never blocks the proxied request path.
 */
export function createSampler(options = {}) {
  const cfg = {
    ...DEFAULTS,
    ...resolveSettings(options, {
      agentUrl: process.env.API_SENSOR_AGENT_URL,
      apiKey: process.env.API_SENSOR_KEY,
      sampleRate: process.env.API_SENSOR_SAMPLE_RATE,
    }),
  };
  const { buffer, wants, add, flush, start, stop } = createSender(cfg);

  /** url: the address with its query. Only read here for the kind of sign-in, never sent. */
  function enqueue({ url, ...sampleFields }) {
    try {
      if (!wants()) return;

      add(createSample({
        ...sampleFields,
        authObserved: sampleFields.authObserved ?? observeSignIn({ headers: sampleFields.requestHeaders, url }),
      }));
    } catch {
      /* fail-open */
    }
  }

  return {
    cfg,
    enqueue,
    flush,
    start,
    stop,
    /** @internal test helper */
    _buffer: buffer,
  };
}

/**
 * Parse a Buffer as JSON when content-type looks like JSON and size is within cap.
 * Returns undefined on binary / non-JSON / oversized bodies (shape skipped).
 */
export function tryParseJsonBody(buf, contentType, maxBodyBytes) {
  if (!buf || !Buffer.isBuffer(buf) || buf.length === 0) return undefined;
  if (buf.length > maxBodyBytes) return undefined;
  const ct = String(contentType || '').toLowerCase();
  if (!ct.includes('json') && !ct.includes('javascript')) {
    const first = buf[0];
    if (first !== 0x7b /* { */ && first !== 0x5b /* [ */) return undefined;
  }
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return undefined;
  }
}
