import { namesToSend } from './fieldNames.js';
import { contentTypeToSend } from './labels.js';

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

const MAX_DEPTH = 4;
const MAX_KEYS = 40;
const MAX_ARRAY_ITEMS = 5;

/**
 * Header values for the sample: the content type, credentials as "[REDACTED]" so it is clear they
 * were present, nothing else. Every other header is only a name in headerNames.
 * @param {Record<string, string | string[] | undefined>} headers
 */
export function redactHeaders(headers = {}) {
  const out = {};
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (SENSITIVE_HEADER_NAMES.has(key)) out[key] = '[REDACTED]';
    else if (key === 'content-type' && contentTypeToSend(rawVal)) out[key] = contentTypeToSend(rawVal);
  }
  return out;
}

/** 13 to 19 digits that start like a card and pass its check digit. Timestamps and ids don't. */
function isCard(v) {
  if (!/^[\d -]{13,30}$/.test(v)) return false;
  const digits = v.replace(/[ -]/g, '');
  if (!/^[2-6]\d{12,18}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const d = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += d > 9 ? d - 9 : d;
  }
  return sum % 10 === 0;
}

function isPhone(v) {
  const digits = v.replace(/\D/g, '').length;
  return /^\+?[\d\s().-]{10,20}$/.test(v) && digits >= 10 && digits <= 15;
}

/** Hidden before it got here: ***-**-1234, xxxx, •••• 4242. */
const MASKED = /^(?:[\s().-]*[*xX.•●]){3}[\s().*xX•●-]*[A-Za-z0-9]{0,4}$/;

const FORMATS = [
  ['empty', (v) => v === ''],
  ['masked', (v) => v.length <= 40 && MASKED.test(v)],
  ['email', (v) => v.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)],
  ['jwt', (v) => /^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(v)],
  ['ssn', (v) => /^\d{3}-\d{2}-\d{4}$/.test(v)],
  ['card', isCard],
  ['phone', isPhone],
];

/**
 * What kind of sensitive value this looks like, decided inside the customer's app. "masked" and
 * "empty" say there is nothing to protect. A bare number is only ever a card: ten digits are more
 * often a timestamp or an id than a phone.
 */
export function detectFormat(value) {
  if (typeof value === 'number') return isCard(String(value)) ? 'card' : null;
  const v = String(value);
  return FORMATS.find(([, test]) => test(v))?.[0] || null;
}

const isSensitive = (format) => Boolean(format) && format !== 'empty' && format !== 'masked';

function scalar(type, value) {
  const format = detectFormat(value);
  return format ? { type, format } : { type };
}

/**
 * Describe a JSON body: field names, types and, for sensitive-looking values, a format such as
 * "email". The values themselves are never part of the result.
 *
 * @param {unknown} body
 * @param {ReturnType<import('./fieldNames.js').FieldMemory['look']>} [look] Without a memory, every
 *   field name we don't know becomes {key}
 */
export function shapeBody(body, look = () => () => false, where = '', depth = 0) {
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
    const items = body.slice(0, MAX_ARRAY_ITEMS).map((item) => shapeBody(item, look, `${where}[]`, depth + 1));
    return {
      type: 'array',
      length: body.length,
      items,
    };
  }

  if (t === 'object') {
    const keys = Object.keys(body).slice(0, MAX_KEYS);
    const properties = {};
    const names = namesToSend(keys, look(where));
    keys.forEach((key, i) => {
      // Maps keyed by an email, a card number or a person: the key is a value too.
      const format = detectFormat(key);
      const name = isSensitive(format) ? `{${format}}` : names[i];
      const shape = shapeBody(body[key], look, `${where}.${name}`, depth + 1);
      // Several keys can become one {key}: an email among them must not get lost.
      if (!isSensitive(properties[name]?.format) || isSensitive(shape.format)) properties[name] = shape;
    });
    return {
      type: 'object',
      properties,
      truncatedKeys: Object.keys(body).length > MAX_KEYS,
    };
  }

  return { type: 'unknown' };
}
