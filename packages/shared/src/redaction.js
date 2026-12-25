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

/** Deep enough for JSON:API and GraphQL answers. */
const MAX_DEPTH = 12;
const MAX_KEYS = 200;
/** Things described per body, however it is nested. The rest is cut off, so a big answer can't cost much. */
const MAX_NODES = 2000;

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

/** How card numbers start, and how long they are then. Without this 1 in 10 long numbers looks like a card. */
const CARDS = [
  [/^4/, [16]], // Visa
  [/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/, [16]], // Mastercard
  [/^3[47]/, [15]], // American Express
  [/^(6011|65|64[4-9])/, [16]], // Discover
  [/^(30[0-5]|36|3[89])/, [14, 16]], // Diners
  [/^35(2[89]|[3-8])/, [16]], // JCB
  [/^62/, [16, 17, 18, 19]], // UnionPay
];

function passesCheckDigit(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const d = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += d > 9 ? d - 9 : d;
  }
  return sum % 10 === 0;
}

/** "card", or "digits" for another number that is as long: a field with both kinds holds no cards. */
function longNumber(v) {
  if (!/^\d[\d -]{11,29}\d$/.test(v)) return null;
  const digits = v.replace(/[ -]/g, '');
  if (digits.length < 14 || digits.length > 19) return null;
  const known = CARDS.some(([start, lengths]) => start.test(digits) && lengths.includes(digits.length));
  return known && passesCheckDigit(digits) ? 'card' : 'digits';
}

/** Names that say a number is a phone. */
const PHONE_NAME = /phone|mobile|cell|whatsapp|fax|(^|[^a-z])(tel|sms|msisdn)([^a-z]|$)/i;

/**
 * +1 612 555 0142 and (612) 555-0142 are phones. Other digits only when the name says so: they can be
 * an ISBN, an IP address, a time or an order number.
 */
function isPhone(v, name) {
  if (!/^\+?[\d\s().-]{7,20}$/.test(v)) return false;
  const digits = v.replace(/\D/g, '').length;
  if (digits > 15) return false;
  if (PHONE_NAME.test(name)) return digits >= 7;
  return (v.startsWith('+') && digits >= 10) || /^(1[ .-])?(\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}$/.test(v);
}

/** A mailbox of a company, not of a person (RFC 2142 and the usual others). */
const OFFICE_MAIL =
  /^(info|contact|hello|help|support|sales|marketing|office|team|service|billing|press|jobs|privacy|legal|security|abuse|admin|postmaster|webmaster|feedback|no-?reply|do-?not-?reply)@/i;

/** Hidden before it got here: ***-**-1234, xxxx, •••• 4242. */
const MASKED = /^(?:[\s().-]*[*xX.•●]){3}[\s().*xX•●-]*[A-Za-z0-9]{0,4}$/;

const FORMATS = [
  ['masked', (v) => v.length <= 40 && MASKED.test(v)],
  ['email', (v) => v.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && !OFFICE_MAIL.test(v)],
  ['jwt', (v) => /^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(v)],
  ['ssn', (v) => /^(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}$/.test(v)],
];
/** Most texts can't be any of these; this says so quickly. */
const WORTH_A_LOOK = /[@*•●]|^\s*(?:[\d+(]|eyJ|bearer\s|[x.]{3})/i;

/**
 * What kind of value this looks like, decided inside the customer's app: email, jwt, ssn, card, phone;
 * "masked" and "empty" for nothing to protect; "digits" for a long number that is no card.
 *
 * @param {unknown} value
 * @param {string} [name] of its field: a bare number is only a phone when the name says so
 */
export function detectFormat(value, name = '') {
  if (typeof value === 'number') return longNumber(String(value));
  const v = String(value);
  if (v === '') return 'empty';
  if (!WORTH_A_LOOK.test(v)) return null;
  return FORMATS.find(([, test]) => test(v))?.[0] || (isPhone(v, name) ? 'phone' : longNumber(v));
}

const isSensitive = (format) => Boolean(format) && !['empty', 'masked', 'digits'].includes(format);

/** The same email or phone, also when it is written another way. */
function plain(value) {
  const text = String(value).trim().toLowerCase();
  const digits = text.replace(/\D/g, '');
  return /^\+?[\d\s().-]+$/.test(text) && digits.length >= 10 ? digits.slice(-10) : text;
}

/** Every text and long number in a request body, to recognize it in the answer. Stays in memory for one request. */
export function valuesIn(body, found = new Set(), depth = 0) {
  if (found.size >= 200 || depth > MAX_DEPTH) return found;
  if (typeof body === 'string' || typeof body === 'number') {
    if (String(body).trim().length >= 5) found.add(plain(body));
  } else if (body && typeof body === 'object') {
    for (const one of Object.values(body).slice(0, MAX_KEYS)) valuesIn(one, found, depth + 1);
  }
  return found;
}

const NOTHING_SENT = new Set();

/**
 * Describe a JSON body: field names, types and, for sensitive-looking values, a format such as
 * "email". The values themselves are never part of the result.
 *
 * @param {unknown} body
 * @param {ReturnType<import('./fieldNames.js').FieldMemory['look']>} [look] Without a memory, every
 *   field name we don't know becomes {key}
 * @param {Set<string>} [sent] valuesIn(request body): what the caller sent and gets back is marked
 *   `sent`, because it tells them nothing new
 */
export function shapeBody(body, look = () => () => false, sent = NOTHING_SENT) {
  let left = MAX_NODES;

  function describe(value, name, where, depth) {
    left -= 1;
    if (value === null) return { type: 'null' };
    if (left < 0) return { type: 'truncated' };
    const type = typeof value;
    if (type === 'string' || Number.isInteger(value)) {
      const format = detectFormat(value, name);
      return {
        type: type === 'string' ? type : 'integer',
        ...(format ? { format } : {}),
        ...(sent.size && sent.has(plain(value)) ? { sent: true } : {}),
      };
    }
    if (type === 'number' || type === 'boolean' || type === 'undefined') return { type };
    if (type !== 'object') return { type: 'unknown' };
    if (depth >= MAX_DEPTH) return { type: 'truncated' };

    if (Array.isArray(value)) {
      // Every row counts, but rows that look the same are described once.
      const items = new Map();
      for (const item of value) {
        if (left <= 0) break;
        const shape = describe(item, name, `${where}[]`, depth + 1);
        items.set(JSON.stringify(shape), shape);
      }
      return { type: 'array', length: value.length, items: [...items.values()] };
    }

    const all = Object.keys(value);
    const keys = all.slice(0, MAX_KEYS);
    const properties = {};
    const names = namesToSend(keys, look(where));
    keys.forEach((key, i) => {
      // Maps keyed by an email, a card number or a person: the key is a value too.
      const format = detectFormat(key);
      const shown = isSensitive(format) ? `{${format}}` : names[i];
      const shape = describe(value[key], key, `${where}.${shown}`, depth + 1);
      // Several keys can become one {key}: an email among them must not get lost.
      if (!isSensitive(properties[shown]?.format) || isSensitive(shape.format)) properties[shown] = shape;
    });
    return { type: 'object', properties, truncatedKeys: all.length > MAX_KEYS };
  }

  return describe(body, '', '', 0);
}
