/**
 * What is wrong with an endpoint, from counts of real answers. No database here: the server and a
 * local report give it the same rows.
 *
 * A finding needs proof: a successful (2xx) answer that was seen. A refusal is good news, an error
 * proves nothing, and a caller we can't place ("unsure") never counts against anyone.
 *
 * Rows, one set per endpoint, the newest 30 days (backend/prisma: EndpointAnswerDay, EndpointFieldDay):
 *   answers  { day, signIn, ok, refused, other, errors, firstOkAt, lastOkAt, lastRefusedAt }
 *   fields   { day, fieldPath, category, byValue, notSignedIn, signedIn, unsure, inErrors, lastAt }
 *            sensitive fields in answers; notSignedIn, signedIn and unsure count 2xx answers only
 */

import { inListOfRecords, isAboutPeople, isSignInEndpoint, mayHaveOwnCheck, weighFields } from './evidence.js';

const DAY = 24 * 60 * 60 * 1000;
/** Only the last 7 days count. */
export const FINDING_WINDOW_MS = 7 * DAY;

const OWN_CHECK = 'Other callers without sign-in were refused, so it may have a check that we do not recognize.';

const RANK = { high: 3, medium: 2, low: 1 };

const NAMES = {
  email: 'email',
  phone: 'phone',
  ssn: 'social security number',
  card: 'card number',
  pii: 'address or birth date',
  token: 'access token',
  jwt: 'access token',
};

/** "/api/v1/user-accounts/{id}" -> ["api", "v1", "user", "accounts"] */
const words = (path) =>
  path
    .split('/')
    .filter((part) => part && !part.startsWith('{') && !part.startsWith(':'))
    .flatMap((part) => part.split(/[-_.]/))
    .map((word) => word.toLowerCase());
const hasWord = (path, set) => words(path).some((word) => set.has(word));
/** A word was hidden here, so one route may have a sign-in and another not. */
const mayBeSeveral = (path) => path.includes('{value}');
const hasId = (path) => /\/[{:]/.test(path);

/** Often public on purpose. */
const MAYBE_PUBLIC = new Set([
  'store', 'stores', 'shop', 'shops', 'location', 'locations', 'contact', 'company', 'companies', 'team', 'public',
]);
/** Not checked by a sign-in: a webhook has a signature, a cart belongs to a visitor. */
const OPEN_WRITES = new Set([
  'webhook', 'webhooks', 'hook', 'hooks', 'callback', 'callbacks', 'cart', 'basket', 'graphql', 'analytics',
  'track', 'health', 'csrf',
]);
/** Open forms. Only for POST: deleting an event is something else. */
const OPEN_FORMS = new Set(['contact', 'newsletter', 'subscribe', 'feedback', 'search', 'events', 'checkout']);

/** The last name in a field path, written one way: "items[].reset_token" -> "resettoken". */
const leaf = (fieldPath) => fieldPath.split('.').pop().replace(/[^a-z0-9]/gi, '').toLowerCase();
const PASSWORDS = new Set(['password', 'passwd', 'pwd', 'passwordhash', 'resettoken', 'cvv', 'cvc']);
/** Showing these once, to whoever just made them, is normal. */
const SECRETS = new Set(['privatekey', 'clientsecret', 'secret']);

const list = (items) => {
  const all = [...new Set(items)];
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0];
};
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const time = (value) => (value ? new Date(value).getTime() : NaN);
const inWindow = (rows, now) => rows.filter((row) => time(row.day) > now - FINDING_WINDOW_MS);

/** Totals per caller: { notSignedIn, signedIn, unsure }, each { ok, refused, other }. */
export function sumAnswers(rows) {
  const zero = () => ({ ok: 0, refused: 0, other: 0 });
  const sum = { notSignedIn: zero(), signedIn: zero(), unsure: zero() };
  for (const row of rows || []) {
    const side = row.signIn === 'none' ? sum.notSignedIn : row.signIn === 'unsure' ? sum.unsure : sum.signedIn;
    for (const result of ['ok', 'refused', 'other']) side[result] += row[result] || 0;
  }
  return sum;
}

/** One entry per field over all days, with byValue when it was ever recognized by its value. */
function sumFields(rows) {
  const sums = new Map();
  for (const row of rows) {
    const key = `${row.fieldPath}|${row.category}`;
    const sum = sums.get(key) || { ...row, notSignedIn: 0, signedIn: 0, unsure: 0 };
    for (const side of ['notSignedIn', 'signedIn', 'unsure']) sum[side] += row[side] || 0;
    sum.byValue = sum.byValue || row.byValue;
    sums.set(key, sum);
  }
  return [...sums.values()];
}

/**
 * When an endpoint that always had a sign-in started to answer without one: at least 20 signed-in
 * answers, watched for a day or more with none without a sign-in, then 3 or more without.
 * @returns {Date|null}
 */
export function signInWentMissing(answers) {
  const open = (answers || [])
    .filter((row) => row.signIn === 'none' && row.ok > 0 && row.firstOkAt)
    .sort((a, b) => time(a.firstOkAt) - time(b.firstOkAt));
  if (!open.length) return null;

  // The last run of open answers without a full quiet day in it.
  let start = open.length - 1;
  while (start > 0 && time(open[start].firstOkAt) - time(open[start - 1].lastOkAt) <= DAY) start -= 1;
  if (open.slice(start).reduce((sum, row) => sum + row.ok, 0) < 3) return null;

  const since = time(open[start].firstOkAt);
  const before = answers.filter(
    (row) => !['none', 'unsure'].includes(row.signIn) && row.ok > 0 && time(row.firstOkAt) < since,
  );
  if (before.reduce((sum, row) => sum + row.ok, 0) < 20) return null;
  const watchedFrom = Math.min(...before.map((row) => time(row.firstOkAt)));
  return since - watchedFrom >= DAY ? new Date(since) : null;
}

/**
 * @param {{ method: string, pathTemplate: string, answers?: object[], fields?: object[] }} endpoint
 * @param {Date|number} [at] now, for tests
 * @returns {{ check: string, severity: 'high'|'medium', title: string, why: string, proof: string, fix: string }[]}
 */
export function checkEndpoint(endpoint, at = Date.now()) {
  const now = Number(at);
  const method = String(endpoint?.method || 'GET').toUpperCase();
  const path = String(endpoint?.pathTemplate || '/');
  const name = `${method} ${path}`;
  const sum = sumAnswers(inWindow(endpoint?.answers || [], now));
  const fields = weighFields(sumFields(inWindow(endpoint?.fields || [], now)), method, path);
  const open = sum.notSignedIn;
  const found = [];

  const signInFix = 'Ask for a sign-in before this endpoint runs, the same way your other endpoints do.';
  const callers = `${sum.signedIn.ok} went to signed-in callers. ${open.refused} ${open.refused === 1 ? 'caller was' : 'callers were'} refused.`;

  const signIn = isSignInEndpoint(method, path);
  const given = fields.filter((field) => field.notSignedIn > 0 && NAMES[field.category] && !field.ownData);
  const missingSince = signInWentMissing(endpoint?.answers || []);
  /** Someone who got in may have shown something we don't recognize. */
  const ownCheck = !missingSince && mayHaveOwnCheck(open);
  if (!signIn || given.length) {
    if (given.length) {
      const what = list(given.map((field) => NAMES[field.category]));
      const isToken = (field) => ['token', 'jwt'].includes(field.category);
      // One token in the answer to a POST can be the caller's own.
      const maybeTheirs = (field) => isToken(field) && method === 'POST' && !inListOfRecords(field.fieldPath);
      const worst = given.some((field) => (['ssn', 'card'].includes(field.category) || isToken(field)) && field.sure && !maybeTheirs(field));
      const onlyTheirs = given.every(maybeTheirs);
      const personal = new Set(given.map((field) => NAMES[field.category]));
      const many = hasId(path) || given.some((field) => field.fieldPath.includes('[]')) || personal.size > 1;
      const maybePublic = !worst && (hasWord(path, MAYBE_PUBLIC) || !isAboutPeople({ pathTemplate: path, responseSchema: endpoint?.responseSchema }, given));
      const byNameOnly = !given.some((field) => field.sure);
      const count = Math.max(...given.map((field) => field.notSignedIn));
      const high = (worst || many) && !byNameOnly && !maybePublic && !onlyTheirs && !ownCheck;
      found.push({
        check: 'data_without_sign_in',
        severity: high ? 'high' : 'medium',
        title: `${name} gives out ${what} without sign-in`,
        why: high
          ? "Anyone who finds this address can read other people's data."
          : ownCheck
            ? OWN_CHECK
            : onlyTheirs
              ? "It may be the caller's own token. If so, accept it."
              : maybePublic
                ? 'This may be meant to be public. If so, accept it.'
                : 'Anyone who finds this address can read it.',
        proof: `Seen ${times(count)} in the last 7 days${byNameOnly ? ', judging by the field name' : ''}. ${callers}`,
        fix: signInFix,
      });
    }

    if (!given.length && open.ok > 0 && missingSince) {
      found.push({
        check: 'sign_in_sometimes_missing',
        severity: 'high',
        title: `${name} sometimes answers without sign-in`,
        why: `This used to need a sign-in. Something changed on ${missingSince.toISOString().slice(0, 10)}.`,
        proof: `Without sign-in: ${open.ok} answered, ${open.refused} refused. Signed in: ${sum.signedIn.ok} answered.`,
        fix: 'Look at what changed around that time: a new route placed before your sign-in check, or a condition that skips it.',
      });
    } else if (!given.length && open.ok >= 3 && open.refused >= 3 && !mayBeSeveral(path)) {
      found.push({
        check: 'sign_in_sometimes_missing',
        severity: 'medium',
        title: `${name} sometimes answers without sign-in`,
        why: 'The same endpoint turns some callers away and lets others in.',
        proof: `Without sign-in: ${open.ok} answered, ${open.refused} refused. Signed in: ${sum.signedIn.ok} answered.`,
        fix: 'Look for a route placed before your sign-in check, or a condition that skips it.',
      });
    }

    const quiet = hasWord(path, OPEN_WRITES) || (method === 'POST' && hasWord(path, OPEN_FORMS));
    if (!given.length && !quiet && open.ok >= 3 && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const high = !ownCheck && ((method !== 'POST' && hasId(path)) || hasWord(path, new Set(['admin'])));
      found.push({
        check: 'change_without_sign_in',
        severity: high ? 'high' : 'medium',
        title: `${name} works without sign-in`,
        why: high
          ? 'Anyone who finds this address can change or delete it.'
          : ownCheck
            ? OWN_CHECK
            : 'Anyone can send data here. That may be fine for a public form.',
        proof: `${open.ok} successful calls without sign-in in the last 7 days. ${open.refused} refused.`,
        fix: signInFix,
      });
    }
  }

  const isCard = (field) => field.category === 'card' && field.byValue; // weighFields drops chance hits
  const secrets = fields.filter((field) => {
    const last = leaf(field.fieldPath);
    return (
      field.notSignedIn + field.signedIn + field.unsure > 0 &&
      (isCard(field) || PASSWORDS.has(last) || (SECRETS.has(last) && method !== 'POST'))
    );
  });
  if (secrets.length) {
    const shown = (field) => field.fieldPath.replace(/^response\.body\.?/, '');
    const seen = secrets.map((f) => `${shown(f)} in ${f.notSignedIn + f.signedIn + f.unsure}`);
    found.push({
      check: 'secret_in_answer',
      severity: secrets.some((field) => !isCard(field) || field.sure) ? 'high' : 'medium',
      title: `${name} returns ${list(secrets.map((f) => (isCard(f) ? 'a full card number' : `a ${shown(f).split('.').pop()} field`)))}`,
      why: secrets.every(isCard)
        ? 'A page should show the last four digits at most.'
        : 'Even a scrambled password helps an attacker. No page needs this field.',
      proof: `Answers in the last 7 days: ${list(seen)}. We only saw the name and the format, not what was in it.`,
      fix: 'Choose the fields you send, instead of sending the whole record.',
    });
  }

  return found.sort((a, b) => RANK[b.severity] - RANK[a.severity]);
}
