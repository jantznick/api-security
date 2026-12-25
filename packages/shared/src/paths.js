import { PATH_WORDS } from './pathWords.js';

/** Sent instead of a path when the app has no route for it. */
export const UNMATCHED = 'unmatched';

const WORDS = new Set(PATH_WORDS.split(/\s+/).filter(Boolean));
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const isWord = (part) => part === '' || /^v\d{1,3}$/.test(part) || WORDS.has(part);

function cleanSegment(raw, previous) {
  let segment = raw.split(';')[0]; // some servers put a session ID there: /cart;jsessionid=1A2B
  try {
    segment = decodeURIComponent(segment);
  } catch {
    /* broken escapes: not a word, so it is replaced below */
  }
  if (segment === '') return '';
  if (/^\d+$/.test(segment)) return '{id}';
  if (UUID.test(segment)) return '{uuid}';
  if (segment.includes('@')) return '{email}';
  const parts = segment
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[-_.]/);
  // After a collection comes one of its items: in /shops/city-store the second part is a name.
  const isName = parts.length > 1 && /s$/i.test(previous);
  return parts.every(isWord) && /[a-z]/i.test(segment) && !isName ? segment : '{value}';
}

/**
 * A path without anything personal in it, for when the app doesn't tell us its route. Only ordinary
 * words stay (pathWords.js): /reset/jane@example.com/tok_1 becomes /reset/{email}/{value}.
 *
 * @param {string} path
 * @param {string[]} [known] parts of the path that are known to come from the app's own setup
 */
export function cleanPath(path, known = []) {
  const out = [];
  for (const segment of String(path || '').split(/[?#]/)[0].split('/')) {
    if (segment === '') continue;
    out.push(known.includes(segment) ? segment : cleanSegment(segment, out.at(-1) || ''));
  }
  return `/${out.filter(Boolean).join('/')}`;
}

/** Turn a route written as /users/:id(\\d+)?, /files/* or /users/{id} into /users/{id}, /files/{rest}. */
export function routeTemplate(route) {
  let out = '';
  const text = String(route);
  for (let i = 0; i < text.length; i += 1) {
    const rest = text.slice(i);
    const name = /^:([A-Za-z_]\w*)/.exec(rest)?.[1];
    if (rest.startsWith('::')) {
      out += ':';
      i += 1;
    } else if (name) {
      out += `{${name}}`;
      i += name.length;
      if (text[i + 1] === '(') i = closing(text, i + 1);
      if (text[i + 1] === '?') i += 1;
    } else if (text[i] === '*') {
      out += '{rest}';
      i += /^\*\w*/.exec(rest)[0].length - 1;
    } else {
      out += text[i];
    }
  }
  return `/${out.split('/').filter(Boolean).join('/')}`;
}

/** Where the bracket that opens at `from` closes. */
function closing(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && (depth -= 1) === 0) return i;
  }
  return text.length;
}

/**
 * The one place that decides what leaves the app for a path. Never the path itself.
 *
 * @param {object} input
 * @param {string | null} [input.route] the app's own route, like /users/{id}; null if the app has no
 *   route for this path; left out if we can't know
 * @param {string} [input.path]
 * @param {number} [input.statusCode]
 */
export function pathToSend({ route, path, statusCode }) {
  const refused = Number(statusCode) >= 400;
  // A route for everything (a web app's index page) says nothing about a path that failed.
  if (route && !(route === '/{rest}' && refused)) return route;
  return route !== undefined && refused ? UNMATCHED : route || cleanPath(path);
}
