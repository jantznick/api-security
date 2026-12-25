import { createSample, createSender, observeSignIn, readJson, resolveCallerHints, resolveSettings, routeTemplate } from '@apiglimpse/shared';

const kSkip = Symbol('apiglimpse.skip');
const kStart = Symbol('apiglimpse.start');
const kResponseBody = Symbol('apiglimpse.responseBody');

function isJsonContentType(contentType) {
  return /[/+]json\b/i.test(String(contentType || ''));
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
    callers: process.env.API_SENSOR_CALLERS,
  });
  if (!cfg.enabled) return async () => {};
  const sender = createSender(cfg);
  sender.start();

  /** @returns {{ value: unknown, partly: boolean } | undefined} */
  function readPayload(payload, contentType) {
    if (typeof payload === 'string') return readJson(payload);
    // Bytes can be anything; a stream belongs to the app.
    if (Buffer.isBuffer(payload)) return isJsonContentType(contentType) ? readJson(payload) : undefined;
    if (!payload || typeof payload !== 'object' || typeof payload.pipe === 'function') return undefined;
    return { value: payload, partly: false };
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
          request[kResponseBody] = readPayload(payload, ct);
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

        // Nothing: an empty 204, a stream, a file.
        const read = request[kResponseBody];

        const sample = createSample({
          method: request.method,
          route: request.routeOptions?.url ? routeTemplate(request.routeOptions.url) : null,
          path: request.url,
          statusCode: reply.statusCode,
          latencyMs: Date.now() - (request[kStart] || Date.now()),
          requestHeaders: request.headers || {},
          responseHeaders: reply.getHeaders?.() || {},
          requestBody,
          responseBody: read?.value,
          responseBodyCaptured: read !== undefined,
          responseBodyPartly: read?.partly,
          caller: resolveCallerHints({
            headers: request.headers || {},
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
