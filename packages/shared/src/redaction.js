/** Shared sample envelope version — bump when wire format changes. */
export const ENVELOPE_VERSION = 1;

/** Header names that carry credentials (their values never leave the app; names do). */
export const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'proxy-authorization',
]);

/** The only headers whose values are sent. Every other header is a name in headerNames. */
const SENT_HEADER_VALUES = new Set(['content-type']);

const MAX_DEPTH = 4;
const MAX_KEYS = 40;
const MAX_ARRAY_ITEMS = 5;

/**
 * Header values for the sample: content-type as is, credentials as "[REDACTED]" so it is clear
 * they were present, nothing else.
 * @param {Record<string, string | string[] | undefined>} headers
 */
export function redactHeaders(headers = {}) {
  const out = {};
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (SENSITIVE_HEADER_NAMES.has(key)) out[key] = '[REDACTED]';
    else if (SENT_HEADER_VALUES.has(key)) {
      out[key] = String(Array.isArray(rawVal) ? rawVal[0] : rawVal ?? '').slice(0, 128);
    }
  }
  return out;
}

const FORMATS = [
  ['email', (v) => v.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)],
  ['jwt', (v) => /^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(v)],
  ['ssn', (v) => /^\d{3}-\d{2}-\d{4}$/.test(v)],
  ['card', (v) => /^\d{13,19}$/.test(v.replace(/[ -]/g, '')) && /^[\d -]{13,30}$/.test(v)],
  ['phone', (v) => /^\+?[\d\s().-]{10,20}$/.test(v) && v.replace(/\D/g, '').length >= 10],
];

/** What kind of sensitive value this looks like, decided inside the customer's app. */
export function detectFormat(value) {
  const v = String(value);
  return FORMATS.find(([, test]) => test(v))?.[0] || null;
}

function scalar(type, value) {
  const format = detectFormat(value);
  return format ? { type, format } : { type };
}

/**
 * Describe a JSON body: field names, types and, for sensitive-looking values, a format such as
 * "email". The values themselves are never part of the result.
 */
export function shapeBody(body, depth = 0) {
  if (body === null || body === undefined) {
    return { type: body === null ? 'null' : 'undefined' };
  }

  if (depth >= MAX_DEPTH) {
    return { type: 'truncated' };
  }

  const t = typeof body;
  if (t === 'string') {
    return scalar('string', body);
  }
  if (t === 'number') {
    return Number.isInteger(body) ? scalar('integer', body) : { type: 'number' };
  }
  if (t === 'boolean') {
    return { type: 'boolean' };
  }

  if (Array.isArray(body)) {
    const items = body.slice(0, MAX_ARRAY_ITEMS).map((item) => shapeBody(item, depth + 1));
    return {
      type: 'array',
      length: body.length,
      items,
    };
  }

  if (t === 'object') {
    const keys = Object.keys(body).slice(0, MAX_KEYS);
    const properties = {};
    for (const key of keys) {
      // Maps keyed by an email or card number: the key is a value too.
      const format = detectFormat(key);
      properties[format ? `{${format}}` : key] = shapeBody(body[key], depth + 1);
    }
    return {
      type: 'object',
      properties,
      truncatedKeys: Object.keys(body).length > MAX_KEYS,
    };
  }

  return { type: 'unknown' };
}
