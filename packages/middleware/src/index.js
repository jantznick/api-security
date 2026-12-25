import { createSample, createSender, observeSignIn, readJson, resolveCallerHints, resolveSettings } from '@apiglimpse/shared';
import { routeOf } from './route.js';

function isJsonContentType(res) {
  try {
    const ct = res.getHeader?.('content-type') || res.getHeader?.('Content-Type') || '';
    return /[/+]json\b/i.test(String(ct));
  } catch {
    return false;
  }
}

/**
 * Express middleware for API Glimpse.
 *
 * Needs only API_SENSOR_KEY. Without it nothing is sent and requests pass straight through.
 *
 * @param {object} [options]
 * @param {string} [options.apiKey] Default: API_SENSOR_KEY
 * @param {string} [options.agentUrl] A collector in your own network. Default: API_SENSOR_AGENT_URL, then ours
 * @param {number} [options.sampleRate] 0–1. Default: API_SENSOR_SAMPLE_RATE, then 1
 * @param {string | string[]} [options.callers] Names other services send in X-Service-Name. Default: API_SENSOR_CALLERS
 */
export function apiSensor(options = {}) {
  const cfg = resolveSettings(options, {
    agentUrl: process.env.API_SENSOR_AGENT_URL,
    apiKey: process.env.API_SENSOR_KEY,
    sampleRate: process.env.API_SENSOR_SAMPLE_RATE,
    callers: process.env.API_SENSOR_CALLERS,
  });
  if (!cfg.enabled) return (_req, _res, next) => next();
  const sender = createSender(cfg);
  sender.start();

  return function apiSensorMiddleware(req, res, next) {
    try {
      if (!sender.wants()) {
        next();
        return;
      }

      const start = Date.now();
      const originalJson = res.json.bind(res);
      const originalSend = res.send.bind(res);
      const originalEnd = res.end.bind(res);
      let responseBody;
      let responseBodyPartly = false;
      const read = (text) => {
        const json = readJson(text);
        if (json) ({ value: responseBody, partly: responseBodyPartly } = json);
      };

      res.json = (body) => {
        responseBody = body;
        return originalJson(body);
      };

      res.send = (body) => {
        if (responseBody === undefined) {
          try {
            if (typeof body === 'string') {
              read(body);
            } else if (Buffer.isBuffer(body)) {
              // comes by again in end()
            } else if (body !== undefined && typeof body !== 'function') {
              if (typeof body === 'object' && body !== null && typeof body.pipe === 'function') {
                // stream
              } else {
                responseBody = body;
              }
            }
          } catch {
            /* ignore */
          }
        }
        return originalSend(body);
      };

      res.end = function apiglimpseEnd(chunk, encoding, cb) {
        try {
          if (responseBody === undefined && chunk != null && typeof chunk !== 'function') {
            if (isJsonContentType(res)) {
              if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) read(chunk);
            }
          }
        } catch {
          /* fail-open */
        }
        return originalEnd(chunk, encoding, cb);
      };

      const requestBody = req.body && typeof req.body === 'object' ? req.body : undefined;

      res.on('finish', () => {
        try {
          const responseBodyCaptured = responseBody !== undefined;
          const caller = resolveCallerHints({
            headers: req.headers || {},
            callers: cfg.callers,
          });
          const sample = createSample({
            method: req.method,
            route: routeOf(req),
            path: req.originalUrl || req.url,
            statusCode: res.statusCode,
            latencyMs: Date.now() - start,
            requestHeaders: req.headers || {},
            responseHeaders: res.getHeaders?.() || {},
            requestBody,
            responseBody,
            responseBodyCaptured,
            responseBodyPartly,
            caller,
            authObserved: observeSignIn({ headers: req.headers, url: req.originalUrl || req.url, user: req.user }),
          });
          sender.add(sample);
        } catch {
          /* fail-open */
        }
      });
    } catch {
      /* fail-open */
    }

    next();
  };
}

export default apiSensor;
