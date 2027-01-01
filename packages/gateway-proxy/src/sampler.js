import { MAX_JSON_BYTES, createSample, createSender, readJson, resolveSettings } from '@apiglimpse/shared';

export const DEFAULTS = {
  /** Max bytes buffered for JSON request/response body shaping. */
  maxBodyBytes: MAX_JSON_BYTES,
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
      if (!wants()) return undefined;

      const sample = createSample(sampleFields);
      return add(sample, sampleFields.authObserved ? undefined : { headers: sampleFields.requestHeaders, url });
    } catch {
      /* fail-open */
    }
    return undefined;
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
 * Read a Buffer as JSON when the content type or the first byte says so.
 * @param {boolean} [more] the body was longer than this
 * @returns {{ value: unknown, partly: boolean } | undefined}
 */
export function tryParseJsonBody(buf, contentType, more = false) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return undefined;
  const says = /json|javascript/i.test(String(contentType || ''));
  if (!says && buf[0] !== 0x7b /* { */ && buf[0] !== 0x5b /* [ */) return undefined;
  return readJson(buf, more);
}
