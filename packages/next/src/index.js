import { cleanPath, createSample, createSender, observeSignIn, resolveCallerHints, resolveSettings } from '@apiglimpse/shared';

const DEFAULTS = {
  /**
   * When true (default), clone the Request and attempt JSON body capture for
   * sampling without consuming the handler's body stream.
   * Set false if you prefer metadata-only or handle body yourself.
   */
  captureRequestBody: true,
  /**
   * When true (default), clone the Response and attempt JSON body capture.
   * Streaming / oversized / non-JSON responses are skipped (fail-open).
   */
  captureResponseBody: true,
};

/** Max bytes we will attempt to parse from a cloned JSON body. */
const MAX_BODY_CAPTURE_BYTES = 64 * 1024;

function utf8ByteLength(text) {
  try {
    if (typeof Buffer !== 'undefined' && typeof Buffer.byteLength === 'function') {
      return Buffer.byteLength(text, 'utf8');
    }
  } catch {
    /* fall through */
  }
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return String(text || '').length;
  }
}

/** Hosts that stop the app right after the answer, such as Vercel, wait for the work they are told about. */
const HOST_CONTEXTS = [Symbol.for('@next/request-context'), Symbol.for('@vercel/request-context')];

/** @returns {((task: Promise<unknown>) => void) | undefined} undefined on a host that keeps running */
function hostWaitUntil() {
  for (const name of HOST_CONTEXTS) {
    try {
      const context = globalThis[name]?.get?.();
      if (typeof context?.waitUntil === 'function') return (task) => context.waitUntil(task);
    } catch {
      /* not this one */
    }
  }
  return undefined;
}

/** redirect() and notFound() of Next.js throw too. Those are answers, not errors. */
function statusOfThrown(error) {
  const digest = String(error?.digest || '');
  if (digest.startsWith('NEXT_NOT_FOUND')) return 404;
  const status = Number(/^NEXT_(?:REDIRECT;.*|HTTP_ERROR_FALLBACK);(\d{3})\b/.exec(digest)?.[1]);
  return status >= 300 && status < 500 ? status : 500;
}

function isJsonContentType(contentType) {
  return String(contentType || '')
    .toLowerCase()
    .includes('application/json');
}

function headersToObject(headers) {
  const out = {};
  if (!headers) return out;
  try {
    if (typeof headers.forEach === 'function') {
      headers.forEach((value, key) => {
        out[String(key).toLowerCase()] = value;
      });
      return out;
    }
    if (typeof headers === 'object') {
      for (const [key, value] of Object.entries(headers)) {
        if (value == null) continue;
        out[String(key).toLowerCase()] = Array.isArray(value)
          ? value.join(', ')
          : String(value);
      }
    }
  } catch {
    /* fail-open */
  }
  return out;
}

function contentLengthBytes(headers) {
  try {
    const raw =
      (typeof headers?.get === 'function'
        ? headers.get('content-length')
        : null) ||
      headers?.['content-length'] ||
      headers?.['Content-Length'];
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** "/api/(shop)/shops/[shop]" -> "/api/shops/{shop}" */
const templateOf = (folder) =>
  `/${folder
    .split(/[\\/]/)
    .filter((part) => part && !/^\(.*\)$/.test(part)) // (group) is not part of the address
    .map((part) => part.replace(/^\[\[?\.\.\..*$/, '{rest}').replace(/^\[(.+)\]$/, '{$1}'))
    .join('/')}`;

const onNode = () => process.env.NEXT_RUNTIME !== 'edge' && typeof process.versions?.node === 'string';

/** What Next.js keeps about the request it is working on, the route included. Not a promised API: may be missing. */
let ownStorage;
async function loadStorage() {
  const name = Object.getOwnPropertySymbols(globalThis).find((s) => s.description?.startsWith('@next/work-async-storage'));
  if (name) return globalThis[name];
  if (!onNode()) return undefined;
  // Not for the bundler: it must be the very module Next.js itself uses, or nothing.
  const next = 'next/dist/server/app-render/work-async-storage.external.js';
  return (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ next)).workAsyncStorage;
}

/** @returns {Promise<string | undefined>} the route Next.js chose for this request */
async function routeOfRequest() {
  try {
    ownStorage ??= loadStorage().catch(() => undefined);
    const route = (await ownStorage)?.getStore?.()?.route;
    return typeof route === 'string' && route.startsWith('/') ? templateOf(route) : undefined;
  } catch {
    return undefined;
  }
}

/** The routes of the built app, as Next.js writes them down. Only read on a server with files. */
let ownRoutes;
async function loadRoutes() {
  if (!onNode()) return [];
  const { readFile } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'node:fs/promises');
  const file = `${process.cwd()}/${process.env.__NEXT_DIST_DIR || '.next'}/app-path-routes-manifest.json`;
  const routes = Object.values(JSON.parse(await readFile(file, 'utf8')));
  const parts = (route) => templateOf(route).split('/').slice(1);
  // Next.js prefers a fixed part over a variable one, and that over the rest.
  const order = (route) => parts(route).map((part) => (part === '{rest}' ? '2' : part.startsWith('{') ? '1' : '0')).join('');
  return routes.map(String).sort((a, b) => order(a).localeCompare(order(b))).map(parts);
}

async function routeOfPath(path) {
  try {
    ownRoutes ??= loadRoutes().catch(() => []);
    const segments = path.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    const fits = (route) =>
      route.at(-1) === '{rest}'
        ? route.slice(0, -1).every((part, i) => segments[i] !== undefined && (part === segments[i] || part.startsWith('{')))
        : route.length === segments.length && route.every((part, i) => part === segments[i] || part.startsWith('{'));
    const route = (await ownRoutes).find(fits);
    return route && `/${route.join('/')}`;
  } catch {
    return undefined;
  }
}

/**
 * For when nothing knows the route: a cleaned path, with the names of the variable parts, which
 * Next.js does give us. { shop: 'janes-bakery' } makes that part {shop}.
 */
async function cleanedPath(request, context) {
  const raw = String(request?.url || '/').replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '');
  const known = await routeOfPath(raw.split(/[?#]/)[0]);
  if (known) return known;
  try {
    const params = Object.entries((await context?.params) || {});
    const names = new Set();
    const segments = raw.split(/[?#]/)[0].split('/').map((segment) => {
      const text = decodeURIComponent(segment);
      const found = params.find(([, value]) => [value].flat().some((part) => part && decodeURIComponent(part) === text));
      if (!found) return segment;
      const name = Array.isArray(found[1]) ? '{rest}' : `{${found[0]}}`;
      names.add(name);
      return name;
    });
    const once = segments.filter((segment, n) => segment !== '{rest}' || segments[n - 1] !== '{rest}');
    return cleanPath(once.join('/'), [...names]);
  } catch {
    return cleanPath(raw);
  }
}

/**
 * The route of the Route Handler that is being set up: Webpack loads every one from its own file, like
 * .next/server/app/api/users/[id]/route.js. Turbopack doesn't.
 */
function routeOfCaller() {
  const limit = Error.stackTraceLimit;
  try {
    Error.stackTraceLimit = 100;
    const folder = /.*[\\/]server[\\/]app([\\/].*?)?[\\/]route\.[jt]s/.exec(new Error().stack)?.[1];
    return folder === undefined ? undefined : templateOf(folder);
  } catch {
    return undefined;
  } finally {
    Error.stackTraceLimit = limit;
  }
}

/**
 * Best-effort JSON parse from a Request/Response clone.
 * Never throws; returns undefined when body cannot be shaped.
 */
async function peekJsonBody(source, { contentType, maxBytes = MAX_BODY_CAPTURE_BYTES } = {}) {
  try {
    if (!source || typeof source.clone !== 'function') return undefined;
    if (contentType && !isJsonContentType(contentType)) return undefined;

    const len = contentLengthBytes(source.headers);
    if (len != null && len > maxBytes) return undefined;

    const clone = source.clone();
    const text = await clone.text();
    if (!text) return undefined;
    if (utf8ByteLength(text) > maxBytes) return undefined;
    try {
      const parsed = JSON.parse(text);
      return parsed === null ? undefined : parsed;
    } catch {
      return undefined;
    }
  } catch {
    return undefined;
  }
}

/**
 * Create an API Glimpse sensor for Next.js App Router.
 *
 * Prefer wrapping Route Handlers with `sensor.wrap(...)` over global patches.
 * Sampling is fail-open: collector errors never reject the app response.
 *
 * @param {object} [options]
 * @param {string} [options.agentUrl] A collector in your own network. Default: API_SENSOR_AGENT_URL, then ours
 * @param {string} [options.apiKey]
 * @param {number} [options.sampleRate] 0–1
 * @param {boolean} [options.captureRequestBody]
 * @param {boolean} [options.captureResponseBody]
 * @param {string} [options.serviceName]
 */
export function createApiSensor(options = {}) {
  // While the site is being built nobody is calling it.
  const building = process.env.NEXT_PHASE === 'phase-production-build';
  const cfg = building
    ? { enabled: false }
    : {
        ...DEFAULTS,
        ...resolveSettings(options, {
          agentUrl: process.env.API_SENSOR_AGENT_URL,
          apiKey: process.env.API_SENSOR_KEY,
          sampleRate: process.env.API_SENSOR_SAMPLE_RATE,
          serviceName: process.env.API_SENSOR_SERVICE_NAME,
          callers: process.env.API_SENSOR_CALLERS,
        }),
      };
  const { buffer, wants, add, flush, start } = createSender(cfg);

  /**
   * Record in the background. A host that stops after the answer is asked to wait until it is sent;
   * elsewhere the next batch takes it along.
   */
  function recordLater(request, response, meta, waitUntil = hostWaitUntil()) {
    const task = record(request, response, meta);
    try {
      waitUntil?.(task.then(flush));
    } catch {
      /* fail-open */
    }
  }

  /**
   * Record one completed request/response pair. Safe to call fire-and-forget.
   *
   * @param {Request} request
   * @param {Response} response
   * @param {object} [meta]
   * @param {number} [meta.startMs]
   * @param {unknown} [meta.requestBody]
   * @param {unknown} [meta.responseBody]
   * @param {boolean} [meta.responseBodyCaptured]
   * @param {string} [meta.route] The route, like /api/users/{id}. Without one a cleaned path is sent
   * @param {object} [meta.context] What Next.js gives a Route Handler as its second argument
   */
  async function record(request, response, meta = {}) {
    try {
      if (!wants()) return;

      const startMs = meta.startMs || Date.now();
      const reqHeaders = headersToObject(request?.headers);
      let requestBody = meta.requestBody;
      let responseBody = meta.responseBody;
      let responseBodyCaptured = meta.responseBodyCaptured;

      if (!('requestBody' in meta) && cfg.captureRequestBody) {
        const ct =
          reqHeaders['content-type'] ||
          (typeof request?.headers?.get === 'function'
            ? request.headers.get('content-type')
            : '') ||
          '';
        requestBody = await peekJsonBody(request, { contentType: ct });
      }

      const resHeaders = headersToObject(response?.headers);
      if (
        !('responseBody' in meta) &&
        !('responseBodyCaptured' in meta) &&
        cfg.captureResponseBody &&
        response
      ) {
        const ct =
          resHeaders['content-type'] ||
          (typeof response.headers?.get === 'function'
            ? response.headers.get('content-type')
            : '') ||
          '';
        responseBody = await peekJsonBody(response, { contentType: ct });
        responseBodyCaptured = responseBody !== undefined;
      } else if (typeof responseBodyCaptured !== 'boolean') {
        responseBodyCaptured = responseBody !== undefined && responseBody !== null;
      }

      const sample = createSample({
        method: request?.method || 'GET',
        route: meta.route || (await cleanedPath(request, meta.context)),
        statusCode: response?.status ?? 0,
        latencyMs: Date.now() - startMs,
        requestHeaders: reqHeaders,
        responseHeaders: resHeaders,
        requestBody,
        responseBody: responseBodyCaptured ? responseBody : undefined,
        responseBodyCaptured: Boolean(responseBodyCaptured),
        caller: resolveCallerHints({
          headers: reqHeaders,
          serviceName: cfg.serviceName || null,
          callers: cfg.callers,
        }),
        authObserved: observeSignIn({ headers: reqHeaders, url: request?.url }),
      });
      add(sample);
    } catch {
      /* fail-open */
    }
  }

  /**
   * Wrap an App Router Route Handler (`GET`/`POST`/…).
   * Captures method, path, status, latency, headers, and JSON body shapes.
   *
   * @template {(...args: any[]) => any} H
   * @param {H} handler
   * @returns {H}
   */
  function wrap(handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('@apiglimpse/next wrap() expects a function');
    }
    if (!cfg.enabled) return handler;

    const folder = routeOfCaller();
    const wrapped = async function apiglimpseWrappedHandler(request, context) {
      const startMs = Date.now();
      const route = folder ?? (await routeOfRequest());

      // Clone+peek BEFORE the handler runs — Request bodies are single-consume.
      let requestBody;
      if (cfg.captureRequestBody) {
        try {
          const ct =
            (typeof request?.headers?.get === 'function'
              ? request.headers.get('content-type')
              : '') || '';
          requestBody = await peekJsonBody(request, { contentType: ct });
        } catch {
          requestBody = undefined;
        }
      }

      let response;
      try {
        response = await handler(request, context);
      } catch (err) {
        const answer = new Response(null, { status: statusOfThrown(err) });
        recordLater(request, answer, { startMs, route, context, requestBody, responseBodyCaptured: false });
        throw err;
      }

      // Peek response JSON via clone BEFORE returning — callers may consume
      // the body stream immediately after this function resolves.
      let responseBody;
      let responseBodyCaptured = false;
      if (cfg.captureResponseBody && response) {
        try {
          const ct =
            (typeof response.headers?.get === 'function'
              ? response.headers.get('content-type')
              : '') || '';
          responseBody = await peekJsonBody(response, { contentType: ct });
          responseBodyCaptured = responseBody !== undefined;
        } catch {
          responseBody = undefined;
          responseBodyCaptured = false;
        }
      }

      recordLater(request, response, { startMs, route, context, requestBody, responseBody, responseBodyCaptured });
      return response;
    };

    return /** @type {H} */ (wrapped);
  }

  /**
   * Optional Next.js middleware helper.
   * Prefer Route Handler `wrap` for response body capture — middleware often
   * only sees `NextResponse.next()` (status 200) and cannot read route bodies.
   *
   * @param {(request: Request, event?: any) => any} handler
   */
  function wrapMiddleware(handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('@apiglimpse/next wrapMiddleware() expects a function');
    }
    if (!cfg.enabled) return handler;

    return async function apiglimpseMiddleware(request, event) {
      const startMs = Date.now();
      const response = await handler(request, event);
      const waitUntil = typeof event?.waitUntil === 'function' ? (task) => event.waitUntil(task) : undefined;
      // Middleware can't see what the route answers.
      const meta = { startMs, responseBodyCaptured: false, responseBody: undefined };
      recordLater(request, response || new Response(null, { status: 200 }), meta, waitUntil);
      return response;
    };
  }

  start();

  return {
    wrap,
    wrapMiddleware,
    record,
    flush,
    /** @internal test helper */
    _buffer: buffer,
  };
}

/** @type {ReturnType<typeof createApiSensor> | null} */
let defaultSensor = null;

function getDefaultSensor(options) {
  if (options && Object.keys(options).length > 0) {
    return createApiSensor(options);
  }
  if (!defaultSensor) {
    defaultSensor = createApiSensor();
  }
  return defaultSensor;
}

/**
 * Convenience: wrap a Route Handler with a process-default sensor (env-backed).
 *
 * @example
 * export const GET = withApiSensor(async () => Response.json({ ok: true }));
 *
 * @template {(...args: any[]) => any} H
 * @param {H} handler
 * @param {object} [options] Passed to createApiSensor when provided
 * @returns {H}
 */
export function withApiSensor(handler, options) {
  return getDefaultSensor(options).wrap(handler);
}

/**
 * Convenience: wrap Next.js middleware with env-backed sensor.
 * Metadata-first; see README limitations.
 *
 * @param {(request: Request, event?: any) => any} handler
 * @param {object} [options]
 */
export function withApiSensorMiddleware(handler, options) {
  return getDefaultSensor(options).wrapMiddleware(handler);
}

export default createApiSensor;
