/**
 * What the fields in a body are, from their names and the formats the connector recognized.
 */

/** Words in a field name: "driverPhone" -> "driver phone", "card_number" -> "card number". */
const spaced = (name) =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();

/**
 * By name: only for a field that holds text or a number. `not` keeps out names that only sound like it.
 * There is no rule for email: connectors recognize one by its value, so a field called email
 * without that format is empty or something else.
 */
const NAME_RULES = [
  { re: /\bpass ?(word|wd)( hash)?$|\bpwd$/, category: 'password', severity: 'high', text: true },
  { re: /\bsecret\b|\bapi ?key\b|\bprivate ?key\b/, category: 'secret', severity: 'high', text: true },
  { re: /\bssn\b|\bsocial security\b/, category: 'ssn', severity: 'high' },
  { re: /\bcvv\b|\bcvc\b|\bcard number\b|\bcredit card$|\bpan$/, category: 'card', severity: 'high' },
  { re: /\bphone\b|\bmobile$|\btel\b/, category: 'phone', severity: 'medium' },
  {
    re: /\btoken$|\bjwt\b/,
    not: /\b(page|next|prev|cursor|continuation|sync|csrf|xsrf|cancel|push|device)\b/,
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
];

/** Connectors that decide locally send `format` instead of a value. */
const FORMAT_RULES = {
  email: { category: 'email', severity: 'medium' },
  phone: { category: 'phone', severity: 'medium' },
  ssn: { category: 'ssn', severity: 'high' },
  jwt: { category: 'jwt', severity: 'medium' },
  card: { category: 'card', severity: 'high' },
};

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
  if (category === 'ssn' && /\btax\b/.test(name)) return false;
  if (category === 'phone' || category === 'ssn') return OTHER_NUMBER.test(name) || /\bnumber$/.test(name);
  return category === 'card' && OTHER_NUMBER.test(name) && !MONEY_NAME.test(name);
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

/** The connector looked at the value: nothing in it to protect. */
const NOTHING_IN_IT = new Set(['masked', 'empty']);

/** Long numbers that are no card. Counted to tell a field of cards from a field of ids, never shown. */
export const LONG_NUMBER = 'long_number';

/**
 * Walk a body shape and emit signal descriptors.
 * @returns {Array<{ type: string, fieldPath: string, category: string, severity: string, byValue: boolean }>}
 */
export function detectSensitiveFields(shape, prefix = 'body') {
  const signals = [];
  if (!shape || typeof shape !== 'object') return signals;

  if (shape.type === 'object' && shape.properties) {
    for (const [key, child] of Object.entries(shape.properties)) {
      const path = `${prefix}.${key}`;
      const add = ({ category, severity }, byValue) =>
        signals.push({ type: 'sensitive_field', fieldPath: path, category, severity, byValue });
      const name = spaced(key);
      const format = child?.format;
      // `sent`: the caller had just sent this very value, so getting it back tells them nothing new.
      // A password is the exception: no answer needs one.
      const theirOwn = (category) => child?.sent === true && category !== 'password';
      if (format === 'digits') signals.push({ type: LONG_NUMBER, fieldPath: path, category: LONG_NUMBER, severity: 'info', byValue: true });
      if (!NOTHING_IN_IT.has(format)) {
        const byValue =
          (Object.hasOwn(FORMAT_RULES, format ?? '') && FORMAT_RULES[format]) ||
          (child?.sample !== undefined && VALUE_RULES.find((rule) => rule.test(child.sample)));
        const byName = NAME_RULES.find(
          (rule) =>
            rule.re.test(name) &&
            !rule.not?.test(name) &&
            // hasPassword: true says something about a password, tokenCount: 3 about tokens.
            (rule.text ? child?.type === 'string' : ['string', 'integer', 'number'].includes(child?.type)),
        );
        const otherNumber = byValue && byName?.category !== byValue.category && isOtherNumber(byValue.category, name);
        if (byValue && !otherNumber && !theirOwn(byValue.category)) add(byValue, true);
        if (byName && byName.category !== byValue?.category && !theirOwn(byName.category)) add(byName, false);
      }
      signals.push(...detectSensitiveFields(child, path));
    }
  }

  if (shape.type === 'array' && Array.isArray(shape.items)) {
    // users[0].email and users[1].email are one field.
    for (const item of shape.items) signals.push(...detectSensitiveFields(item, `${prefix}[]`));
  }

  return signals;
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

const ERROR_DETAIL = /^(stack|stack_?trace|traceback|sql_?message|exception)$/i;

/** Names of fields that show the app's own code in an error answer, such as "stack". */
export function detectErrorDetails(shape, prefix = 'body') {
  if (shape?.type === 'array') return (shape.items || []).flatMap((item) => detectErrorDetails(item, `${prefix}[]`));
  if (shape?.type !== 'object') return [];
  return Object.entries(shape.properties || {}).flatMap(([key, child]) => {
    const path = `${prefix}.${key}`;
    const text = child?.type === 'string' && child.format !== 'empty';
    const shows = (ERROR_DETAIL.test(key) && (text || child?.type === 'array')) || (key === 'trace' && child?.type === 'array');
    return shows ? [path] : detectErrorDetails(child, path);
  });
}
