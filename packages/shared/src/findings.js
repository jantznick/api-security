/**
 * What is wrong with an endpoint, from counts of real answers. No database here: the server and a
 * local report give it the same rows.
 *
 * A finding needs proof: a successful (2xx) answer that was seen. A refusal is good news, an error
 * proves nothing, and a caller we can't place ("unsure") never counts against anyone.
 *
 * Rows, one set per endpoint, the newest 30 days (backend/prisma: EndpointAnswerDay, EndpointFieldDay):
 *   answers  { day, signIn, ok, refused, other, errors, turns, unread, partly, firstOkAt, lastOkAt, lastRefusedAt }
 *            turns: see turns.js; unread and partly: good answers we could not (wholly) look into
 *   fields   { day, fieldPath, category, byValue, notSignedIn, signedIn, unsure, inErrors, lastAt }
 *            sensitive fields in answers; notSignedIn, signedIn and unsure count 2xx answers only
 */

import {
  inListOfRecords, isAboutPeople, counts, isCart, isKeyToOtherService, isListing, isOwnData, isPaidHere, isPrivatePerson, isSignInEndpoint, isTokenForSignedIn, maybeForBrowsers,
  mayExpire, mayHaveOwnCheck, secretFields, weighFields,
} from './evidence.js';

const DAY = 24 * 60 * 60 * 1000;
/** Only the last 7 days count. */
export const FINDING_WINDOW_MS = 7 * DAY;

const OWN_CHECK = 'In between, other callers without sign-in were refused, so it may have a check that we do not recognize.';

const RANK = { high: 3, medium: 2, low: 1 };

/** What we look for, in words for "We checked 12 endpoints for 6 problems". */
export const CHECKS = {
  data_without_sign_in: 'Sensitive data without sign-in',
  sign_in_sometimes_missing: 'Sign-in is missing sometimes',
  secret_in_answer: 'A password, secret or card number in an answer',
  change_without_sign_in: 'Data can be changed without sign-in',
  old_version: 'An old version is still in use',
  error_details: 'Error messages show your code',
};

/** In the order in which they are named on screen. */
const KINDS = ['email', 'phone', 'social security number', 'card number', 'address', 'birth date', 'access token', 'bank account number',
  "driver's license", 'passport number', 'health data'];
const KIND_OF = {
  email: KINDS[0], phone: KINDS[1], ssn: KINDS[2], card: KINDS[3], card_number: KINDS[3], token: KINDS[6], jwt: KINDS[6], bank: KINDS[7],
  license: KINDS[8], passport: KINDS[9], health: KINDS[10],
};
const kindOf = ({ category, fieldPath }) =>
  category === 'pii' ? (/dob$|birth/.test(leaf(fieldPath)) ? 'birth date' : 'address') : KIND_OF[category];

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
  'webhook', 'webhooks', 'hook', 'hooks', 'callback', 'callbacks', 'graphql', 'gql', 'analytics', 'track', 'health', 'csrf',
]);
/** Open forms. Only for POST: deleting an event is something else. */
const OPEN_FORMS = new Set(['contact', 'newsletter', 'subscribe', 'feedback', 'search', 'events']);

/** The last name in a field path, written one way: "items[].reset_token" -> "resettoken". */
const leaf = (fieldPath) => fieldPath.split('.').pop().replace(/[^a-z0-9]/gi, '').toLowerCase();
const list = (items) => {
  const all = [...new Set(items)];
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0];
};
const number = (n) => n.toLocaleString('en-US');
const seen = (n) => (n === 1 ? 'Seen once' : 'Seen twice');
const time = (value) => (value ? new Date(value).getTime() : NaN);
const inWindow = (rows, now) => rows.filter((row) => time(row.day) > now - FINDING_WINDOW_MS);

/** Totals per caller: { notSignedIn, signedIn, unsure }, each { ok, refused, other, turns, unread, partly }. */
export function sumAnswers(rows) {
  const zero = () => ({ ok: 0, refused: 0, other: 0, turns: 0, unread: 0, partly: 0 });
  const sum = { notSignedIn: zero(), signedIn: zero(), unsure: zero() };
  for (const row of rows || []) {
    const side = row.signIn === 'none' ? sum.notSignedIn : row.signIn === 'unsure' ? sum.unsure : sum.signedIn;
    for (const result of Object.keys(side)) side[result] += row[result] || 0;
  }
  return sum;
}

/** One entry per field over all days, with byValue when it was ever recognized by its value. */
function sumFields(rows) {
  const sums = new Map();
  for (const row of rows) {
    const key = `${row.fieldPath}|${row.category}`;
    const sum = sums.get(key) || { ...row, notSignedIn: 0, signedIn: 0, unsure: 0, inErrors: 0 };
    for (const side of ['notSignedIn', 'signedIn', 'unsure', 'inErrors']) sum[side] += row[side] || 0;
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

/** Answered first and refused ever since is not uneven: someone fixed it. */
function gotInAfterRefusal(answers) {
  const open = answers.filter((row) => row.signIn === 'none');
  const times = (name) => open.filter((row) => row[name]).map((row) => time(row[name]));
  return Math.max(...times('lastOkAt')) >= Math.min(...times('lastRefusedAt'));
}

const ofKind = (fields) => fields.filter((field) => kindOf(field));
/** Data without sign-in already says it when a token went to someone who wasn't signed in. */
const secretsIn = (fields, method, path) => [
  ...fields.filter(isCard), ...secretFields(fields, method, path),
  ...fields.filter((field) => !field.notSignedIn && isTokenForSignedIn(field, method, path)),
];
const isCard = (field) => ['card', 'card_number'].includes(field.category) && Boolean(field.byValue);
const inOk = (field) => (field.notSignedIn || 0) + (field.signedIn || 0) + (field.unsure || 0);
const most = (fields, count) => Math.max(0, ...fields.map(count));
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];

/** "/v1/orders" -> { version: 1, name: "v1", with: (n) => "/v{n}/orders" } */
export function versionOf(pathTemplate) {
  const parts = String(pathTemplate || '').split('/');
  const at = parts.findIndex((part) => /^v\d{1,3}$/i.test(part));
  if (at < 0) return null;
  return {
    version: Number(parts[at].slice(1)),
    name: parts[at],
    with: (version) => [...parts.slice(0, at), `${parts[at][0]}${version}`, ...parts.slice(at + 1)].join('/'),
  };
}

/** The newest other version of this endpoint that is in use, or that is locked while this one is open; or null. */
export function newerVersion(endpoint, endpoints, at = Date.now()) {
  const own = versionOf(endpoint.pathTemplate);
  if (!own) return null;
  const isOpen = sumAnswers(inWindow(endpoint.answers || [], Number(at))).notSignedIn.ok > 0;
  const newer = (endpoints || []).filter((other) => {
    const theirs = versionOf(other.pathTemplate);
    return (
      theirs?.version > own.version &&
      other.method === endpoint.method &&
      theirs.with(own.version) === own.with(own.version) &&
      (okAnswers(other, Number(at)) > 0 || (isOpen && sumAnswers(inWindow(other.answers || [], Number(at))).notSignedIn.refused > 0))
    );
  });
  return newer.sort((a, b) => versionOf(b.pathTemplate).version - versionOf(a.pathTemplate).version)[0] || null;
}
const okAnswers = (endpoint, now) => {
  const sum = sumAnswers(inWindow(endpoint.answers || [], now));
  return sum.notSignedIn.ok + sum.signedIn.ok + sum.unsure.ok;
};

/**
 * Every check on one endpoint, also those that hide behind another one (see visibleFindings).
 *
 * The texts are for people: **bold**, and {date:…}, {time:…} and {day:…} with an ISO time, so that each
 * reader sees their own time zone. plainText() makes them plain.
 *
 * @param {{ method: string, pathTemplate: string, answers?: object[], fields?: object[], responseSchema?: object }} endpoint
 * @param {Date|number} [at] now, for tests
 * @param {object|null} [newer] the newer version of the same endpoint, see newerVersion
 * @returns {{ check: string, severity: 'high'|'medium'|'low', times: number, title: string, why: string,
 *   proof: string, fix: string, kinds: string[], alsoRefuses: boolean }[]} times: seen in the last 7 days; kinds: what was in the
 *   answers, in words; alsoRefuses: others are refused in between, so one refusal proves no fix
 */
export function runChecks(endpoint, at = Date.now(), newer = null) {
  const now = Number(at);
  const method = String(endpoint?.method || 'GET').toUpperCase();
  const path = String(endpoint?.pathTemplate || '/');
  const name = `${method} ${path}`;
  const sum = sumAnswers(inWindow(endpoint?.answers || [], now));
  const fields = weighFields(sumFields(inWindow(endpoint?.fields || [], now)), method, path, endpoint?.responseSchema);
  const open = sum.notSignedIn;
  const found = [];
  /** Someone who got in may have shown something we don't recognize. */
  const ownCheck = mayHaveOwnCheck(open) && !signInWentMissing(endpoint?.answers || []);
  const add = (check, severity, times, title, why, proof, fix, kinds = []) =>
    found.push({ check, severity, times, title, why, proof, fix, kinds, alsoRefuses: ownCheck });

  const signIn = isSignInEndpoint(method, path);
  const given = ofKind(fields).filter((field) => field.notSignedIn > 0 && !field.ownData);
  if (!signIn || given.length) {
    const missingSince = open.ok > 0 ? signInWentMissing(endpoint?.answers || []) : null;
    const quiet = signIn || isCart(path) || hasWord(path, OPEN_WRITES) || (method === 'POST' && hasWord(path, OPEN_FORMS));
    const changes = !quiet && WRITES.includes(method) && open.ok >= 3;
    const signInFix = 'Ask for sign-in before this endpoint runs. Use the same check as your other endpoints.';

    if (given.length) {
      const kinds = KINDS.filter((kind) => given.some((field) => kindOf(field) === kind));
      const what = list(kinds);
      const isToken = (field) => ['token', 'jwt'].includes(field.category);
      // One token in the answer to a POST can be the caller's own.
      const maybeTheirs = (field) => isToken(field) && method === 'POST' && !inListOfRecords(field.fieldPath);
      const worst = given.some((field) => (['ssn', 'card'].includes(field.category) || isToken(field)) && field.sure && !maybeTheirs(field));
      const onlyTheirs = given.every(maybeTheirs);
      /** Of a player or an author it is on their page. With a birthplace, a patient or a claimant next to it, it is someone's own. */
      const onlyBirth = kinds.length === 1 && kinds[0] === 'birth date' && !isPrivatePerson(path, given, endpoint?.responseSchema);
      const many = hasId(path) || kinds.length > 1 || given.some((field) => field.fieldPath.includes('[]'));
      /** Nobody puts a list of personal addresses with phone numbers online on purpose. */
      const contactList = ['email', 'phone'].every((category) => given.some((field) => field.category === category && inListOfRecords(field.fieldPath)));
      const maybePublic =
        !worst &&
        ((hasWord(path, MAYBE_PUBLIC) || isListing(path)) && !given.some((field) => field.category === 'bank' && !isPaidHere(path)) ||
          !(contactList || (!onlyBirth && isAboutPeople({ pathTemplate: path, responseSchema: endpoint?.responseSchema }, given))));
      const byNameOnly = !given.some((field) => field.sure);
      const high = (worst || many) && !byNameOnly && !maybePublic && !onlyTheirs && !ownCheck;
      const count = most(given, (field) => field.notSignedIn);
      const proof = [
        count < 3
          ? `**${seen(count)} in the last 7 days:** ${count === 1 ? 'an answer' : 'answers'} with ${what} went to ${count === 1 ? "a caller who wasn't" : "callers who weren't"} signed in.`
          : `In the last 7 days: **${number(count)} answers with ${what} went to callers who weren't signed in.**`,
        `${number(most(given, (field) => field.signedIn))} went to signed-in callers.`,
        `${number(open.refused)} ${open.refused === 1 ? 'caller was' : 'callers were'} refused.`,
        ...(byNameOnly ? ['Judging by its name: we did not recognize what was in it.'] : []),
        ...(missingSince ? [`This used to need sign-in. Something changed on {date:${missingSince.toISOString()}}.`] : []),
        ...(changes ? ['It also changes data without sign-in.'] : []),
      ];
      add(
        'data_without_sign_in',
        high ? 'high' : 'medium',
        count,
        `${name} gives out ${what} without sign-in`,
        high
          ? "Anyone who finds this address can read other people's data."
          : ownCheck
            ? OWN_CHECK
            : onlyTheirs
              ? "It may be the caller's own token. If so, accept it."
              : maybePublic
                ? 'This may be meant to be public. If so, accept it.'
                : 'Anyone who finds this address can read it.',
        proof.join(' '),
        `${signInFix} Then make sure a signed-in customer can only read their own record.`,
        kinds,
      );
    }

    if (!signIn && (missingSince || (!mayBeSeveral(path) && open.ok >= 3 && open.refused >= 3 && gotInAfterRefusal(endpoint.answers)))) {
      const first = Math.min(...(endpoint.answers || []).filter((row) => row.signIn === 'none' && row.firstOkAt).map((row) => time(row.firstOkAt)));
      const since = missingSince ?? (Number.isFinite(first) ? new Date(first) : null);
      add(
        'sign_in_sometimes_missing',
        missingSince ? 'high' : 'medium',
        open.ok,
        `${name} sometimes answers without sign-in`,
        missingSince
          ? `This used to need sign-in. Something changed on {date:${missingSince.toISOString()}}.`
          : 'The same endpoint turns some callers away and lets others in.',
        `Without sign-in: **${number(open.ok)} answered, ${number(open.refused)} refused.** Signed in: ${number(sum.signedIn.ok)} answered.${since ? ` First answered without sign-in: {time:${since.toISOString()}}.` : ''}`,
        'Look at what changed around that time: a new route placed before your sign-in check, or a condition that skips it.',
      );
    }

    if (changes) {
      const matters = (method !== 'POST' && hasId(path)) || hasWord(path, new Set(['admin']));
      const high = matters && !ownCheck;
      add(
        'change_without_sign_in',
        high ? 'high' : matters ? 'medium' : 'low',
        open.ok,
        `${name} works without sign-in`,
        high
          ? 'Anyone who finds this address can change or delete it.'
          : ownCheck
            ? OWN_CHECK
            : 'Anyone can send data here. That may be fine for a public form.',
        `**${number(open.ok)} successful calls without sign-in** in the last 7 days. ${number(open.refused)} refused.`,
        signInFix,
      );
    }
  }

  const secrets = secretsIn(fields, method, path).filter((field) => inOk(field) > 0);
  if (secrets.length) {
    // "{password}" stands for a name that we didn't send, and in "db_password.value" the name is one level up.
    const shown = (field) => field.fieldPath.replace(/^response\.body\.?/, '').replace(/^\[\]\.?/, '').replace('{code}', 'one-time code').replace(/\{(password|secret|api_key)\}/g, '$1');
    const word = (field) => {
      if (isCard(field)) return 'a full card number';
      const own = shown(field).replace(/\[\]$/, '').replace(/\.(value|val|current|raw)$/i, '').split('.').pop();
      const called = own.startsWith('{') ? { password: 'password', secret: 'secret' }[field.category] ?? 'token' : own;
      return `${/^[aeiou]/i.test(called) ? 'an' : 'a'} ${called} field`;
    };
    const kinds = [...new Set(secrets.map(word))];
    const lines = secrets.map((field) => {
      const count = inOk(field);
      // A name we didn't know stays in the customer's app.
      const where = shown(field).split('.').pop() === '{key}' ? 'field whose name we held back' : `field **${shown(field)}**`;
      return count < 3
        ? `**${seen(count)}** in the last 7 days: ${where.startsWith('field w') ? 'a' : 'the'} ${where}.`
        : `${where.startsWith('field w') ? 'A' : 'The'} ${where} was in **${number(count)} answers** in the last 7 days, ${number(field.signedIn)} of them to signed-in callers.`;
    });
    const isTheirs = (field) => isTokenForSignedIn(field, method, path) && !isKeyToOtherService(field, path, endpoint?.responseSchema);
    const expires = (field) => mayExpire(field, endpoint?.responseSchema);
    const harmful = (field) => (isCard(field) ? field.sure : !maybeForBrowsers(field, path) && !isTheirs(field) && !expires(field));
    const high = secrets.some(harmful);
    add(
      'secret_in_answer',
      high ? 'high' : 'medium',
      most(secrets, inOk),
      `${name} returns ${list(kinds)}`,
      secrets.every(isCard)
        ? 'A page should show the last four digits at most.'
        : !high && secrets.some(expires)
          ? 'This may be made for the caller and expire. If so, accept it.'
        : !high && secrets.some(isTheirs)
          ? "We can't tell whether this is the caller's own. If it is, accept it."
        : secrets.some((field) => field.category === 'password')
          ? 'Even a scrambled password helps an attacker. No page needs this field.'
          : secrets.every((field) => maybeForBrowsers(field, path))
            ? 'This may be a key that is made for web pages, such as one for a map. If so, accept it.'
            : 'Whoever reads this answer can use it. No page needs this field.',
      `${lines.join(' ')} We only saw the ${secrets.some((field) => field.byValue) ? 'name and the format' : 'name'}, not what was in it.`,
      'Choose the fields you send, instead of sending the whole record.',
      kinds,
    );
  }

  if (newer && okAnswers(endpoint, now) > 0) {
    const theirs = sumAnswers(inWindow(newer.answers || [], now));
    const [oldName, newName] = [versionOf(path).name, versionOf(newer.pathTemplate).name];
    const lastOk = Math.max(...endpoint.answers.filter((row) => row.lastOkAt).map((row) => time(row.lastOkAt)));
    const locked = open.ok > 0 && theirs.notSignedIn.ok === 0 && theirs.notSignedIn.refused > 0;
    const count = okAnswers(endpoint, now);
    add(
      'old_version',
      locked ? 'high' : 'low',
      count,
      `${name} is still used next to ${newer.pathTemplate}`,
      locked ? 'The new version is locked, the old one is still open.' : 'Old versions often miss later fixes.',
      `${oldName}: **${number(count)} ${count === 1 ? 'answer' : 'answers'}**, last used {day:${new Date(lastOk).toISOString()}}. ${newName}: ${number(okAnswers(newer, now))} answers${locked ? `, ${number(theirs.notSignedIn.refused)} refused` : ''}.`,
      `Find who still uses ${oldName}, move them, then switch it off. Answer 410 (gone) for a while, so you notice who is left.`,
    );
  }

  const details = fields.filter((field) => field.category === 'error_detail' && field.inErrors > 0);
  if (details.length) {
    const count = most(details, (field) => field.inErrors);
    const names = list(details.map((field) => `**${field.fieldPath.match(/(exception\.)?[^.]+$/i)[0]}**`));
    const trace = details.some((field) => /trace|^stack/.test(leaf(field.fieldPath)) || /\bexception\.details$/i.test(field.fieldPath));
    add(
      'error_details',
      'medium',
      count,
      `Errors on ${name} include ${trace ? 'a stack trace' : 'details of your code'}`,
      'It tells an attacker which files, libraries and database you use. Normal on your own computer, not on your live site.',
      `${count < 3 ? `**${seen(count)}** in the last 7 days: an error answer` : `**${number(count)} error answers**`} ${count < 3 ? 'with' : 'had'} a field called ${names}${count < 3 ? '' : ' in the last 7 days'}. We only see JSON errors, not HTML error pages.`,
      'Log the details, send a short message.',
    );
  }

  return found;
}

const HIDDEN_BY_DATA = new Set(['sign_in_sometimes_missing', 'change_without_sign_in']);

/**
 * The same cause isn't shown twice: data without sign-in says it for the other two sign-in checks, until
 * it is fixed.
 */
export function visibleFindings(findings) {
  const data = new Set(
    findings.filter((f) => f.check === 'data_without_sign_in' && f.status !== 'fixed').map((f) => f.endpointId),
  );
  return findings.filter((f) => !HIDDEN_BY_DATA.has(f.check) || !data.has(f.endpointId));
}

/** A social security or card number was in the answer. */
export const hasNumbers = (kinds) => (kinds || []).some((kind) => [KINDS[2], KINDS[3], 'a full card number'].includes(kind));

/** Social security and card numbers, then passwords and tokens, then other data of people, then the rest. */
function harmOf({ check, kinds = [] }) {
  if (hasNumbers(kinds)) return 3;
  if (check === 'secret_in_answer' || kinds.includes(KINDS[6])) return 2;
  return check === 'data_without_sign_in' ? 1 : 0;
}

/** Worst first. For the same severity, what does most harm. */
export const byHarm = (a, b) => RANK[b.severity] - RANK[a.severity] || harmOf(b) - harmOf(a);

/** What to show for one endpoint, worst first. */
export function checkEndpoint(endpoint, at = Date.now(), newer = null) {
  return visibleFindings(runChecks(endpoint, at, newer)).sort(byHarm);
}

/** For a file, an email or a log: without marks, times in one time zone. */
export function plainText(text, timeZone = 'UTC') {
  const day = { day: 'numeric', month: 'long', timeZone };
  return String(text || '')
    .replace(/\*\*/g, '')
    .replace(/\{(date|time|day):([^}]+)\}/g, (_, kind, iso) => {
      const at = new Date(iso);
      const date = at.toLocaleDateString('en-GB', day);
      if (kind !== 'time') return date;
      return `${date}, ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone })}`;
    });
}

/**
 * What one batch of answers says about each check: how often the problem was seen, how often it could
 * have been but wasn't, and how many callers without a sign-in were refused.
 * @param {{ method: string, pathTemplate: string, answers?: object[], fields?: object[] }} batch counts of this batch only
 */
export function countForCheck(check, { method, pathTemplate, answers = [], fields: all = [], responseSchema }) {
  const fields = all.filter((field) => counts(field, pathTemplate, responseSchema));
  const sum = sumAnswers(answers);
  const ok = sum.notSignedIn.ok + sum.signedIn.ok;
  const { refused } = sum.notSignedIn;
  switch (check) {
    case 'data_without_sign_in': {
      const bad = most(ofKind(fields).filter((field) => !isOwnData(field, method, pathTemplate)), (field) => field.notSignedIn || 0);
      return { bad, good: Math.max(0, ok - bad), refused };
    }
    case 'sign_in_sometimes_missing':
    case 'change_without_sign_in':
      return { bad: sum.notSignedIn.ok, good: sum.signedIn.ok, refused };
    case 'secret_in_answer': {
      const bad = most(secretsIn(fields, String(method).toUpperCase(), pathTemplate), inOk);
      return { bad, good: Math.max(0, ok + sum.unsure.ok - bad), refused: 0 };
    }
    case 'old_version':
      return { bad: ok + sum.unsure.ok, good: 0, refused: 0 };
    case 'error_details': {
      const bad = most(fields.filter((field) => field.category === 'error_detail'), (field) => field.inErrors || 0);
      const errors = answers.reduce((total, row) => total + (row.errors || 0), 0);
      return { bad, good: Math.max(0, errors - bad), refused: 0 };
    }
    default:
      return { bad: 0, good: 0, refused: 0 };
  }
}

/** Is it proven that the problem is gone? No traffic never proves anything. */
function isProvenFixed(row, at, { newerInUse }) {
  const quietFor = at - time(row.lastSeenAt);
  const watched = row.cleanFrom ? at - time(row.cleanFrom) : 0;
  if (row.check === 'old_version') return Boolean(newerInUse) && quietFor >= 7 * DAY;
  if (row.check === 'error_details') return row.cleanAnswers >= 5 || quietFor >= 14 * DAY;
  const refused = row.check === 'secret_in_answer' ? 0 : row.cleanRefused;
  // Where some callers were refused all along, one more refusal says nothing, unless someone fixed it.
  if (refused >= 1 && (row.status === 'checking' || !row.alsoRefuses)) return true;
  return row.cleanAnswers + refused >= 20 && watched >= DAY;
}

const REOPEN = {
  status: 'open', markedAt: null, badSinceMark: 0,
  acceptReason: null, acceptNote: null, acceptUntil: null, acceptedKinds: [],
};

/**
 * What a batch of answers does to a finding that we know. The caller stores it.
 *
 * @param {object} row the Finding as stored
 * @param {{ bad: number, good: number, refused: number }} counts countForCheck of this batch
 * @param {{ at: Date, finding?: object|null, newerInUse?: boolean }} context
 *   finding: what runChecks says now; newerInUse: for old_version, a newer version gives answers
 * @returns {object} the columns that change; with `status` in it when the status changes
 */
export function nextFinding(row, { bad, good, refused }, { at, finding = null, newerInUse = false }) {
  if (bad > 0) {
    const kinds = finding?.kinds ?? row.kinds ?? [];
    const change = {
      lastSeenAt: at, cleanRefused: 0, cleanAnswers: 0, cleanFrom: null, alsoRefuses: finding ? finding.alsoRefuses : row.alsoRefuses,
      ...(finding ? { title: finding.title, severity: finding.severity, times: finding.times, why: finding.why, proof: finding.proof, fix: finding.fix, kinds } : {}),
    };
    const again = { ...change, ...REOPEN, openedAt: at, timesOpened: (row.timesOpened || 1) + 1 };
    if (row.status === 'fixed') return finding ? again : {};
    if (row.status === 'accepted') {
      const newKind = kinds.some((kind) => !(row.acceptedKinds || []).includes(kind));
      return newKind || (row.acceptUntil && time(row.acceptUntil) <= time(at)) ? again : change;
    }
    // Answers from before the button was pressed can arrive a moment later.
    if (!row.markedAt || time(at) <= time(row.markedAt)) return change;
    return { ...change, badSinceMark: (row.badSinceMark || 0) + bad, ...(row.status === 'checking' ? { status: 'open' } : {}) };
  }

  // Counts that waited in a collector can be older than what we know.
  if (!['open', 'checking'].includes(row.status) || time(at) < time(row.lastSeenAt)) return {};
  const change = {
    cleanRefused: row.cleanRefused + refused,
    cleanAnswers: row.cleanAnswers + good,
    cleanFrom: row.cleanFrom ?? (good + refused > 0 ? at : null),
  };
  return isProvenFixed({ ...row, ...change }, at, { newerInUse }) ? { ...change, status: 'fixed' } : change;
}
