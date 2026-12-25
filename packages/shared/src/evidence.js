/**
 * How much an answer proves. The checks in findings.js use this to tell a leak from a sign-in page, a
 * card from a barcode and a customer from a restaurant. "We can't tell" is a good answer here: it is
 * better than a wrong warning.
 */

/** "resetPassword_v2" -> ["reset", "password", "v2"] */
const wordsOf = (text) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const isPlaceholder = (part) => /^[{:]/.test(part);

/** Where nobody can be signed in yet, or where someone signs out. */
const SIGN_IN =
  /\b(log ?(in|on|out|off)|sign ?(in|on|up|out|off)|authenticate|register|registration|forgot|(reset|forgot|forgotten|change|new) password|password (reset|forgot)|reset links?|magic (link|login)|(verify|confirm) (e ?)?mail|refresh token|token refresh|2fa|mfa|otp|totp|passkeys?|webauthn)\b/;
/** Records about signing in are data like any other. */
const ABOUT_SIGN_IN = /\b(attempts?|histor(y|ies)|logs?|events?|audits?|reports?|stats|statistics|exports?)\b/;
/** Only as the last part of the address: /oauth/token, but not /token/{id}/revoke. */
const SIGN_IN_ENDS = new Set(['token', 'refresh', 'reset', 'activate']);
/** Everything about signing in lives below these. */
const SIGN_IN_AREA = new Set(['auth', 'oauth', 'oauth2', 'sso', 'oidc', 'saml', 'authentication', 'authn']);
const WITH_A_CODE = /\b(callback|verify|confirm|activate|magic|reset|invite|invitation)\b/;
/** What can be deleted or changed while signing out or setting a new password. */
const ENDS_IT = /\b(log ?(out|off)|sign ?(out|off)|sessions?|password)\b/;

const saysSignIn = (part) => {
  const text = wordsOf(part).join(' ');
  return SIGN_IN.test(text) && !ABOUT_SIGN_IN.test(text);
};

/** Where people sign in, sign up or reset a password: nobody can be signed in yet. */
export function isSignInEndpoint(method, pathTemplate) {
  const verb = String(method).toUpperCase();
  const all = String(pathTemplate || '').split('/').filter(Boolean);
  const parts = [...all];
  // A code or provider may follow the name: /reset-password/{token}, /auth/callback/google.
  while (parts.length && isPlaceholder(parts[parts.length - 1])) parts.pop();
  if (!parts.length) return false;
  const last = wordsOf(parts[parts.length - 1]).join(' ');
  const text = parts.map((part) => wordsOf(part).join(' ')).join(' ');
  if (['PUT', 'PATCH', 'DELETE'].includes(verb)) return ENDS_IT.test(last) && !parts.some(isPlaceholder);
  if (/^sessions?$/.test(last)) return verb === 'POST';
  if (SIGN_IN_ENDS.has(last)) return true;
  // After /login/{id}/ comes something about one login.
  const free = (at) => !parts.slice(at + 1).some(isPlaceholder);
  if (parts.some((part, at) => saysSignIn(part) && free(at) && !ABOUT_SIGN_IN.test(last))) return true;
  // /auth/{provider} is a way to sign in, /auth/users/{id} is someone's record.
  const isWayIn = (at) => WITH_A_CODE.test(text) || !all.slice(at + 2).some(isPlaceholder);
  return parts.some((part, at) => SIGN_IN_AREA.has(part.toLowerCase()) && isWayIn(at));
}

/** In a list at the top of an answer: "response.body[].email", "response.body.rows[].email". One's own data isn't. */
export const inListOfRecords = (fieldPath) => /^response\.body(\.[^.[]+)?\[\]/.test(fieldPath);

const MONEY = new Set(['card', 'cards', 'cc', 'pan', 'payment', 'payments', 'credit', 'debit', 'billing', 'wallet', 'wallets']);
const about = (text, set) => wordsOf(text).some((word) => set.has(word));
const count = (field) => (field.notSignedIn || 0) + (field.signedIn || 0) + (field.unsure || 0);

/** Whoever signs in gets their own token and profile, not a list. In GraphQL only the field says so. */
export function isOwnData({ fieldPath }, method, path) {
  const isPost = String(method).toUpperCase() === 'POST';
  return (
    !inListOfRecords(fieldPath) &&
    (isSignInEndpoint(method, path) || (isPost && fieldPath.split('.').slice(0, -1).some(saysSignIn)))
  );
}

/**
 * The fields that say something, each with `sure` and `ownData`. About 1 in 30 long numbers looks like a card by
 * chance. So a card counts when its name or the address is about payment, or when nearly every long
 * number in that field is one; then it is still not sure.
 *
 * @param {object[]} fields one entry per field and category
 */
export function weighFields(fields, method, path) {
  const long = new Map(fields.filter((f) => f.category === 'long_number').map((f) => [f.fieldPath, count(f)]));
  return fields.flatMap((field) => {
    if (field.category === 'long_number') return [];
    const one = { ...field, ownData: isOwnData(field, method, path) };
    if (field.category !== 'card' || !field.byValue) return [{ ...one, sure: Boolean(field.byValue) }];
    if (about(field.fieldPath, MONEY) || about(path, MONEY)) return [{ ...one, sure: true }];
    const cards = count(field);
    const likely = cards >= 3 && cards / (cards + (long.get(field.fieldPath) || 0)) >= 0.9;
    return likely ? [{ ...one, sure: false }] : [];
  });
}

/** A person, whether an address or a field is called so. */
const PERSON = [
  'user', 'users', 'person', 'persons', 'people', 'customer', 'client', 'clients', 'patient', 'member', 'employee',
  'driver', 'drivers', 'subscriber', 'student', 'teacher', 'tenant', 'tenants', 'passenger', 'candidate', 'applicant',
  'resident', 'donor', 'donors', 'buyer', 'buyers', 'guest', 'guests', 'visitor', 'recipient', 'participant', 'attendee',
  'beneficiary', 'policyholder',
];
/** Only in an address: a restaurant also has a `contact` and an `owner`. */
const PEOPLE = [
  ...PERSON, 'staff', 'contacts', 'lead', 'leads', 'owner', 'owners', 'profile', 'profiles', 'account', 'accounts',
  'order', 'orders', 'booking', 'bookings', 'reservation', 'invoice', 'invoices', 'appointment', 'delivery', 'deliveries',
];
const PEOPLE_FIELDS =
  /\b((first|last|full|middle|given|family|maiden) ?name|surname|birth|dob|gender|nationality|passport|salary|diagnosis|marital|ssn|next of kin)\b/;
const isOneOf = (words) => (word) => words.some((one) => word === one || (one.length >= 6 && (word.startsWith(one) || word.endsWith(one))));

function namesIn(schema, found = [], depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 12 || found.length > 500) return found;
  for (const [name, child] of Object.entries(schema.properties || {})) {
    found.push(name);
    namesIn(child, found, depth + 1);
  }
  if (schema.items) for (const one of [schema.items].flat()) namesIn(one, found, depth + 1);
  return found;
}

/**
 * Is this about people? A restaurant has an email, a phone and an address too, and wants them read.
 * The address of the endpoint, the field names around it or the kind of data has to say so.
 */
export function isAboutPeople({ pathTemplate, responseSchema }, given) {
  if (given.some((f) => ['ssn', 'token', 'jwt'].includes(f.category) || (f.category === 'card' && f.sure))) return true;
  const names = [...namesIn(responseSchema), ...given.flatMap((f) => f.fieldPath.replace(/^response\.body/, '').split('.'))];
  if (names.some((name) => PEOPLE_FIELDS.test(wordsOf(name).join(' ')))) return true;
  const path = pathTemplate.split('/').filter((part) => !isPlaceholder(part));
  return names.flatMap(wordsOf).some(isOneOf(PERSON)) || path.flatMap(wordsOf).some(isOneOf(PEOPLE));
}

/**
 * Many callers "without sign-in" were refused at the same endpoint: then those who got in may have
 * shown something we don't recognize.
 */
export const mayHaveOwnCheck = ({ ok, refused }) => refused > 0 && refused * 10 >= ok;
