/** JSON up to this size is read as a whole. The body stays in the customer's app either way. */
export const MAX_JSON_BYTES = 1024 * 1024;
/** Of a bigger one we read the beginning, so that it never costs much. */
const HEAD_CHARS = 256 * 1024;

/**
 * The beginning of a JSON text, made complete again: up to the last value that is whole, with the open
 * brackets closed.
 */
function wholeStart(text) {
  const open = [];
  let inText = false;
  let cut = 0;
  let closers = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inText) {
      if (c === '\\') i += 1;
      else if (c === '"') inText = false;
    } else if (c === '"') inText = true;
    else if (c === '{') open.push('}');
    else if (c === '[') open.push(']');
    else if (c === '}' || c === ']') open.pop();
    else if (c === ',') {
      cut = i;
      closers = open.join('');
    }
  }
  return text.slice(0, cut) + [...closers].reverse().join('');
}

/**
 * Read a JSON text or buffer without ever costing much. Never throws.
 *
 * @param {string | Uint8Array} raw all of it, or its beginning when `more` is true
 * @param {boolean} [more] there is more that isn't in `raw`
 * @returns {{ value: unknown, partly: boolean } | undefined} undefined when it isn't JSON
 */
export function readJson(raw, more = false) {
  try {
    const isText = typeof raw === 'string';
    const partly = more || raw.length > MAX_JSON_BYTES;
    const part = partly ? (isText ? raw.slice(0, HEAD_CHARS) : raw.subarray(0, HEAD_CHARS)) : raw;
    const text = isText ? part : new TextDecoder().decode(part);
    const value = JSON.parse(partly ? wholeStart(text) : text);
    return value === null ? undefined : { value, partly };
  } catch {
    return undefined;
  }
}
