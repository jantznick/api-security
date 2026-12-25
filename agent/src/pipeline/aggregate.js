import { normalizePath, endpointKey } from './normalize.js';
import { inferSchemaFromShape, mergeSchemas } from './schema.js';
import { SIGN_IN_WORDS, UNMATCHED } from '@apiglimpse/shared';
import { detectErrorDetails, detectSensitiveFields } from './heuristics.js';

/** Map keys in a body can be anything; counts per field stay small whatever an app sends. */
const MAX_FIELDS = 100;

/** users[0].email and users[1].email are one field. */
const oneField = (path) => path.replace(/\[\d+\]/g, '[]');

const resultOf = (status) =>
  status >= 200 && status < 300 ? 'ok' : status === 401 || status === 403 ? 'refused' : 'other';
const sideOf = (signIn) => (signIn === 'none' ? 'notSignedIn' : signIn === 'unsure' ? 'unsure' : 'signedIn');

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
  }

  /**
   * @param {object} sample
   */
  ingestSample(sample) {
    // The app has no route for it: a mistyped address or a bot, not an endpoint.
    if (sample.path === UNMATCHED) return;

    const method = String(sample.method || 'GET').toUpperCase();
    const pathTemplate = normalizePath(sample.path);
    const key = endpointKey(method, pathTemplate);

    let ep = this.endpoints.get(key);
    if (!ep) {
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
        firstSeenAt: sample.timestamp || new Date().toISOString(),
        lastSeenAt: sample.timestamp || new Date().toISOString(),
      };
      this.endpoints.set(key, ep);
    }

    ep.hitCount += 1;
    ep.lastSeenAt = sample.timestamp || new Date().toISOString();

    const status = String(sample.statusCode || 0);
    ep.statusCodes[status] = (ep.statusCodes[status] || 0) + 1;

    // A connector that says nothing, or something new, is not saying "nobody was signed in".
    const signIn = SIGN_IN_WORDS.includes(sample.authObserved) ? sample.authObserved : 'unsure';
    const result = resultOf(Number(sample.statusCode));
    const failed = Number(sample.statusCode) >= 400;
    add(ep.answers, signIn, { signIn }, { [result]: 1, errors: failed ? 1 : 0 });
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
      ep.signals.push(...detectSensitiveFields(sample.request.bodyShape, 'request.body'));
    }

    if (sample.response?.bodyShape) {
      const inferred = inferSchemaFromShape(sample.response.bodyShape);
      ep.responseSchema = mergeSchemas([ep.responseSchema, inferred].filter(Boolean));
      const found = detectSensitiveFields(sample.response.bodyShape, 'response.body');
      ep.signals.push(...found);

      // Each field once per answer, however many rows a list has.
      const inThisAnswer = new Map();
      if (result === 'ok') {
        for (const { fieldPath, category, byValue } of found) {
          const path = oneField(fieldPath);
          const key = `${path}|${category}`;
          inThisAnswer.set(key, { fieldPath: path, category, byValue: byValue || Boolean(inThisAnswer.get(key)?.byValue) });
        }
      } else if (failed) {
        for (const path of detectErrorDetails(sample.response.bodyShape, 'response.body').map(oneField)) {
          inThisAnswer.set(`${path}|error_detail`, { fieldPath: path, category: 'error_detail', byValue: false });
        }
      }
      for (const [key, field] of inThisAnswer) {
        if (!ep.fields.has(key) && ep.fields.size >= MAX_FIELDS) continue;
        const entry = add(ep.fields, key, field, { [failed ? 'inErrors' : sideOf(signIn)]: 1 });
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
        edge = {
          callerKey,
          callerLabel: explicitName,
          method,
          pathTemplate,
          hitCount: 0,
          lastSeenAt: sample.timestamp || new Date().toISOString(),
        };
        this.edges.set(edgeKey, edge);
      }
      edge.hitCount += 1;
      edge.lastSeenAt = sample.timestamp || new Date().toISOString();
    }
  }

  /**
   * Drain aggregated deltas for upsert. Clears the maps.
   * @returns {{ endpoints: object[], edges: object[] }}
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
    this.endpoints.clear();
    this.edges.clear();
    return { endpoints, edges };
  }

  /** Take back what could not be delivered, on top of whatever has arrived since. */
  requeue({ endpoints = [], edges = [] }) {
    for (const d of endpoints) {
      const key = endpointKey(d.method, d.pathTemplate);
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
        for (const [word, { signIn, ...counts }] of now.answers) add(ep.answers, word, { signIn }, counts);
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
