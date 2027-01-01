/**
 * What a customer says about sign-ins in their app: names of headers and cookies that are, or are not, a
 * sign-in, and which of our own kinds to switch off. Made in the dashboard, used inside their app by
 * observeSignIn. Only names, never a value.
 *
 *   { off: ['basic'], names: [{ in: 'header', name: 'X-Telegram-Init-Data', signIn: true }] }
 */

/** The kinds we find by ourselves and that can be switched off. */
export const BUILT_IN_SIGN_INS = Object.freeze(['bearer', 'basic', 'api_key', 'cookie']);

export const MAX_SIGN_IN_NAMES = 50;
/** A change is in every copy of the app by then: a minute in the collector, and the next message. */
export const RULES_ARRIVE_MS = 2 * 60_000;
const MAX_LENGTH = 100;
/** What a header or cookie name can be made of (RFC 9110, token). */
const NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

const keyOf = (rule) => `${rule.in} ${rule.name.toLowerCase()}`;

/**
 * @param {unknown} input
 * @returns {{ rules: { off: string[], names: { in: 'header'|'cookie', name: string, signIn: boolean }[] } } | { error: string }}
 */
export function checkSignInRules(input) {
  const { off = [], names = [] } = input && typeof input === 'object' ? input : {};
  if (!Array.isArray(off) || !Array.isArray(names)) return { error: 'These rules can\'t be read' };
  if (off.some((kind) => !BUILT_IN_SIGN_INS.includes(kind))) return { error: 'We don\'t know that kind of sign-in' };
  if (names.length > MAX_SIGN_IN_NAMES) return { error: `At most ${MAX_SIGN_IN_NAMES} names` };
  const seen = new Set();
  const clean = [];
  for (const rule of names) {
    const name = typeof rule?.name === 'string' ? rule.name.trim() : '';
    if (!['header', 'cookie'].includes(rule?.in) || typeof rule.signIn !== 'boolean') return { error: 'These rules can\'t be read' };
    if (!name) return { error: 'Type the name of the header or cookie' };
    if (name.length > MAX_LENGTH || !NAME.test(name)) return { error: 'That is not a name of a header or cookie. Type only the name, not the value' };
    if (rule.in === 'header' && name.toLowerCase() === 'cookie') return { error: 'Choose "Cookie" and type the name of the cookie' };
    const one = { in: rule.in, name, signIn: rule.signIn };
    if (seen.has(keyOf(one))) return { error: `${name} is already in the list` };
    seen.add(keyOf(one));
    clean.push(one);
  }
  return { rules: { off: BUILT_IN_SIGN_INS.filter((kind) => off.includes(kind)), names: clean } };
}

/** Rules as observeSignIn wants them. Anything that can't be read counts as no rules. */
export function readSignInRules(input) {
  const { off, names } = checkSignInRules(input).rules ?? { off: [], names: [] };
  return { off: new Set(off), names: new Map(names.map((rule) => [keyOf(rule), rule.signIn])) };
}
