/**
 * What the fields in a body are, from their names and the formats the connector recognized.
 */

import { secretKindOf } from '@apiglimpse/shared';

/** Words in a field name: "driverPhone" -> "driver phone", "card_number" -> "card number". */
const spaced = (name) =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();

/**
 * By name: only for a field that holds text or a number. `not` keeps out names that only sound like it.
 * There is no rule for email: connectors recognize one by its value, so a field called email
 * without that format is empty or something else.
 */
const NAME_RULES = [
  { re: /\bssn\b|\bsocial security\b/, category: 'ssn', severity: 'high' },
  { re: /\bcard number\b|\bcredit card$|\bpan$/, category: 'card', severity: 'high' },
  { re: /\bphone\b|\bmobile$|\btel\b/, category: 'phone', severity: 'medium' },
  {
    re: /\btoken$|\bjwt\b/,
    not: /\b(link|page|next|prev|cursor|continuation|sync|csrf|xsrf|cancel|push|device)\b/,
    category: 'token',
    severity: 'medium',
    text: true,
  },
  { re: /\bdob\b|\bdate of birth\b|\bbirth ?date\b|\bbirthday\b/, category: 'pii', severity: 'medium' },
  {
    re: /\baddress( line)?( ?[12])?$|\bstreet\b|\bzip ?code$|\bpostal ?code$/,
    not: /\b(ip|mac|web|email|wallet|contract|bind|listen)\b/,
    category: 'pii',
    severity: 'low',
  },
  { re: /\bpassport( (number|no|num|id))?$/, category: 'passport', severity: 'medium' },
  { re: /\b(drivers?|driver s|driving) licen[sc]e( (number|no|num|id))?$/, category: 'license', severity: 'medium' },
  {
    re: /\b(diagnos[ei]s|(lab|test) results?|blood (type|group)|medications?|prescriptions?|allerg(y|ies)|medical (record|history|condition)s?|hiv status|icd ?10( code)?)$/,
    category: 'health',
    severity: 'medium',
  },
];

/** Connectors that decide locally send `format` instead of a value. */
const FORMAT_RULES = {
  email: { category: 'email', severity: 'medium' },
  phone: { category: 'phone', severity: 'medium' },
  ssn: { category: 'ssn', severity: 'high' },
  jwt: { category: 'jwt', severity: 'medium' },
  card: { category: 'card', severity: 'high' },
  password: { category: 'password', severity: 'high' },
  secret: { category: 'secret', severity: 'high' },
  birth: { category: 'pii', severity: 'medium' },
  address: { category: 'pii', severity: 'low' },
  iban: { category: 'bank', severity: 'high' },
  bank_account: { category: 'bank', severity: 'high' },
  card_number: { category: 'card_number', severity: 'high' },
};

/** Texts about a field instead of the field: errors.password, labels.email. */
const ABOUT_FIELDS =
  /\b(errors?|violations?|validations?|issues|labels?|placeholders?|hints?|tooltips?|translations?|i18n|locales?|messages|rules|permissions)\b/;
/** What a form shows in an empty field: "you@example.com". */
const FILLED_IN_EXAMPLE = new Set(['placeholder', 'example', 'examples', 'hint', 'help text', 'pattern', 'mask', 'input mask']);
/** { "DB_PASSWORD": { "value": "..." } }: the name is one level up. */
const VALUE_OF = new Set(['value', 'val', 'current', 'current value', 'raw', 'plaintext', 'plain text', 'raw value']);

/** @returns {{ category: string, severity: string } | undefined} what a field is, by its name only */
function ruleFor(name, child, around) {
  if (around.some((one) => ABOUT_FIELDS.test(spaced(one)))) return undefined;
  const isText = child?.type === 'string';
  const isValue = isText || ['integer', 'number'].includes(child?.type);
  const kind = isText ? secretKindOf(name) : isValue && secretKindOf(name) === 'code' ? 'code' : null;
  if (kind) return { category: kind === 'password' ? 'password' : 'secret', severity: 'high' };
  // hasPassword: true says something about a password, tokenCount: 3 about tokens.
  const text = spaced(name);
  return NAME_RULES.find((rule) => rule.re.test(text) && !rule.not?.test(text) && (rule.text ? isText : isValue));
}

/**
 * Digits can look like a phone, a card or a social security number by chance, unless the name says they
 * are something else. A name that only says "number" could still be a card.
 */
const OTHER_NUMBER =
  /\b(ids?|account|acct|bank|iban|routing|order|invoice|tracking|parcel|serial|part|product|model|version|tax|vat|no|ref|reference|code|bar ?code|sku|ean|upc|gtin|isbn|cursor|time ?stamp|hash|checksum)\b/;
const MONEY_NAME = /\b(card|cc|pan|payment|credit|debit)\b/;

/** The value looks like `category`, but its name says it is some other number. */
function isOtherNumber(category, name) {
  // A tax id can be someone's social security number.
  if (category === 'ssn' && /\b(tax|taxpayer|ssn|social|security|national|identity|identification|government|employee|member|person|patient|customer|student)\b/.test(name)) return false;
  if (category === 'phone' || category === 'ssn') return OTHER_NUMBER.test(name) || /\bnumber$/.test(name);
  return category.startsWith('card') && OTHER_NUMBER.test(name) && !MONEY_NAME.test(name);
}

/** Older envelopes: a short sample value, checked here and dropped. */
const VALUE_RULES = [
  {
    category: 'email',
    severity: 'medium',
    test: (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  },
  {
    category: 'phone',
    severity: 'medium',
    test: (v) => typeof v === 'string' && /^\+?[\d\s().-]{10,}$/.test(v) && /\d{7,}/.test(v),
  },
  {
    category: 'ssn',
    severity: 'high',
    test: (v) => typeof v === 'string' && /^\d{3}-\d{2}-\d{4}$/.test(v),
  },
  {
    category: 'jwt',
    severity: 'medium',
    test: (v) =>
      typeof v === 'string' &&
      /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(v),
  },
  {
    category: 'card',
    severity: 'high',
    test: (v) => typeof v === 'string' && /^(?:\d[ -]*?){13,19}$/.test(v.replace(/\s/g, '')),
  },
];

/** The connector looked at the value: nothing in it to protect, or not what the name promises. */
const NOTHING_IN_IT = new Set(['masked', 'empty', 'other']);

/** Long numbers that are no card. Counted to tell a field of cards from a field of ids, never shown. */
export const LONG_NUMBER = 'long_number';

/**
 * Walk a body shape and emit signal descriptors.
 * @returns {Array<{ type: string, fieldPath: string, category: string, severity: string, byValue: boolean }>}
 */
export function detectSensitiveFields(shape, prefix = 'body', names = []) {
  if (!shape || typeof shape !== 'object') return [];
  if (shape.type === 'object') {
    return Object.entries(shape.properties || {}).flatMap(([key, child]) => detectSensitiveFields(child, `${prefix}.${key}`, [...names, key]));
  }
  // users[0].email and users[1].email are one field.
  if (shape.type === 'array') return (shape.items || []).flatMap((item) => detectSensitiveFields(item, `${prefix}[]`, names));
  const inside = shape.json ? detectSensitiveFields(shape.json, prefix, names) : [];
  return names.length ? [...describeField(shape, prefix, names), ...inside] : inside;
}

function describeField(child, fieldPath, names) {
  const { format } = child;
  if (FILLED_IN_EXAMPLE.has(spaced(names.at(-1)))) return [];
  if (NOTHING_IN_IT.has(format)) return [];

  // `sent`: the caller had just sent this very value, so getting it back tells them nothing new.
  // A password is the exception: no answer needs one.
  const isNews = ({ category }) => child.sent !== true || category === 'password';
  const signal = ({ category, severity }, byValue) => ({ type: 'sensitive_field', fieldPath, category, severity, byValue });
  function nameRule() {
    const own = names.at(-1);
    const around = names.slice(0, -1);
    const isValueOf = VALUE_OF.has(spaced(own)) && around.length > 0;
    return isValueOf ? ruleFor(around.at(-1), child, around.slice(0, -1)) : ruleFor(own, child, around);
  }
  function byNameOnly() {
    const rule = nameRule();
    return rule && isNews(rule) ? [signal(rule, false)] : [];
  }

  if (format === 'digits') return [{ type: LONG_NUMBER, fieldPath, category: LONG_NUMBER, severity: 'info', byValue: true }, ...byNameOnly()];

  const byValue =
    (Object.hasOwn(FORMAT_RULES, format ?? '') && FORMAT_RULES[format]) ||
    (child.sample !== undefined && VALUE_RULES.find((rule) => rule.test(child.sample)));
  if (!byValue) return byNameOnly();
  const byName = nameRule();
  const otherNumber = !(byName && byValue.category.startsWith(byName.category)) && isOtherNumber(byValue.category, spaced(names.at(-1)));
  return [
    ...(!otherNumber && isNews(byValue) ? [signal(byValue, true)] : []),
    ...(byName && !byValue.category.startsWith(byName.category) && isNews(byName) ? [signal(byName, false)] : []),
  ];
}

/** What people prove who they are with. */
const CREDENTIAL = /\b(pass ?(word|wd|code|phrase)|pwd|pin|otp|totp|mfa code|one time code|credentials?|assertion|client secret|(refresh|id) token)$/;

/** A request that brings a password, a code or a passkey: someone is signing in, whatever the address is called. */
export function bringsCredential(shape, depth = 0) {
  if (shape?.type === 'array') return (shape.items || []).some((item) => bringsCredential(item, depth + 1));
  if (shape?.type !== 'object' || depth > 4) return false;
  return Object.entries(shape.properties || {}).some(
    ([key, child]) =>
      (CREDENTIAL.test(spaced(key)) && !['null', 'boolean'].includes(child?.type) && child?.format !== 'empty') ||
      bringsCredential(child, depth + 1),
  );
}

const ERROR_DETAIL = /^(stack|stack_?trace(_?string)?|trace_?back|sql_?message|exception)$/i;
/** .NET: { exception: { details: "System.NullReferenceException: ... at Shop.Orders.Get()" } } */
const IN_EXCEPTION = /^(details?|raw|text|message|source|class_?name)$/i;

/** Names of fields that show the app's own code in an error answer, such as "stack". */
export function detectErrorDetails(shape, prefix = 'body') {
  if (shape?.type === 'array') return (shape.items || []).flatMap((item) => detectErrorDetails(item, `${prefix}[]`));
  if (shape?.type !== 'object') return [];
  return Object.entries(shape.properties || {}).flatMap(([key, child]) => {
    const path = `${prefix}.${key}`;
    const text = child?.type === 'string' && child.format !== 'empty';
    const shows = (ERROR_DETAIL.test(key) && (text || child?.type === 'array')) || (key === 'trace' && child?.type === 'array');
    if (/^exception$/i.test(key) && child?.type === 'object') {
      const told = Object.entries(child.properties || {}).find(([name, one]) => IN_EXCEPTION.test(name) && one?.type === 'string' && one.format !== 'empty');
      if (told) return [`${path}.${told[0]}`];
    }
    return shows ? [path] : detectErrorDetails(child, path);
  });
}
