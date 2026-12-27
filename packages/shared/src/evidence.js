/**
 * How much an answer proves. The checks in findings.js use this to tell a leak from a sign-in page, a
 * card from a barcode and a customer from a restaurant. "We can't tell" is a good answer here: it is
 * better than a wrong warning.
 */
import { wordsOf } from './secrets.js';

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

/** In a list at the top of an answer, or a map by number: "response.body[].email", "response.body.rows.{id}.email". One's own data isn't. */
export const inListOfRecords = (fieldPath) => /^response\.body(\[\]|\.\{id\}\.|\.[^.[]+(\[\]|\.\{id\})\.)/.test(fieldPath);

/** A token per record: nobody lists other people's tokens on purpose, so the name is enough. */
const isTokenInList = ({ fieldPath, category }) =>
  category === 'token' && inListOfRecords(fieldPath) && /\b(session|access|refresh|auth|bearer|login|id) token$/.test(wordsOf(fieldPath.split('.').pop()).join(' '));

/** A cart belongs to whoever filled it: its token is theirs, and changing it needs no sign-in. */
const CART = new Set(['cart', 'carts', 'basket', 'baskets', 'checkout', 'checkouts', 'wishlist', 'wishlists']);
export const isCart = (path) => about(path, CART);

const MONEY = new Set(['card', 'cards', 'cc', 'pan', 'payment', 'payments', 'credit', 'debit', 'billing', 'wallet', 'wallets']);
const about = (text, set) => wordsOf(text).some((word) => set.has(word));
const count = (field) => (field.notSignedIn || 0) + (field.signedIn || 0) + (field.unsure || 0);

/** Whoever signs in gets their own token and profile, not a list. In GraphQL only the field says so. */
export function isOwnData({ fieldPath, category }, method, path) {
  const isPost = String(method).toUpperCase() === 'POST';
  return (
    !inListOfRecords(fieldPath) &&
    (isSignInEndpoint(method, path) ||
      (isCart(path) && ['token', 'jwt'].includes(category)) || (isPost && fieldPath.split('.').slice(0, -1).some(saysSignIn)))
  );
}

/**
 * The fields that say something, each with `sure` and `ownData`. About 1 in 30 long numbers looks like a card by
 * chance. So a card counts when its name or the address is about payment, or when nearly every long
 * number in that field is one; then it is still not sure.
 *
 * @param {object[]} fields one entry per field and category
 * @param {object} [responseSchema] for the names next to a number: a cvv says that it is a card
 */
export function weighFields(fields, method, path, responseSchema) {
  const names = namesIn(responseSchema).map((name) => wordsOf(name).join(' '));
  const isPayment = about(path, MONEY) || names.some((name) => /\b(cvv2?|cvc2?|card|exp(iry|iration)? ?(month|year))\b/.test(name));
  const long = new Map(fields.filter((f) => f.category === 'long_number').map((f) => [f.fieldPath, count(f)]));
  return fields.flatMap((field) => {
    if (field.category === 'long_number' || !counts(field, path, responseSchema)) return [];
    const one = { ...field, ownData: isOwnData(field, method, path) };
    // The way it is written, or the text around it, said so already. Unless most numbers here are none.
    if (field.category === 'card_number') {
      return count(field) >= (long.get(field.fieldPath) || 0) ? [{ ...one, category: 'card', sure: true }] : [];
    }
    // Every shop has an address, so its form isn't enough.
    if (isStreet(field)) return [{ ...one, sure: Boolean(field.byValue) && isSomeonesAddress(field, path, responseSchema) }];
    if (field.category !== 'card' || !field.byValue) return [{ ...one, sure: Boolean(field.byValue) || isTokenInList(field) }];
    if (isPayment || about(field.fieldPath, MONEY)) return [{ ...one, sure: true }];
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
  'beneficiary', 'policyholder', 'caller', 'callers', 'callee', 'claimant', 'claimants', 'witness', 'witnesses', 'victim', 'victims',
  'renter', 'renters', 'volunteer', 'volunteers', 'debtor', 'payee', 'borrower', 'defendant', 'plaintiff', 'voter', 'voters',
];
/** Only in an address: a restaurant also has a `contact` and an `owner`. */
const PEOPLE = [
  ...PERSON, 'staff', 'contacts', 'lead', 'leads', 'owner', 'owners', 'profile', 'profiles', 'account', 'accounts',
  'order', 'orders', 'booking', 'bookings', 'reservation', 'invoice', 'invoices', 'appointment', 'delivery', 'deliveries',
];
const PEOPLE_FIELDS =
  /\b((first|last|full|middle|given|family|maiden) ?name|surname|birth|dob|gender|nationality|passport|salary|diagnosis|marital|ssn|next of kin|(account|card) ?holder|home address|birth ?place|place of birth)\b/;
/** Of someone with a page in an encyclopedia: their birthday is on it. */
const FAMOUS = /\b(biography|known for|filmography|discography|deathday|died|date of death|wikipedia|imdb|jersey|political party)\b/;
const isOneOf = (words) => (word) => words.some((one) => word === one || (one.length >= 6 && (word.startsWith(one) || word.endsWith(one))));

/** guests: 120 is a number of people, not people. */
const isAmountOf = (name, child) => ['integer', 'number'].includes(child?.type) && /s$/i.test(name);

function namesIn(schema, found = [], depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 12 || found.length > 500) return found;
  for (const [name, child] of Object.entries(schema.properties || {})) {
    if (!isAmountOf(name, child)) found.push(name);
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
  if (given.some((f) => ['ssn', 'token', 'jwt', 'passport', 'license', 'health'].includes(f.category) || (isStreet(f) && f.sure && !isCart(pathTemplate)) || (f.category === 'card' && f.sure))) return true;
  if (given.some((f) => f.category === 'bank') && !isPaidHere(pathTemplate)) return true;
  const names = [...namesIn(responseSchema), ...given.flatMap((f) => f.fieldPath.replace(/^response\.body/, '').split('.'))];
  if (names.some((name) => FAMOUS.test(wordsOf(name).join(' ')))) return false;
  if (names.some((name) => PEOPLE_FIELDS.test(wordsOf(name).join(' ')))) return true;
  const path = pathTemplate.split('/').filter((part) => !isPlaceholder(part));
  return names.flatMap(wordsOf).some(isOneOf(PERSON)) || path.flatMap(wordsOf).some(isOneOf(PEOPLE));
}

/** Something next to a birth date that nobody publishes about a player or an author. */
const PRIVATE = [...PERSON, ...PEOPLE].filter((word) => !/^(drivers?|person|persons|people|staff|owners?)$/.test(word));
export const isPrivatePerson = (path, given, schema) => {
  const names = [...namesIn(schema), ...given.flatMap((f) => f.fieldPath.split('.').slice(2))];
  const parts = path.split('/').filter((part) => !isPlaceholder(part));
  return [...names, ...parts].flatMap(wordsOf).some(isOneOf(PRIVATE)) || names.some((name) => /\b(birth ?place|place of birth|gender|marital|ssn|passport|next of kin|(home|mailing) address)\b/.test(wordsOf(name).join(' ')));
};

/** Whoever wants to be paid shows an account number. */
const GETS_PAID = new Set('donate donation donations imprint impressum contact company about payment pay settings config public'.split(' '));
export const isPaidHere = (path) => about(path, GETS_PAID);

const lastName = (fieldPath) => wordsOf(fieldPath.split('.').pop()).join(' ');
const isStreet = ({ category, fieldPath }) => category === 'pii' && !/dob$|birth/.test(lastName(fieldPath).replace(/ /g, ''));
const saysPerson = (path, names) =>
  names.some((name) => PEOPLE_FIELDS.test(wordsOf(name).join(' '))) || names.flatMap(wordsOf).some(isOneOf(PERSON)) ||
  path.split('/').filter((part) => !isPlaceholder(part)).flatMap(wordsOf).some(isOneOf(PEOPLE));

const isSomeonesAddress = ({ fieldPath }, path, schema) =>
  /\b(home|shipping|billing|delivery|mailing|residential|default)\b/.test(wordsOf(fieldPath).join(' ')) ||
  saysPerson(path, [...fieldPath.split('.').slice(2, -1), ...siblingsOf(schema, fieldPath)]);

/** The names of the fields next to this one. */
function siblingsOf(schema, fieldPath) {
  let here = schema;
  for (const part of fieldPath.replace(/^response\.body/, '').replace(/\[\]/g, '.[]').split('.').filter(Boolean).slice(0, -1)) {
    here = part === '[]' ? here?.items : here?.properties?.[part];
  }
  return Object.entries(here?.properties || {}).filter(([name, child]) => !isAmountOf(name, child)).map(([name]) => name);
}

/** Every pharmacy lists medications, and every garage has a diagnosis. */
const HEALTH_OF_SOMEONE = /\b(lab results?|blood (type|group)|medical (record|history)s?|hiv status)$/;
/** Whether a field says anything at all, given what is next to it. */
export const counts = ({ category, fieldPath, byValue }, path, schema) => {
  // A signed request shows its key id; the secret behind it stays where it is.
  if (category === 'secret' && !byValue && /\b(api|access) ?key( id)?$/.test(lastName(fieldPath))) {
    const next = siblingsOf(schema, fieldPath).map((name) => wordsOf(name).join(' '));
    return !(next.includes('signature') && next.some((name) => /^(timestamp|expires?|expiry|nonce)$/.test(name)));
  }
  if (byValue || !['health', 'license', 'passport', 'bank'].includes(category)) return true;
  if (about(path, TEXTS)) return false;
  return category !== 'health' || HEALTH_OF_SOMEONE.test(lastName(fieldPath)) || saysPerson(path, [...fieldPath.split('.').slice(2, -1), ...siblingsOf(schema, fieldPath).filter((name) => name !== fieldPath.split('.').pop())]);
};

/**
 * A token that lets its reader in, in an answer to someone who is signed in: their own, or somebody
 * else's? From here nobody can tell. Not for a POST, which can make one for the caller.
 */
const LETS_IN = /^((user|my|the) )?(access|auth|refresh|session|bearer|api|login|id|oauth|authentication) tokens?$|^(jwt|bearer)$/;
const ONE_USE = /\b(realtime|socket|ws|websocket|chat|video|call|room|rooms|stream|streams|live|upload|uploads|push|csrf|xsrf|captcha)\b/;
export const isTokenForSignedIn = (field, method, path) =>
  ['token', 'jwt'].includes(field.category) && method !== 'POST' && field.signedIn > 0 && !isTokenInList(field) &&
  !isOwnData(field, method, path) && !ONE_USE.test(wordsOf(path).join(' ')) &&
  (LETS_IN.test(lastName(field.fieldPath)) || field.category === 'jwt');

/** Next to the settings of another service, a token is a key to that service. */
const OTHER_SERVICE = /\b(account sid|instance url|shop (domain|url)|store (hash|url)|api (url|base|endpoint)|base url|workspace id|merchant id|phone number id|bot id|webhook url|smtp|sender id)\b/;
export const isKeyToOtherService = ({ fieldPath }, path, schema) =>
  siblingsOf(schema, fieldPath).some((name) => OTHER_SERVICE.test(wordsOf(name).join(' '))) || /\b(integrations?|connectors?|connections?|credentials)\b/.test(wordsOf(path).join(' '));

/** A user name and password with an end, such as for a video call: made for the caller. Not in a list of them. */
export const mayExpire = ({ fieldPath, category, byValue }, schema) => {
  if (category !== 'password' || byValue || inListOfRecords(fieldPath)) return false;
  const names = siblingsOf(schema, fieldPath).map((name) => wordsOf(name).join(' '));
  return names.some((name) => /^(ttl|lifetime|valid (until|for|to)|expir(es|y|ation)( (at|in|on|date|time))?)$/.test(name)) &&
    names.some((name) => /^(user ?name|user|login)$/.test(name)) && !names.some((name) => /^(id|email|roles?|created at)$/.test(name));
};

/**
 * Again and again someone without a sign-in got in right after another one was refused: then those who
 * got in may have shown something we don't recognize. Refusals before anyone got in don't say that, and
 * neither does a sign-in that was fixed once or twice and broke again.
 */
export const mayHaveOwnCheck = ({ ok, turns }) => turns >= 3 && turns * 10 >= ok;

/** People or places that want to be found: a phone number there is on a website, too. */
const LISTED = new Set(`
listing listings clinic clinics agency agencies restaurant restaurants venue venues hotel hotels store stores shop shops
location locations branch branches office offices business businesses company companies organization organizations dealer dealers
congress parliament senate legislators representatives officials politicians mayors actors players athletes artists authors
speakers directory agents realtors doctors lawyers events vendors suppliers partners schools universities churches museums
`.split(/\s+/).filter(Boolean));
export const isListing = (path) => about(path, LISTED);

/** Texts of the app itself in some language: "password" is a label there. */
const TEXTS = new Set('locale locales i18n l10n translation translations lang langs language languages strings labels dictionary glossary'.split(' '));

const SETS_UP_2FA = /\b(2fa|mfa|totp|otp|two factor|authenticator)\b/;
const SETTING_UP = /\b(set ?up|enroll?|enable|generate|register|new|secret|qr|qrcode|activate|start|begin|init|provision|recovery|backup|regenerate)\b/;
/** Sent to someone's own mailbox or phone, to prove that it is theirs. The answer must not hold it, too. */
const SENT_ELSEWHERE = /\b(otp|one time|verification code|(sms|login|verify|email) code|(reset|confirm|confirmation|verification|verify|magic|unlock|activation)( password)? (token|key|link)|reset token|cvv2?|cvc2?)\b/;
const MADE_NOW = /\b(create|generate|rotate|regenerate|new|add|issue|register|login|sign ?(in|up)|enable|setup)\b/;

/** A secret for whoever just made it, shown once: a new API key, setting up two-factor sign-in. */
function isShownOnce({ fieldPath, category }, method, path) {
  if (category === 'password' || inListOfRecords(fieldPath)) return false;
  const words = wordsOf(path.replace(/\{[^}]*\}/g, ' ')).join(' ');
  if (SETS_UP_2FA.test(words) && SETTING_UP.test(words)) return true;
  if (method !== 'POST') return false;
  if (SENT_ELSEWHERE.test(wordsOf(fieldPath).join(' '))) return /\b(verify|validate|check|confirm)\b/.test(words) && /token$/i.test(fieldPath);
  return !/\b(graphql|gql)\b/.test(words) || MADE_NOW.test(wordsOf(fieldPath).join(' '));
}

/** The fields nobody should get, not even someone who is signed in: passwords, keys, one-time codes. */
export const secretFields = (fields, method, path) =>
  fields.filter(
    (field) =>
      (field.category === 'password' && (field.byValue || !about(path, TEXTS))) ||
      (field.category === 'secret' && !isShownOnce(field, method, path)) ||
      isTokenInList(field),
  );

const FOR_BROWSERS = /\b(config|configuration|init|settings|env|public|bootstrap|client|maps?|recaptcha|firebase|algolia|search|pusher|analytics|segment|mapbox|places)\b/;
/** An API key that a web page loads for itself, such as one for a map, can't be told from a secret one. */
export const maybeForBrowsers = ({ fieldPath, category, byValue }, path) => {
  const name = wordsOf(fieldPath.split('.').pop()).join(' ');
  return category === 'secret' && !byValue && /\b(api|app) ?key$/.test(name) && FOR_BROWSERS.test(`${wordsOf(path).join(' ')} ${name}`);
};
