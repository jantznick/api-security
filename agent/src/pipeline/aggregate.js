import { normalizePath, endpointKey } from './normalize.js';
import { SIGN_IN_WORDS, UNMATCHED, inListOfRecords, inferSchemaFromShape, joinStretches, mergeSchemas, stretchOf } from '@apiglimpse/shared';
import { LONG_NUMBER, bringsCredential, detectErrorDetails, detectSensitiveFields } from './heuristics.js';

/** Map keys in a body can be anything; counts per field stay small whatever an app sends. */
const MAX_FIELDS = 100;

/** Per service, while the database can't be reached. Above this, new ones are counted and dropped. */
const MAX_ENDPOINTS = 2000;
const MAX_EDGES = 5000;

/** Kept with the requests for pages that don't exist: also no endpoints, and also only a number per day. */
const LOST = 'lost';

const resultOf = (status) =>
  status >= 200 && status < 300 ? 'ok' : status === 401 || status === 403 ? 'refused' : 'other';
const sideOf = (signIn) => (signIn === 'none' ? 'notSignedIn' : signIn === 'unsure' ? 'unsure' : 'signedIn');

/**
 * A POST that brings a password, a code or a passkey is a sign-in or a sign-up, whatever its address
 * says: we can't call that caller "not signed in". An answer with a list of records is no sign-in.
 */
const isSigningIn = (method, pathTemplate, sample, found) =>
  method === 'POST' &&
  !pathTemplate.includes('{') &&
  bringsCredential(sample.request?.bodyShape) &&
  !found.some((field) => inListOfRecords(field.fieldPath));

/** Answers that can hold data. Pages, pictures, fonts and scripts can't. */
const NOT_DATA = /^(text\/(html|css|javascript|x-component)|image\/|font\/|audio\/|video\/|application\/(x-)?javascript|application\/(wasm|manifest\+json))/;

/** "unread": a good answer we could not look into: a stream, a CSV, broken JSON. "partly": only its beginning. */
function howRead({ response, responseBodyCaptured }) {
  if (response?.bodyShape) return response.bodyShape.partly ? 'partly' : 'read';
  return responseBodyCaptured === false && response?.contentType && !NOT_DATA.test(response.contentType) ? 'unread' : 'read';
}

/** Add `counts` onto the entry with this key, making it from `start` first. */
function add(map, key, start, counts) {
  const entry = map.get(key) || { ...start };
  for (const [name, n] of Object.entries(counts)) entry[name] = (entry[name] || 0) + (n || 0);
  map.set(key, entry);
  return entry;
}

/**
 * In-memory aggregation of samples into inventory deltas + topology edges.
 * Raw samples are never persisted — only derived inventory.
 */
export class InventoryAggregator {
  constructor() {
    /** @type {Map<string, object>} */
    this.endpoints = new Map();
    /** @type {Map<string, object>} */
    this.edges = new Map();
    /** @type {Map<string, { status: string, count: number, lastSeenAt: string }>} */
    this.unmatched = new Map();
    /** Samples that found no room. */
    this.dropped = 0;
    /** The connector wrote, maybe without a request yet. */
    this.hello = false;
  }

  get isEmpty() {
    return !this.hello && this.endpoints.size + this.edges.size + this.unmatched.size === 0;
  }

  /** Requests nobody looked at: the app had more than it could send, or we had no room. */
  addLost(count, now = new Date()) {
    if (!Number.isInteger(count) || count < 1) return;
    const at = now.toISOString();
    add(this.unmatched, `${at.slice(0, 10)} ${LOST}`, { status: LOST }, { count: Math.min(count, 1_000_000) }).lastSeenAt = at;
  }

  /**
   * @param {object} sample
   * @param {Date} [now] When it arrived. A sample's own time is the customer's clock, which can be wrong
   */
  ingestSample(sample, now = new Date()) {
    const at = now.toISOString();
    // Counts are kept per day, so what waits here over midnight still lands on its own day.
    const day = at.slice(0, 10);

    // The app has no route for it: a mistyped address or a bot, not an endpoint.
    if (sample.path === UNMATCHED) {
      const status = String(sample.statusCode || 0);
      add(this.unmatched, `${day} ${status}`, { status }, { count: 1 }).lastSeenAt = at;
      return;
    }

    const method = String(sample.method || 'GET').toUpperCase();
    const pathTemplate = normalizePath(sample.path);
    const key = `${day} ${endpointKey(method, pathTemplate)}`;

    let ep = this.endpoints.get(key);
    if (!ep) {
      if (this.endpoints.size >= MAX_ENDPOINTS) {
        this.dropped += 1;
        return;
      }
      ep = {
        method,
        pathTemplate,
        hitCount: 0,
        authModes: new Set(),
        statusCodes: {},
        contentTypes: new Set(),
        requestSchema: null,
        responseSchema: null,
        signals: [],
        answers: new Map(),
        fields: new Map(),
        firstSeenAt: at,
        lastSeenAt: at,
      };
      this.endpoints.set(key, ep);
    }

    ep.hitCount += 1;
    ep.lastSeenAt = at;

    const status = String(sample.statusCode || 0);
    ep.statusCodes[status] = (ep.statusCodes[status] || 0) + 1;

    // A connector that says nothing, or something new, is not saying "nobody was signed in".
    const said = SIGN_IN_WORDS.includes(sample.authObserved) ? sample.authObserved : 'unsure';
    const inAnswer = detectSensitiveFields(sample.response?.bodyShape, 'response.body');
    const found = inAnswer.filter((field) => field.type !== LONG_NUMBER);
    const signIn = said === 'none' && isSigningIn(method, pathTemplate, sample, found) ? 'unsure' : said;
    const result = resultOf(Number(sample.statusCode));
    const failed = Number(sample.statusCode) >= 400;
    const read = result === 'ok' ? howRead(sample) : 'read';
    const answers = add(ep.answers, signIn, { signIn }, { [result]: 1, errors: failed ? 1 : 0, ...(read === 'read' ? {} : { [read]: 1 }) });
    answers.stretch = joinStretches(answers.stretch, stretchOf(result));
    // Only an answer shows how the endpoint can be used. A refusal shows that its check works.
    if (result === 'ok') {
      ep.authModes.add(signIn);
      ep.signals.push({ type: 'auth_observed', fieldPath: 'request', category: signIn, severity: signIn === 'none' ? 'low' : 'info' });
    }

    if (sample.request?.contentType) {
      ep.contentTypes.add(sample.request.contentType);
    }
    if (sample.response?.contentType) {
      ep.contentTypes.add(sample.response.contentType);
    }

    if (sample.request?.bodyShape) {
      const inferred = inferSchemaFromShape(sample.request.bodyShape);
      ep.requestSchema = mergeSchemas([ep.requestSchema, inferred].filter(Boolean));
      ep.signals.push(...detectSensitiveFields(sample.request.bodyShape, 'request.body').filter((field) => field.type !== LONG_NUMBER));
    }

    if (sample.response?.bodyShape) {
      const inferred = inferSchemaFromShape(sample.response.bodyShape);
      ep.responseSchema = mergeSchemas([ep.responseSchema, inferred].filter(Boolean));
      ep.signals.push(...found);

      // Each field once per answer, however many rows a list has.
      const inThisAnswer = new Map();
      if (result === 'ok') {
        for (const { fieldPath, category, byValue } of [...found, ...inAnswer.filter((field) => field.type === LONG_NUMBER)]) {
          const key = `${fieldPath}|${category}`;
          inThisAnswer.set(key, { fieldPath, category, byValue: byValue || Boolean(inThisAnswer.get(key)?.byValue) });
        }
      }
      if (result === 'ok' || failed) {
        for (const path of detectErrorDetails(sample.response.bodyShape, 'response.body')) {
          // GraphQL sends its errors with status 200.
          if (failed || path.startsWith('response.body.errors[]')) inThisAnswer.set(`${path}|error_detail`, { fieldPath: path, category: 'error_detail', byValue: false });
        }
      }
      for (const [key, field] of inThisAnswer) {
        if (!ep.fields.has(key) && ep.fields.size >= MAX_FIELDS) continue;
        const entry = add(ep.fields, key, field, { [field.category === 'error_detail' ? 'inErrors' : sideOf(signIn)]: 1 });
        entry.byValue = entry.byValue || field.byValue;
      }
    }

    ep.signals = dedupe(ep.signals);

    // SF3 — only record edges when caller has an explicit service identity
    const caller = sample.caller;
    const explicitName =
      (caller?.serviceName && String(caller.serviceName).trim()) ||
      (caller?.key && String(caller.key).startsWith('svc:')
        ? String(caller.key).slice(4)
        : null);
    if (explicitName) {
      const callerKey = `svc:${explicitName.toLowerCase()}`;
      const edgeKey = `${callerKey}|${method}|${pathTemplate}`;
      let edge = this.edges.get(edgeKey);
      if (!edge) {
        if (this.edges.size >= MAX_EDGES) return;
        edge = {
          callerKey,
          callerLabel: explicitName,
          method,
          pathTemplate,
          hitCount: 0,
          lastSeenAt: at,
        };
        this.edges.set(edgeKey, edge);
      }
      edge.hitCount += 1;
      edge.lastSeenAt = at;
    }
  }

  /**
   * Drain aggregated deltas for upsert. Clears the maps.
   * @returns {{ endpoints: object[], edges: object[], unmatched: object[], hello: boolean }}
   */
  drain() {
    const endpoints = [];
    for (const ep of this.endpoints.values()) {
      endpoints.push({
        method: ep.method,
        pathTemplate: ep.pathTemplate,
        hitCount: ep.hitCount,
        authModes: [...ep.authModes],
        statusCodes: ep.statusCodes,
        contentTypes: [...ep.contentTypes],
        requestSchema: ep.requestSchema,
        responseSchema: ep.responseSchema,
        signals: ep.signals,
        answers: [...ep.answers.values()],
        fields: [...ep.fields.values()],
        firstSeenAt: ep.firstSeenAt,
        lastSeenAt: ep.lastSeenAt,
      });
    }
    const edges = [...this.edges.values()];
    const unmatched = [...this.unmatched.values()];
    this.endpoints.clear();
    this.edges.clear();
    this.unmatched.clear();
    const { hello } = this;
    this.hello = false;
    return { endpoints, edges, unmatched, hello };
  }

  /** Take back what could not be delivered, on top of whatever has arrived since. */
  requeue({ endpoints = [], edges = [], unmatched = [], hello = false }) {
    this.hello ||= hello;
    for (const d of endpoints) {
      const key = `${d.lastSeenAt.slice(0, 10)} ${endpointKey(d.method, d.pathTemplate)}`;
      const now = this.endpoints.get(key);
      const ep = {
        ...d,
        authModes: new Set(d.authModes),
        statusCodes: { ...d.statusCodes },
        contentTypes: new Set(d.contentTypes),
        signals: dedupe([...d.signals, ...(now?.signals || [])]),
        answers: new Map(d.answers.map((a) => [a.signIn, a])),
        fields: new Map(d.fields.map((f) => [`${f.fieldPath}|${f.category}`, f])),
      };
      if (now) {
        ep.hitCount += now.hitCount;
        ep.lastSeenAt = now.lastSeenAt;
        for (const mode of now.authModes) ep.authModes.add(mode);
        for (const type of now.contentTypes) ep.contentTypes.add(type);
        for (const [code, n] of Object.entries(now.statusCodes)) ep.statusCodes[code] = (ep.statusCodes[code] || 0) + n;
        ep.requestSchema = mergeSchemas([ep.requestSchema, now.requestSchema]);
        ep.responseSchema = mergeSchemas([ep.responseSchema, now.responseSchema]);
        for (const [word, { signIn, stretch, ...counts }] of now.answers) {
          const sum = add(ep.answers, word, { signIn }, counts);
          sum.stretch = joinStretches(sum.stretch, stretch);
        }
        for (const [id, { fieldPath, category, byValue, ...counts }] of now.fields) {
          const field = add(ep.fields, id, { fieldPath, category, byValue }, counts);
          field.byValue = field.byValue || byValue;
        }
      }
      this.endpoints.set(key, ep);
    }
    for (const e of edges) {
      const key = `${e.callerKey}|${e.method}|${e.pathTemplate}`;
      const now = this.edges.get(key);
      this.edges.set(key, now ? { ...e, hitCount: e.hitCount + now.hitCount, lastSeenAt: now.lastSeenAt } : e);
    }
    for (const { status, count, lastSeenAt } of unmatched) {
      const total = add(this.unmatched, `${lastSeenAt.slice(0, 10)} ${status}`, { status }, { count });
      total.lastSeenAt ||= lastSeenAt;
    }
  }
}

function dedupe(signals) {
  const seen = new Set();
  const out = [];
  for (const s of signals) {
    const key = `${s.type}|${s.fieldPath}|${s.category}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}
