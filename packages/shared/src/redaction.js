import { namesToSend } from './fieldNames.js';
import { contentTypeToSend } from './labels.js';
import { isGrouped, isIban, isRoutingNumber, isSsn, longNumber, numberInside } from './numbers.js';
import { isAmount, isNoSecret, isNoToken, isPublicName, looksLikeCode, looksMade, secretFormatOf, secretKindOf, wordsOf } from './secrets.js';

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
/** Characters of long texts we look inside, per body. */
const MAX_TEXT = 200_000;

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

/** Hidden before it got here: ***-**-1234, xxxx, •••• 4242, sk_live_****a1b2. */
const MASKED = /^(?:[\s().-]*[*xX.•●]){3}[\s().*xX•●-]*[A-Za-z0-9]{0,4}$|^[\w-]{1,16}(?:[*•●]{3,}|\.{3}|…)[A-Za-z0-9]{0,6}$/;

const FORMATS = [
  ['masked', (v) => v.length <= 80 && MASKED.test(v)],
  ['email', (v) => v.length <= 320 && /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(v) && !OFFICE_MAIL.test(v)],
  ['jwt', (v) => /^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(v)],
  ['ssn', isSsn],
];
/** Most texts can't be any of these; this says so quickly. */
const WORTH_A_LOOK = /[@*•●…]|\.{3}|^\s*(?:[\d+(]|eyJ|bearer\s|[x.]{3})/i;

/** What a name promises: a kind of secret, "ssn", "phone", "address", "birth", "number" of a card, or nothing. */
function promiseOf(name) {
  const text = wordsOf(name).join(' ');
  const secret = secretKindOf(name);
  if (text === 'pass') return 'pass';
  if (secret) return secret;
  if (/\b(tokens?|jwt)$/.test(text)) return 'token';
  if (/\bpassport( (number|no|num|id))?$|\b(drivers?|driver s|driving) licen[sc]e( (number|no|num|id))?$/.test(text)) return 'document';
  if (/\bssn\b|\bsocial security( (number|no))?$/.test(text)) return 'ssn';
  if (/\bcard (number|no|num)$|\bcc ?(num|number|no)$|\bcredit card$|\bpan$/.test(text)) return 'card';
  if (/\b(phone|mobile|telephone|tel)\b/.test(text)) return 'phone';
  if (/\baddress( line)?( ?[12])?$|\bstreet\b|\b(zip|postal) ?code$/.test(text)) return 'address';
  return /\bdob\b|\bdate of birth\b|\bbirth ?(date|day)\b/.test(text) ? 'birth' : null;
}

const promises = new Map();
function cachedPromise(name) {
  if (!name || name.length > 100) return null;
  if (!promises.has(name)) {
    if (promises.size >= 5000) promises.clear();
    promises.set(name, promiseOf(name));
  }
  return promises.get(name);
}

const FILLER = new Set('enter your the a of is required optional number please invalid valid must be missing not billing shipping home mailing line'.split(' '));
/** "Phone number" in a field called phone, "Enter your address" in one called address. */
const saysItsName = (text, name) => {
  const own = new Set(wordsOf(name));
  return !/\d/.test(text) && wordsOf(text).every((word) => FILLER.has(word) || own.has(word));
};
/** A wallet, an IP or MAC address, a host, a link: "address", but not of a house. */
const OTHER_ADDRESS =
  /^(0x[0-9a-f]+|[a-z0-9]{25,}|\d{1,3}(\.\d{1,3}){3}(:\d+)?|[0-9a-f]*(:[0-9a-f]*){3,}|[a-z][a-z0-9+.-]*:\/\/\S*|[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?|[\w.-]+:\d+)$/i;

/** The value isn't what its name promises. */
function isOther(promise, v, name) {
  const digits = v.replace(/\D/g, '').length;
  switch (promise) {
    case 'password':
      return isNoSecret(v);
    case 'secret':
      return isNoSecret(v) || isAmount(v);
    case 'document': // "2x2 in" is the size of a passport photo
      return digits < 4 || /[a-z]{2}|\d{4}-\d\d-\d\d/.test(v);
    case 'pass': // also a word in recipes and travel
      return isNoSecret(v) || /\s/.test(v) || /^[a-z]{1,12}$/.test(v);
    case 'token': // or a coin: USDC
      return isNoSecret(v) || isNoToken(v) || v.length < 8 || /^[A-Za-z ]{1,20}$/.test(v);
    case 'code':
      return isNoSecret(v) || !(looksLikeCode(v) || v.length >= 16);
    case 'ssn':
      return digits < 8;
    case 'card':
      return digits < 13 && v.length < 24;
    case 'phone':
      return digits < 6;
    case 'address':
      return OTHER_ADDRESS.test(v) || saysItsName(v, name);
    case 'birth':
      return digits === 0;
    default:
      return false;
  }
}

/** 1984-05-06 in a field for a birth date, 12 Main St in one for an address: name and value agree. */
const LOOKS_LIKE = {
  birth: (v) => /^((19[1-9]\d|20\d\d)-\d\d-\d\d([T ].*)?|\d{1,2}([/.-])\d{1,2}\3(19|20)\d\d)$/.test(v),
  address: (v) => v.length <= 200 && /^\d{1,6}[A-Za-z]?,? +(\p{L}|\d+(st|nd|rd|th)\b)|^\p{L}[\p{L} .'-]{3,40} \d{1,5}[A-Za-z]?(,|$)/u.test(v),
};

/** A social security number in a field that is called so: dashes, spaces or none. */
const isNamedSsn = (v) => /^\d{3}[- ]?\d{2}[- ]?\d{4}$/.test(v.trim());

/**
 * What kind of value this looks like, decided inside the customer's app:
 *   email, jwt, ssn, card, phone
 *   password   scrambled the way passwords are stored
 *   secret     a well-known kind of key, or an address with a password in it
 *   masked, empty   nothing to protect
 *   birth, address   the name says so and the value looks like one
 *   iban       with its check digits right
 *   card_number   a card for sure: written in groups as on the card, or in a text that says so. "card" can be chance
 *   other      not what the name of the field promises: password: "Forgot your password?"
 *   digits     a long number that is no card
 *
 * @param {unknown} value
 * @param {string} [name] of its field: a bare number is only a phone when the name says so
 */
export function detectFormat(value, name = '') {
  const promise = cachedPromise(name);
  if (typeof value === 'number') {
    // A number has lost the zero it started with.
    if (promise === 'ssn') return value >= 1_000_000 && value <= 999_999_999 ? 'ssn' : 'other';
    if (promise && isOther(promise, String(value), name)) return 'other';
    return longNumber(String(value));
  }
  const v = String(value);
  if (v === '') return 'empty';
  if (WORTH_A_LOOK.test(v)) {
    const format = FORMATS.find(([, test]) => test(v))?.[0];
    if (format) return format === 'jwt' && isPublicName(name) ? 'other' : format;
  }
  const secret = secretFormatOf(v);
  if (secret) return secret;
  if (promise === 'ssn' && isNamedSsn(v)) return 'ssn';
  if (isIban(v)) return 'iban';
  const number = WORTH_A_LOOK.test(v) ? (isPhone(v, name) ? 'phone' : longNumber(v)) : null;
  if (number) return number === 'card' && isGrouped(v) ? 'card_number' : number;
  if (promise && isOther(promise, v, name)) return 'other';
  return LOOKS_LIKE[promise]?.(v) ? promise : null;
}

const isSensitive = (format) => Boolean(format) && !['empty', 'masked', 'digits', 'other'].includes(format);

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

const isText = (value) => typeof value === 'string' && value !== '';
/** What a field can say about the one next to it, by its name. */
function roleOf(name) {
  const words = wordsOf(name);
  const last = words.at(-1);
  const text = words.join(' ');
  if (last === 'salt') return 'salt';
  if (last === 'seed' || last === 'nonce') return 'seed';
  if (/^(hash(ed)?|digest)$/.test(text)) return 'hash';
  if (/\b(routing|aba|rtn)\b/.test(text)) return 'routing';
  return /\b(account|acct)( (number|no|num))?$/.test(text) ? 'account' : null;
}
const roles = new Map();
/** Remembered: most apps send the same few names all the time. */
function cachedRole(name) {
  if (name.length > 100) return null;
  let role = roles.get(name);
  if (role === undefined) {
    if (roles.size >= 5000) roles.clear();
    role = roleOf(name);
    roles.set(name, role);
  }
  return role;
}

/**
 * What only the fields next to it can say. `hash` next to `salt` is a stored password; an account number
 * next to the routing number of a US bank is a bank account.
 * @returns {Map<string, string> | null} the format of such fields
 */
function saidByNeighbors(object, keys) {
  const named = {};
  for (const key of keys) {
    const role = cachedRole(key);
    if (role) (named[role] ??= []).push(key);
  }
  const found = new Map();
  // A game that shows how it drew its numbers has a hash, a salt and a seed.
  if (named.hash && !named.seed && named.salt?.some((key) => isText(object[key]) && /^\S{4,}$/.test(object[key]))) {
    for (const key of named.hash) if (isText(object[key]) && looksMade(object[key])) found.set(key, 'password');
  }
  if (named.account && named.routing?.some((key) => isRoutingNumber(object[key]))) {
    for (const key of named.account) if (/^\d[\d -]{2,18}\d$/.test(String(object[key]))) found.set(key, 'bank_account');
  }
  return found.size ? found : null;
}

/** A row in a map: { "17": { ... }, "18": { ... } }. */
const isRowId = (key, value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && /^(\d{1,20}|[0-9a-f]{24}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(key);

/** Two shapes under one name, such as two rows of a map: keep what is sensitive in either. */
function joinShapes(a, b) {
  if (!a) return b;
  if (a.type === 'object' && b.type === 'object') {
    const properties = { ...a.properties };
    for (const [name, shape] of Object.entries(b.properties)) properties[name] = joinShapes(properties[name], shape);
    return { ...b, properties, truncatedKeys: a.truncatedKeys || b.truncatedKeys };
  }
  if (a.type === 'array' && b.type === 'array') {
    const items = new Map([...a.items, ...b.items].map((item) => [JSON.stringify(item), item]));
    return { ...b, items: [...items.values()] };
  }
  if (['object', 'array'].includes(a.type) !== ['object', 'array'].includes(b.type)) return ['object', 'array'].includes(a.type) ? a : b;
  const says = ({ format }) => (isSensitive(format) ? 2 : format === 'digits' ? 1 : 0);
  return says(a) > says(b) ? a : b;
}

/** { name: "DB_PASSWORD", value: "..." }: what the value is stands next to it, not in a field name. */
function keyValuePair(object) {
  const key = ['value', 'val'].find((one) => typeof object[one] === 'string');
  const name = key && ['name', 'key', 'property', 'variable'].map((one) => object[one]).find((one) => typeof one === 'string');
  const kind = name && name.length <= 100 && secretKindOf(name);
  return kind && kind !== 'code' ? { key, kind } : null;
}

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
  let textLeft = MAX_TEXT;
  let partly = false;
  const cutOff = () => {
    partly = true;
    return { type: 'truncated' };
  };

  /** A longer text: a card number in a message, or JSON that was stored as text. That is opened once. */
  function lookInside(text, where, depth, inText) {
    if (text.length < 12) return {};
    if (text.length > textLeft) {
      partly = true;
      return {};
    }
    textLeft -= text.length;
    if (!inText && depth < MAX_DEPTH && /^\s*[{[][^]*[}\]]\s*$/.test(text)) {
      try {
        return { json: describe(JSON.parse(text), '', where, depth + 1, true) };
      } catch {
        // not JSON after all
      }
    }
    const format = numberInside(text);
    return format ? { format } : {};
  }

  function describe(raw, name, where, depth, inText = false) {
    left -= 1;
    // What is sent is what toJSON gives: a database record often leaves its password out there.
    const value = typeof raw?.toJSON === 'function' ? raw.toJSON() : raw;
    if (value === null) return { type: 'null' };
    if (left < 0) return cutOff();
    const type = typeof value;
    if (type === 'string' || Number.isInteger(value)) {
      const format = detectFormat(value, name);
      const isSent = sent.size > 0 && sent.has(plain(value));
      return {
        type: type === 'string' ? type : 'integer',
        ...(format ? { format } : type === 'string' && !isSent ? lookInside(value, where, depth, inText) : {}),
        ...(isSent ? { sent: true } : {}),
      };
    }
    if (type === 'number' || type === 'boolean' || type === 'undefined') return { type };
    if (type !== 'object') return { type: 'unknown' };
    if (depth >= MAX_DEPTH) return cutOff();

    if (Array.isArray(value)) {
      // Every row counts, but rows that look the same are described once. Of a list that is too long,
      // rows from the beginning to the end.
      const items = new Map();
      const add = (item) => {
        const shape = describe(item, name, `${where}[]`, depth + 1, inText);
        items.set(JSON.stringify(shape), shape);
      };
      const before = left;
      if (value.length) add(value[0]);
      const rest = value.length - 1;
      const room = Math.max(0, Math.floor((left * 0.75) / Math.max(1, before - left)));
      const step = Math.max(1, rest / Math.max(1, room));
      if (step > 1) partly = true;
      for (let at = 1; at <= rest; at += step) {
        if (left <= 0) {
          partly = true;
          break;
        }
        add(value[Math.floor(at)]);
      }
      return { type: 'array', length: value.length, items: [...items.values()] };
    }

    const all = Object.keys(value);
    const keys = all.slice(0, MAX_KEYS);
    if (all.length > MAX_KEYS) partly = true;
    const pair = keyValuePair(value);
    const byNeighbors = saidByNeighbors(value, keys);
    const properties = {};
    // A name that says "password" stays {password}, so that it is one field however often it comes back.
    const isField = look(where);
    const names = namesToSend(keys, (name) => !secretKindOf(name) && isField(name));
    keys.forEach((key, i) => {
      // Maps keyed by an email, a card number or a person: the key is a value too.
      const format = detectFormat(key);
      const kind = names[i] === '{key}' && (/api[ _-]?key$/i.test(key) ? 'api_key' : secretKindOf(key));
      const shown = isSensitive(format) ? `{${format}}` : kind ? `{${kind}}` : names[i] === '{key}' && isRowId(key, value[key]) ? '{id}' : names[i];
      const shape = describe(value[key], key, `${where}.${shown}`, depth + 1, inText);
      if (byNeighbors?.has(key) && !isSensitive(shape.format)) shape.format = byNeighbors.get(key);
      if (key === pair?.key && shape.type === 'string' && !shape.format && !isOther(pair.kind, value[key], '')) shape.format = pair.kind;
      // Several keys can become one {key} or {id}: an email among them must not get lost.
      properties[shown] = joinShapes(properties[shown], shape);
    });
    return { type: 'object', properties, truncatedKeys: all.length > MAX_KEYS };
  }

  const shape = describe(body, '', '', 0);
  return partly ? { ...shape, partly } : shape;
}
