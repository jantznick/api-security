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
 *   unsure   something is there that we don't know. Never the basis of a finding
 */
export const SIGN_IN_WORDS = Object.freeze(['none', 'bearer', 'basic', 'cookie', 'api_key', 'user', 'unsure']);

const has = (text, parts) => parts.some((part) => text.includes(part));

const API_KEY_HEADERS = ['x-api-key', 'x-apikey', 'api-key', 'apikey', 'x-auth-token', 'x-access-token'];
const API_KEY_SCHEMES = ['apikey', 'api-key', 'token'];
const API_KEY_QUERY = ['api_key', 'api-key', 'apikey', 'access_token'];
const UNSURE_QUERY = ['key', 'token', 'auth', 'jwt', 'sig', 'signature'];
const MAYBE_HEADER = ['sign', 'token', 'key', 'auth', 'jwt'];

/** Sent by browsers and libraries whether or not anyone is signed in. */
const NOT_A_SIGN_IN = ['csrf', 'xsrf', 'antiforgery', 'idempotency', 'websocket', 'authority', 'callback-url'];
const EVERYDAY_COOKIES = [
  '_ga', '_gid', '_gcl', '_fb', '_hj', '_pk_', '_ym', '__utm', '__cf', '_cf', 'cf_', '__stripe', 'ajs_',
  'mp_', 'amp_', 'ph_', 'intercom', 'optanon', 'cookie', 'consent', 'theme', 'lang', 'locale', 'i18n',
];
const SESSION_COOKIE = ['sess', 'auth', 'token', 'jwt', 'identity', 'remember', 'aspnetcore.cookies'];
const VISITOR_COOKIE = ['anon', 'guest', 'visitor'];

function cookieWord(header) {
  let word = 'none';
  for (const pair of header.split(';')) {
    const at = pair.indexOf('=');
    const name = pair.slice(0, at).trim().toLowerCase();
    if (at < 1 || !name || !pair.slice(at + 1).trim()) continue;
    if (has(name, NOT_A_SIGN_IN) || EVERYDAY_COOKIES.some((start) => name.startsWith(start))) continue;
    const session = has(name, SESSION_COOKIE) || name === 'sid' || has(name.slice(-4), ['.sid', '_sid', '-sid']);
    if (session && !has(name, VISITOR_COOKIE)) return 'cookie';
    word = 'unsure';
  }
  return word;
}

function queryWord(query) {
  let word = 'none';
  for (const pair of query.split('&')) {
    const [rawName, value] = pair.split('=');
    const name = rawName.toLowerCase();
    if (!value || has(name, NOT_A_SIGN_IN)) continue;
    if (API_KEY_QUERY.includes(name)) return 'api_key';
    if (UNSURE_QUERY.includes(name) || name.endsWith('signature') || name.endsWith('token')) word = 'unsure';
  }
  return word;
}

/**
 * @param {{ headers?: Record<string, unknown>, url?: string, user?: unknown }} request
 *   url: the address with its query; user: whatever the app put on the request, if anything
 * @returns {string} one of SIGN_IN_WORDS
 */
export function observeSignIn({ headers = {}, url = '', user } = {}) {
  try {
    const sent = {};
    for (const [name, value] of Object.entries(headers || {})) {
      const text = String((Array.isArray(value) ? value.join('; ') : value) ?? '').trim();
      if (text) sent[name.toLowerCase()] = text;
    }

    const [scheme, credentials] = (sent.authorization || '').toLowerCase().split(/\s+/);
    if (credentials) {
      if (scheme === 'bearer' || scheme === 'basic') return scheme;
      if (API_KEY_SCHEMES.includes(scheme)) return 'api_key';
    }
    if (API_KEY_HEADERS.some((name) => sent[name])) return 'api_key';

    const at = String(url || '').indexOf('?');
    const query = at < 0 ? 'none' : queryWord(String(url).slice(at + 1).split('#')[0]);
    if (query === 'api_key') return 'api_key';
    const cookie = cookieWord(sent.cookie || '');
    if (cookie === 'cookie') return 'cookie';
    if (user) return 'user';

    const maybe = Object.keys(sent).some((name) => has(name, MAYBE_HEADER) && !has(name, NOT_A_SIGN_IN));
    return maybe || query === 'unsure' || cookie === 'unsure' ? 'unsure' : 'none';
  } catch {
    return 'unsure';
  }
}
