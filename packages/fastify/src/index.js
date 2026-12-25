import { createSample, createSender, observeSignIn, resolveCallerHints, resolveSettings, routeTemplate } from '@apiglimpse/shared';

/** Max bytes we will attempt to parse from onSend string/Buffer payloads. */
const MAX_RESPONSE_CAPTURE_BYTES = 64 * 1024;

const kSkip = Symbol('apiglimpse.skip');
const kStart = Symbol('apiglimpse.start');
const kResponseBody = Symbol('apiglimpse.responseBody');

function isJsonContentType(contentType) {
  return String(contentType || '')
    .toLowerCase()
    .includes('application/json');
}

/**
 * Fastify plugin for API Glimpse: captures request/response metadata,
 * redacts secrets, buffers, and flushes async batches to the collector.
 *
 * Never awaits the collector on the request path. Errors are swallowed
 * so sampling stays off the critical path.
 *
 * @param {object} options
 * @param {string} [options.apiKey] Default: API_SENSOR_KEY
 * @param {string} [options.agentUrl] A collector in your own network. Default: API_SENSOR_AGENT_URL, then ours
 * @param {number} [options.sampleRate] 0–1
 * @returns {import('fastify').FastifyPluginAsync}
 */
export function apiSensor(options = {}) {
  const cfg = resolveSettings(options, {
    agentUrl: process.env.API_SENSOR_AGENT_URL,
    apiKey: process.env.API_SENSOR_KEY,
    sampleRate: process.env.API_SENSOR_SAMPLE_RATE,
    serviceName: process.env.API_SENSOR_SERVICE_NAME,
    callers: process.env.API_SENSOR_CALLERS,
  });
  if (!cfg.enabled) return async () => {};
  const sender = createSender(cfg);
  sender.start();

  function parseResponsePayload(payload, contentType) {
    if (payload === undefined || payload === null) return undefined;
    try {
      if (typeof payload === 'string') {
        if (!payload || Buffer.byteLength(payload, 'utf8') > MAX_RESPONSE_CAPTURE_BYTES) {
          return undefined;
        }
        try {
          const parsed = JSON.parse(payload);
          // JSON null is not a useful response shape for inventory
          return parsed === null ? undefined : parsed;
        } catch {
          return undefined;
        }
      }
      if (Buffer.isBuffer(payload)) {
        // Only attempt Buffer JSON when Content-Type is JSON; skip binary.
        if (!isJsonContentType(contentType)) return undefined;
        if (payload.length > MAX_RESPONSE_CAPTURE_BYTES) return undefined;
        try {
          return JSON.parse(payload.toString('utf8'));
        } catch {
          return undefined;
        }
      }
      if (typeof payload === 'object') {
        // Skip streams / readable-like payloads
        if (typeof payload.pipe === 'function') return undefined;
        return payload;
      }
    } catch {
      /* ignore */
    }
    return undefined;
  }

  async function apiSensorPlugin(fastify) {
    fastify.addHook('onRequest', async (request) => {
      try {
        if (!sender.wants()) {
          request[kSkip] = true;
          return;
        }
        request[kStart] = Date.now();
      } catch {
        request[kSkip] = true;
      }
    });

    fastify.addHook('onSend', async (request, reply, payload) => {
      try {
        if (request[kSkip]) return payload;
        if (request[kResponseBody] === undefined) {
          const ct =
            reply.getHeader?.('content-type') ||
            reply.getHeader?.('Content-Type') ||
            '';
          request[kResponseBody] = parseResponsePayload(payload, ct);
        }
      } catch {
        /* fail-open */
      }
      return payload;
    });

    fastify.addHook('onResponse', async (request, reply) => {
      try {
        if (request[kSkip]) return;

        const requestBody =
          request.body && typeof request.body === 'object' ? request.body : undefined;

        const rawResponseBody = request[kResponseBody];
        // null / undefined → no JSON shape (empty 204, Fastify null payload, etc.)
        const responseBodyCaptured = rawResponseBody !== undefined && rawResponseBody !== null;
        const responseBody = responseBodyCaptured ? rawResponseBody : undefined;

        const sample = createSample({
          method: request.method,
          route: request.routeOptions?.url ? routeTemplate(request.routeOptions.url) : null,
          path: request.url,
          statusCode: reply.statusCode,
          latencyMs: Date.now() - (request[kStart] || Date.now()),
          requestHeaders: request.headers || {},
          responseHeaders: reply.getHeaders?.() || {},
          requestBody,
          responseBody,
          responseBodyCaptured,
          caller: resolveCallerHints({
            headers: request.headers || {},
            serviceName: cfg.serviceName || null,
            callers: cfg.callers,
          }),
          authObserved: observeSignIn({ headers: request.headers, url: request.originalUrl || request.url, user: request.user }),
        });
        sender.add(sample);
      } catch {
        /* fail-open: never break the app */
      }
    });
  }

  // Encapsulation-friendly Fastify plugin metadata (same role as fastify-plugin)
  apiSensorPlugin[Symbol.for('skip-override')] = true;
  apiSensorPlugin[Symbol.for('fastify.display-name')] = '@apiglimpse/fastify';

  return apiSensorPlugin;
}

export default apiSensor;
