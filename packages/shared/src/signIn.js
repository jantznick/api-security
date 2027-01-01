import { readSignInRules } from './signInRules.js';

/**
 * How the caller of one request signed in, as one word. Only the word is ever sent.
 * The same rules exist in every connector; fixtures/sign-in.json keeps them the same.
 *
 *   none     nothing that looks like a sign-in
 *   bearer   Authorization: Bearer
 *   basic    Authorization: Basic
 *   api_key  a known API key header, or a key in the web address
 *   cookie   a cookie whose name looks like a session
 *   user     the app itself says there is a user (req.user)
 *   custom   a header or cookie that the customer named as a sign-in, see signInRules.js
 *   unsure   something is there that we don't know. Never the basis of a finding
 */
export const SIGN_IN_WORDS = Object.freeze(['none', 'bearer', 'basic', 'cookie', 'api_key', 'user', 'custom', 'unsure']);

const has = (text, parts) => parts.some((part) => text.includes(part));

const API_KEY_HEADERS = ['x-api-key', 'x-apikey', 'api-key', 'apikey', 'x-auth-token', 'x-access-token'];
const API_KEY_SCHEMES = ['apikey', 'api-key', 'token'];
const API_KEY_QUERY = ['api_key', 'api-key', 'apikey', 'access_token'];
const UNSURE_QUERY = ['key', 'token', 'auth', 'jwt', 'sig', 'signature'];
/** Whole words in a header name, so x-design-version is not a signature. */
const MAYBE_WORDS = [
  'sign', 'signed', 'signature', 'key', 'apikey', 'jwt', 'user', 'userid', 'username', 'cert', 'certificate',
  'principal', 'license', 'licence', 'credential', 'credentials', 'identity', 'sid',
];
/** Also as a part of a word: x-authtoken, x-sessionid. */
const MAYBE_PARTS = ['token', 'auth', 'session', 'secret', 'passw', 'init-data', 'dpop'];
/** Added by hosts to every request. */
const HOST_HEADERS = ['x-vercel-', 'sec-'];
/** Words in names of headers that are often long, but say nothing about who is calling. */
const NOT_ABOUT_WHO = [
  'accept', 'agent', 'ua', 'trace', 'traceparent', 'tracestate', 'traceid', 'baggage', 'span', 'b3', 'request', 'correlation', 'id',
  'etag', 'match', 'range', 'referer', 'origin', 'url', 'uri', 'path', 'host', 'forwarded', 'via', 'version', 'build', 'content',
  'digest', 'tree', 'action', 'rsc', 'cookie', 'sentry', 'newrelic', 'datadog', 'fingerprint', 'device', 'client',
];
const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;

/** What web apps send when there is no sign-in: "Bearer null", or a user name and password that are empty. */
const NO_VALUE = ['null', 'undefined', 'none', 'nil', 'false', 'nan', '[object', 'og=='];

/** Sent by browsers and libraries whether or not anyone is signed in. */
const NOT_A_SIGN_IN = ['csrf', 'xsrf', 'antiforgery', 'idempotency', 'websocket', 'authority', 'callback-url', 'user-agent'];
const EVERYDAY_COOKIES = [
  '_ga', '_gid', '_gcl', '_fb', '_hj', '_pk_', '_ym', '__utm', '__cf', '_cf', 'cf_', '__stripe', 'ajs_',
  'mp_', 'amp_', 'ph_', 'intercom', 'hubspot', 'messagesutk', 'optanon', 'cookie', 'consent', 'theme', 'lang', 'locale', 'i18n',
];
const SESSION_COOKIE = ['session', 'sessid', 'auth', 'token', 'jwt', 'identity', 'remember', 'aspnetcore.cookies'];
const VISITOR_COOKIE = ['anon', 'guest', 'visitor'];

/** An id of a visit, a device or an ad click. "user_id" could be a sign-in, "assessment_id" is not. */
const isPlainId = (name) => /[._-]id$/.test(name) && !/user|account|acct|member|customer|client|login|emp|person|uid/.test(name);

const NO_RULES = readSignInRules();

const isValue = (text) => text !== '' && !NO_VALUE.includes(text.toLowerCase().split(/\s+/)[0]);
/** An author is not a sign-in, and "unauth" says there is none. "authorized" stays. */
const withoutAuthor = (name) => name.replaceAll('authoriz', 'authz').replaceAll('author', '').replaceAll('unauth', '');

function cookieWord(header, rules) {
  let word = 'none';
  for (const pair of header.split(';')) {
    const at = pair.indexOf('=');
    if (at < 1 || !isValue(pair.slice(at + 1).trim())) continue;
    const fullName = pair.slice(0, at).trim().toLowerCase();
    const said = rules.names.get(`cookie ${fullName}`);
    if (said) return 'custom';
    const name = withoutAuthor(fullName.replace(/^__(host|secure)-/, ''));
    if (said === false || word === 'cookie' || !name) continue;
    if (has(name, NOT_A_SIGN_IN) || EVERYDAY_COOKIES.some((start) => name.startsWith(start))) continue;
    const session = has(name, SESSION_COOKIE) || /(^|[._-])(sess|sid$)/.test(name);
    if (session && !has(name, VISITOR_COOKIE) && !rules.off.has('cookie')) word = 'cookie';
    // Names that start with _ belong to analytics and ads.
    else if (session || !(name.startsWith('_') || isPlainId(name))) word = 'unsure';
  }
  return word;
}

function queryWord(query) {
  let word = 'none';
  for (const pair of query.split('&')) {
    const [rawName, value] = pair.split('=');
    const name = rawName.toLowerCase();
    if (!value || !isValue(value) || has(name, NOT_A_SIGN_IN)) continue;
    if (API_KEY_QUERY.includes(name)) return 'api_key';
    if (UNSURE_QUERY.includes(name) || name.endsWith('signature') || name.endsWith('token')) word = 'unsure';
  }
  return word;
}

const GUEST = /^(anon(ymous)?|guest|visitor)\b/i;
const WHO = ['id', '_id', 'uid', 'sub', 'email', 'username', 'userId', 'user_id', 'login', 'name'];

/** What the app itself says. Some apps give every visitor a user, such as { role: 'guest' }. */
function userWord(user) {
  if (!user) return 'none';
  if (typeof user !== 'object') return GUEST.test(String(user)) ? 'none' : 'user';
  const off = [user.isAuthenticated, user.authenticated].includes(false);
  const guest = [user.isAnonymous, user.anonymous, user.isGuest, user.guest].includes(true);
  const words = ['role', 'roles', 'type', 'kind', 'name', 'username'].flatMap((name) => user[name] ?? []);
  if (off || guest || words.some((word) => typeof word === 'string' && GUEST.test(word))) return 'none';
  return WHO.some((name) => user[name] !== undefined && user[name] !== null) ? 'user' : 'unsure';
}

const maybeHeader = (name) => {
  if (has(name, NOT_A_SIGN_IN) || HOST_HEADERS.some((start) => name.startsWith(start))) return false;
  const plain = withoutAuthor(name);
  return has(plain, MAYBE_PARTS) || plain.split(/[-_.]/).some((word) => MAYBE_WORDS.includes(word));
};

/** A long value that was made by a computer, such as a signature, under a name that we don't know. */
function maybeValue(name, value) {
  if (value.length < 32 || HOST_HEADERS.some((start) => name.startsWith(start))) return false;
  if (/^eyJ[\w-]+\.[\w-]+\./.test(value)) return true;
  if (name.split(/[-_.]/).some((word) => NOT_ABOUT_WHO.includes(word))) return false;
  const runs = value.replace(UUID, ' ').match(/[A-Za-z0-9+/_-]{32,}/g) || [];
  return runs.some((run) => run.replace(/\D/g, '').length >= 4 && run.replace(/[^A-Za-z]/g, '').length >= 4);
}

/**
 * @param {{ headers?: Record<string, unknown>, url?: string, user?: unknown }} request
 *   url: the address with its query; user: whatever the app put on the request, if anything
 * @param {ReturnType<typeof readSignInRules>} [rules] what the customer says; goes before our own rules
 * @returns {string} one of SIGN_IN_WORDS
 */
export function observeSignIn({ headers = {}, url = '', user } = {}, rules = NO_RULES) {
  try {
    const sent = {};
    for (const [name, value] of Object.entries(headers || {})) {
      const text = String((Array.isArray(value) ? value.join('; ') : value) ?? '').trim();
      if (isValue(text)) sent[name.toLowerCase()] = text;
    }

    const [scheme, credentials] = (sent.authorization || '').toLowerCase().split(/\s+/);
    if (credentials && !isValue(credentials)) delete sent.authorization;
    for (const [rule, signIn] of rules.names) {
      const [place, name] = rule.split(' ');
      if (place !== 'header' || !sent[name]) continue;
      if (signIn) return 'custom';
      delete sent[name];
    }
    const cookie = cookieWord(sent.cookie || '', rules);
    if (cookie === 'custom') return 'custom';

    const on = (kind) => !rules.off.has(kind);
    if (sent.authorization && credentials) {
      if ((scheme === 'bearer' || scheme === 'basic') && on(scheme)) return scheme;
      if (API_KEY_SCHEMES.includes(scheme) && on('api_key')) return 'api_key';
    }
    if (API_KEY_HEADERS.some((name) => sent[name]) && on('api_key')) return 'api_key';

    const at = String(url || '').indexOf('?');
    let query = at < 0 ? 'none' : queryWord(String(url).slice(at + 1).split('#')[0]);
    if (query === 'api_key') {
      if (on('api_key')) return 'api_key';
      query = 'unsure';
    }
    if (cookie === 'cookie') return 'cookie';
    const known = userWord(user);
    if (known === 'user') return 'user';

    const unsure = [query, cookie, known].includes('unsure') || Object.entries(sent).some(([name, value]) => maybeHeader(name) || maybeValue(name, value));
    return unsure ? 'unsure' : 'none';
  } catch {
    return 'unsure';
  }
}
