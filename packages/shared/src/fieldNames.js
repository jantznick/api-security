import { FIELD_WORDS } from './fieldWords.js';
import { PATH_WORDS } from './pathWords.js';

const listOf = (text) => text.split(/\s+/).filter(Boolean);
const WORDS = new Set([...listOf(PATH_WORDS), ...listOf(FIELD_WORDS)]);

/** gizmoId, gizmo_count, isGizmo: likely a field name, whatever a gizmo is. But so is ann_id. */
const ENDINGS = new Set(
  listOf('id ids at by on code count type date time url uri key ref number no name amount total status flag enabled index size'),
);
const BEGINNINGS = new Set(listOf('is has can num min max total'));

/** Digits that belong to a word: sha256, iso8601, rs256. */
const NUMBER_WORDS = /(sha|iso|[reh]s)\d{3,4}/gi;

/**
 * "ordinary" (made of common words), "likely" (gizmoId, or ann_id), "new" (could be a field name we
 * don't know, or a name such as "jane") or "data" (can't be a field name: codes, dates, slugs, other
 * alphabets).
 */
function kindOf(key) {
  const parts = key
    .replace(/^[$@_]+/, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[-_.:/ ]/);
  const known = parts.every((part) => WORDS.has(part) || WORDS.has(part.replace(/\d{1,2}$/, '')));
  if (key.length > 40) return 'data';
  if (known) return 'ordinary';
  if (!/^[$@_]*[A-Za-z][A-Za-z0-9_]*$/.test(key)) return 'data';
  const digits = key.replace(NUMBER_WORDS, '').match(/\d+/g) || [];
  if (digits.length > 1 || digits.join('').length > 2) return 'data';
  const isField = parts.length > 1 && (ENDINGS.has(parts.at(-1)) || BEGINNINGS.has(parts[0]));
  return isField ? 'likely' : 'new';
}

const kinds = new Map();

/** kindOf, remembered: most apps send the same few names all the time. */
function cachedKind(key) {
  let kind = kinds.get(key);
  if (!kind) {
    if (kinds.size >= 5000) kinds.clear();
    kind = kindOf(key);
    kinds.set(key, kind);
  }
  return kind;
}

/** A name we don't know is sent after this many requests to its endpoint, if half of them had it. */
const ENOUGH = 5;
/** Counts are halved here, so a field added later doesn't have to catch up with old traffic. */
const HALVE_AT = 100;
const MAX_PLACES = 2000;
const MAX_NAMES = 50;

/**
 * Remembers, in the app's memory only, which unknown names keep coming back in the same place of the
 * same endpoint. A field does; a person's name used as a key mostly doesn't. Each process learns for
 * itself, and a new or short-lived one starts again with {key}: it never guesses.
 */
export class FieldMemory {
  #places = new Map();
  #requests = 0;

  /**
   * Call once per request or answer.
   * @param {string} endpoint
   * @returns {(where: string) => (name: string) => boolean} for a place in the body: is this name a field?
   */
  look(endpoint) {
    const request = (this.#requests += 1);
    return (where) => {
      const place = this.#place(`${endpoint} ${where}`);
      if (place.last !== request) {
        place.last = request;
        place.requests += 1;
        if (place.requests >= HALVE_AT) halve(place);
      }
      return (name) => {
        const seen = place.names.get(name) || { count: 0, last: 0 };
        if (seen.last !== request) {
          // Too many different names for one place: this is data. Forget them and start again.
          if (seen.count === 0 && place.names.size >= MAX_NAMES) place.names.clear();
          place.names.set(name, { count: seen.count + 1, last: request });
        }
        const { count } = place.names.get(name);
        return count >= ENOUGH && count * 2 >= place.requests;
      };
    };
  }

  #place(key) {
    if (!this.#places.has(key)) {
      if (this.#places.size >= MAX_PLACES) this.#places.clear();
      this.#places.set(key, { requests: 0, last: 0, names: new Map() });
    }
    return this.#places.get(key);
  }
}

function halve(place) {
  place.requests = Math.floor(place.requests / 2);
  for (const [name, seen] of place.names) {
    seen.count = Math.floor(seen.count / 2);
    if (seen.count === 0) place.names.delete(name);
  }
}

/**
 * Which names of one object may leave the app. {"jane": 1, "bob": 2} is data used as names, so both
 * become {key}. We can't know every field name in the world, so one we don't know is only sent when
 * isField says it keeps coming back, none of its neighbours is data, and most of them are ordinary or
 * likely field names. That hides too much sometimes.
 *
 * @param {string[]} keys
 * @param {(name: string) => boolean} isField see FieldMemory
 * @returns {string[]} for each key the name to send
 */
export function namesToSend(keys, isField) {
  const kindsHere = keys.map(cachedKind);
  const count = (kind) => kindsHere.filter((one) => one === kind).length;
  const isMap = count('data') > 0 || count('new') >= count('ordinary') + count('likely');
  return keys.map((key, i) => {
    if (kindsHere[i] === 'ordinary') return key;
    return kindsHere[i] !== 'data' && !isMap && isField(key) ? key : '{key}';
  });
}
