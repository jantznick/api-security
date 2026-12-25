import { FIELD_WORDS } from './fieldWords.js';
import { PATH_WORDS } from './pathWords.js';

const listOf = (text) => text.split(/\s+/).filter(Boolean);
const WORDS = new Set([...listOf(PATH_WORDS), ...listOf(FIELD_WORDS)]);

/** gizmoId, gizmo_count, isGizmo: a field name, whatever a gizmo is. */
const ENDINGS = new Set(
  listOf('id ids at by on code count type date time url uri key ref number no name amount total status flag enabled index size'),
);
const BEGINNINGS = new Set(listOf('is has can num min max total'));

/** Digits that belong to a word: sha256, iso8601, rs256. */
const NUMBER_WORDS = /(sha|iso|[reh]s)\d{3,4}/gi;

/**
 * "ordinary" (made of common words), "new" (could be a field name we don't know, or a name such as
 * "jane") or "data" (can't be a field name: codes, dates, slugs, other alphabets).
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
  return isField ? 'ordinary' : 'new';
}

/**
 * Which names of one object may leave the app. {"jane": 1, "bob": 2} is data used as names, so both
 * become {key}. We can't know every field name in the world, so a new one stays only when most of its
 * neighbours are ordinary field names and none of them is data. That hides too much sometimes.
 *
 * @param {string[]} keys
 * @returns {string[]} for each key the name to send
 */
export function namesToSend(keys) {
  const kinds = keys.map(kindOf);
  const count = (kind) => kinds.filter((one) => one === kind).length;
  const isMap = count('data') > 0 || count('new') >= count('ordinary');
  return keys.map((key, i) => (kinds[i] === 'data' || (kinds[i] === 'new' && isMap) ? '{key}' : key));
}
