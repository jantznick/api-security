/** What must be reported, and what must stay quiet. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKS, byHarm, checkEndpoint, countForCheck, isSignInEndpoint, newerVersion, nextFinding, plainText, signInWentMissing, visibleFindings,
} from '../src/index.js';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-25T18:00:00Z');
const at = (hoursAgo) => new Date(NOW - hoursAgo * HOUR);
const dayOf = (hoursAgo) => new Date(`${at(hoursAgo).toISOString().slice(0, 10)}T00:00:00Z`);

/** answers('none', { ok: 3 }, hoursAgo) */
const answers = (signIn, { ok = 0, refused = 0, other = 0, turns = 0 } = {}, from = 2, until = from) => ({
  day: dayOf(from), signIn, ok, refused, other, turns, errors: refused,
  firstOkAt: ok ? at(from) : null, lastOkAt: ok ? at(until) : null, lastRefusedAt: refused ? at(until) : null,
});
const field = (name, category, { none = 0, signedIn = 0, unsure = 0, byValue = true, inErrors = 0, ago = 2 } = {}) => ({
  day: dayOf(ago), fieldPath: `response.body.${name}`, category, byValue, notSignedIn: none, signedIn, unsure, inErrors, lastAt: at(ago),
});
const check = (name, rows = [], fields = []) => {
  const [method, pathTemplate] = name.split(' ');
  return checkEndpoint({ method, pathTemplate, answers: rows, fields }, NOW).map((f) => `${f.check} ${f.severity}`);
};
const DATA = 'data_without_sign_in';
const SOMETIMES = 'sign_in_sometimes_missing';
const CHANGE = 'change_without_sign_in';
const SECRET = 'secret_in_answer';
const ERRORS = 'error_details';

describe('stays quiet for', () => {
  const quiet = (what, ...args) => it(what, () => assert.deepEqual(check(...args), []));

  quiet('an endpoint nothing is known about', 'GET /api/admin/users');
  quiet('an admin page that only ever answers 401', 'GET /api/admin/users', [answers('none', { refused: 40 })]);
  quiet('a login that returns a token', 'POST /api/auth/login', [answers('none', { ok: 40, refused: 9 })], [field('token', 'jwt', { none: 40 }), field('user.email', 'email', { none: 40 })]);
  quiet('a catalog used with and without sign-in', 'GET /api/catalog', [answers('none', { ok: 300 }), answers('bearer', { ok: 200 })]);
  quiet('a page that errors for everyone', 'DELETE /api/orders/{id}', [answers('none', { other: 40 })]);
  quiet('data given to signed-in callers', 'GET /api/customers/{id}', [answers('cookie', { ok: 40 })], [field('email', 'email', { signedIn: 40 }), field('ssn', 'ssn', { signedIn: 40 })]);
  quiet('a caller we are unsure about', 'DELETE /api/customers/{id}', [answers('unsure', { ok: 40 })], [field('email', 'email', { unsure: 40 })]);
  for (const kind of ['basic', 'api_key', 'user', 'cookie']) {
    quiet(`changes by callers signed in with ${kind}`, 'PUT /api/customers/{id}', [answers(kind, { ok: 40 })]);
  }
  quiet('a webhook, which has a signature instead', 'POST /api/webhooks/billing', [answers('none', { ok: 40 })]);
  quiet('a visitor filling a cart', 'POST /api/cart/items', [answers('none', { ok: 40 }), answers('bearer', { ok: 40 })]);
  quiet('a visitor emptying a cart', 'DELETE /api/cart/items/{id}', [answers('none', { ok: 40 })]);
  quiet('a guest checkout that receives a card number', 'POST /api/checkout', [answers('none', { ok: 40 })]);
  quiet('a newsletter form', 'POST /api/newsletter', [answers('none', { ok: 40 })]);
  quiet('a write seen only twice', 'POST /api/orders', [answers('none', { ok: 2 })]);
  quiet('something fixed more than a week ago', 'GET /api/customers/{id}', [answers('none', { ok: 40 }, 24 * 9)], [field('email', 'email', { none: 40, ago: 24 * 9 })]);
  quiet('a secret shown once to whoever made it', 'POST /api/keys', [answers('bearer', { ok: 40 })], [field('clientSecret', 'secret', { signedIn: 40, byValue: false })]);
  quiet('a full card number that only came in, or a masked one', 'GET /api/orders/{id}', [answers('bearer', { ok: 40 })], []);
  quiet('an error without details', 'GET /api/reports', [answers('bearer', { other: 4 })], []);
  for (const word of ['callback', 'contact', 'subscribe', 'feedback', 'search', 'basket', 'analytics', 'track', 'events', 'health', 'csrf']) {
    quiet(`an open ${word}`, `POST /api/${word}`, [answers('none', { ok: 40 })]);
  }
  quiet('GraphQL, one address for many actions', 'POST /graphql', [answers('none', { ok: 40 })]);
  for (const path of ['login', 'sign-in', 'sign-up', 'register', 'forgot-password', 'reset-password', 'magic-link', 'oauth/token', 'auth/callback/google']) {
    quiet(`data and changes on ${path}`, `POST /api/${path}`, [answers('none', { ok: 40, refused: 40 })], [field('email', 'email', { none: 40 })]);
  }
  quiet('an endpoint that was open, was fixed and refuses since', 'GET /api/orders/{id}', [
    { ...answers('none', { ok: 9, refused: 9 }, 5), lastRefusedAt: at(1) },
  ]);
});

describe('reports', () => {
  it('a customer record with a social security number, half the calls not signed in', () => {
    const found = checkEndpoint({
      method: 'GET', pathTemplate: '/api/customers/{id}',
      answers: [answers('none', { ok: 20 }), answers('bearer', { ok: 20 })],
      fields: [field('ssn', 'ssn', { none: 20, signedIn: 20 }), field('email', 'email', { none: 20, signedIn: 20 })],
    }, NOW);
    assert.equal(found.length, 1);
    assert.equal(found[0].severity, 'high');
    assert.equal(found[0].title, 'GET /api/customers/{id} gives out email and social security number without sign-in');
    assert.equal(found[0].proof, 'In the last 7 days: **20 answers with email and social security number went to callers who weren\'t signed in.** 20 went to signed-in callers. 0 callers were refused.');
  });

  it('one single answer is enough proof', () =>
    assert.deepEqual(check('GET /api/users', [answers('none', { ok: 1 })], [field('users[].email', 'email', { none: 1 })]), [`${DATA} high`]));

  it('less loudly: one personal field, a path that may be public, or only a name to go by', () => {
    const open = [answers('none', { ok: 5 })];
    assert.deepEqual(check('GET /api/about', open, [field('email', 'email', { none: 5 })]), [`${DATA} medium`]);
    assert.deepEqual(check('GET /api/stores', open, [field('stores[].phone', 'phone', { none: 5 })]), [`${DATA} medium`]);
    assert.deepEqual(check('GET /api/drivers/{id}', open, [field('phone', 'phone', { none: 5, byValue: false })]), [`${DATA} medium`]);
    assert.deepEqual(check('GET /api/stores', open, [field('stores[].ssn', 'ssn', { none: 5 })]), [`${DATA} high`]);
  });

  it('a password or a full card number in an answer, whoever got it', () => {
    const signedIn = [answers('bearer', { ok: 8 })];
    assert.deepEqual(check('GET /api/users/{id}', signedIn, [field('passwordHash', 'password', { signedIn: 8, byValue: false })]), [`${SECRET} high`]);
    assert.deepEqual(check('GET /api/orders/{id}', signedIn, [field('card', 'card', { signedIn: 8 })]), [`${SECRET} high`]);
    assert.deepEqual(check('GET /api/orders/{id}', signedIn, [field('card_number', 'card', { signedIn: 8, byValue: false })]), []);
  });

  it('a password or key, but not where the app shows its own texts or someone their own new secret', () => {
    const rows = [answers('bearer', { ok: 8 })];
    const one = (name, path, category) => check(name, rows, [field(path, category, { signedIn: 8, byValue: false })]);
    assert.deepEqual(one('GET /locales/{lang}', 'login.password', 'password'), []);
    for (const [name, path] of [['GET /api/2fa/setup', 'secret'], ['POST /api/keys', 'api_key'], ['POST /api/mfa/enable', 'backup_codes[]'], ['POST /auth/verify-code', 'reset_token']]) assert.deepEqual(one(name, path, 'secret'), [], name);
    for (const [name, path] of [['GET /api/keys', 'api_key'], ['POST /api/send-otp', 'otp'], ['POST /api/forgot-password', 'resetToken'], ['POST /api/users/search', 'secret'], ['GET /api/integrations', 'stripeSecretKey']]) {
      const listed = path === 'secret' ? '[].secret' : path;
      const rowsOf = [{ ...field('x', 'secret', { signedIn: 8, byValue: false }), fieldPath: listed.startsWith('[') ? `response.body${listed}` : `response.body.${listed}` }];
      assert.deepEqual(check(name, rows, rowsOf), [`${SECRET} high`], name);
    }
    assert.deepEqual(one('GET /api/config', 'apiKey', 'secret'), [`${SECRET} medium`], 'maybe made for browsers');
  });

  it('changes without sign-in', () => {
    const open = [answers('none', { ok: 9 })];
    assert.deepEqual(check('DELETE /api/orders/{id}', open), [`${CHANGE} high`]);
    assert.deepEqual(check('DELETE /api/events/{id}', open), [`${CHANGE} high`]);
    assert.deepEqual(check('POST /api/admin/jobs', open), [`${CHANGE} high`]);
    assert.deepEqual(check('POST /api/orders', open), [`${CHANGE} low`], 'an open form');
    for (const name of ['PATCH /store/carts/{id}/items/{item}', 'PUT /api/baskets/{id}', 'PATCH /api/checkouts/{id}', 'DELETE /cart/{id}']) assert.deepEqual(check(name, open), []);
  });

  it('the same cause once', () =>
    assert.deepEqual(
      check('PUT /api/customers/{id}', [answers('none', { ok: 9 })], [field('email', 'email', { none: 9 })]),
      [`${DATA} high`],
    ));

  it('says so when it only goes by the name, was seen once or changes data too', () => {
    const proof = (name, rows, fields) => {
      const [method, pathTemplate] = name.split(' ');
      return checkEndpoint({ method, pathTemplate, answers: rows, fields }, NOW)[0].proof;
    };
    assert.match(proof('GET /api/users', [answers('none', { ok: 1 })], [field('phone', 'phone', { none: 1, byValue: false })]), /^\*\*Seen once in the last 7 days:\*\* an answer with phone .* Judging by its name/);
    assert.match(proof('GET /api/users', [answers('none', { ok: 2 })], [field('phone', 'phone', { none: 2 })]), /^\*\*Seen twice/);
    assert.match(proof('PUT /api/users/{id}', [answers('none', { ok: 5 })], [field('phone', 'phone', { none: 5 })]), /It also changes data without sign-in\.$/);
  });

  it('tells a birth date from an address, and a token by name', () => {
    const fields = [['address', 'pii'], ['date_of_birth', 'pii'], ['session.token', 'token'], ['ship.street', 'pii']].map(([name, category]) => field(name, category, { none: 5 }));
    const [found] = checkEndpoint({ method: 'GET', pathTemplate: '/api/me', answers: [answers('none', { ok: 5 })], fields }, NOW);
    assert.deepEqual([found.severity, found.kinds], ['high', ['address', 'birth date', 'access token']]);
  });

  it('a password field, in the words on the page', () => {
    const [found] = checkEndpoint({ method: 'GET', pathTemplate: '/api/users', answers: [answers('bearer', { ok: 88 })], fields: [field('users[].password', 'password', { signedIn: 88, byValue: false })] }, NOW);
    assert.equal(found.title, 'GET /api/users returns a password field');
    assert.equal(found.proof, 'The field **users[].password** was in **88 answers** in the last 7 days, 88 of them to signed-in callers. We only saw the name, not what was in it.');
  });

  it('errors that show the code, once is enough', () => {
    const failing = (ok) => ({ method: 'GET', pathTemplate: '/api/reports', answers: [answers('bearer', { ok, other: 17 })], fields: [field('error.stack', 'error_detail', { inErrors: 17, byValue: false })] });
    const [found] = checkEndpoint(failing(0), NOW);
    assert.deepEqual([found.check, found.severity, found.times, found.title], [ERRORS, 'medium', 17, 'Errors on GET /api/reports include a stack trace']);
    assert.match(found.proof, /^\*\*17 error answers\*\* had a field called \*\*stack\*\* in the last 7 days\./);
    assert.deepEqual(check('GET /x', [answers('none', { other: 1 })], [field('sqlMessage', 'error_detail', { inErrors: 1 })]), [`${ERRORS} medium`]);
  });

  describe('an old version', () => {
    const version = (n, rows) => ({ method: 'GET', pathTemplate: `/api/v${n}/orders`, answers: rows });
    const old = version(1, [answers('bearer', { ok: 42 })]);
    const compare = (one, ...others) => {
      const [found] = checkEndpoint(one, NOW, newerVersion(one, others, NOW));
      return found && [found.severity, found.title];
    };
    it('next to a newer one that is used', () => {
      assert.deepEqual(compare(old, version(2, [answers('bearer', { ok: 9 })])), ['low', 'GET /api/v1/orders is still used next to /api/v2/orders']);
      assert.equal(plainText(checkEndpoint(old, NOW, version(2, [answers('bearer', { ok: 3900 })]))[0].proof), 'v1: 42 answers, last used 25 December. v2: 3,900 answers.');
    });
    it('loudly when only the new one is locked', () =>
      assert.equal(compare(version(1, [answers('none', { ok: 4 })]), version(2, [answers('none', { refused: 4 }), answers('bearer', { ok: 4 })]))[0], 'high'));
    it('not when either is unused, or the path is another one', () => {
      assert.equal(compare(old, version(2, [answers('none', { refused: 9 })])), undefined);
      assert.equal(compare(version(1, [answers('none', { refused: 9 })]), version(2, [answers('bearer', { ok: 9 })])), undefined);
      assert.equal(compare(version(2, old.answers), version(1, old.answers)), undefined);
      assert.equal(compare(old, { ...old, pathTemplate: '/api/v2/orders/{id}' }), undefined);
      assert.equal(compare(old, { ...version(2, old.answers), method: 'POST' }), undefined);
    });
  });

  it('an endpoint that lets some in and turns others away', () => {
    assert.deepEqual(check('GET /api/orders/{id}', [answers('none', { ok: 3, refused: 3 })]), [`${SOMETIMES} medium`]);
    assert.deepEqual(check('GET /api/orders/{id}', [answers('none', { ok: 3, refused: 2 })]), []);
    // Hidden words: one of these routes can be open and another locked.
    assert.deepEqual(check('GET /api/{value}', [answers('none', { ok: 9, refused: 9 })]), []);
  });

  it('a sign-in that went missing', () => {
    const before = answers('bearer', { ok: 25 }, 60, 40);
    const found = checkEndpoint({ method: 'GET', pathTemplate: '/api/reports', answers: [before, answers('none', { ok: 3 })] }, NOW);
    assert.deepEqual(found.map((f) => f.severity), ['high']);
    assert.match(plainText(found[0].why), /^This used to need sign-in. Something changed on 25 December\.$/);
    assert.match(plainText(found[0].proof), /First answered without sign-in: 25 December, 4:00 PM\.$/);
  });
});

describe('a finding we know', () => {
  const row = (over = {}) => ({
    check: DATA, status: 'open', kinds: ['email'], lastSeenAt: at(1), cleanRefused: 0, cleanAnswers: 0, cleanFrom: null,
    alsoRefuses: false, markedAt: null, badSinceMark: 0, timesOpened: 1, acceptUntil: null, acceptedKinds: [], ...over,
  });
  const now = new Date(NOW);
  const finding = { title: 't', severity: 'high', times: 1, why: 'w', proof: 'p', fix: 'f', kinds: ['email'] };
  const next = (known, seen, context = {}) => nextFinding(row(known), { bad: 0, good: 0, refused: 0, ...seen }, { at: now, ...context });

  it('closes when a caller without sign-in is refused', () => assert.equal(next({}, { refused: 1 }).status, 'fixed'));
  it('never closes without traffic', () => assert.equal(next({ lastSeenAt: at(24 * 90) }, {}).status, undefined));
  it('closes after 20 good answers, if they took a day', () => {
    assert.equal(next({}, { good: 500 }).status, undefined);
    assert.equal(next({ cleanFrom: at(25), cleanAnswers: 18 }, { good: 1 }).status, undefined);
    assert.equal(next({ cleanFrom: at(25), cleanAnswers: 19 }, { good: 1 }).status, 'fixed');
  });
  it('a problem in between starts the count again', () => {
    const { cleanAnswers, cleanFrom, status } = next({ cleanFrom: at(25), cleanAnswers: 19 }, { bad: 1, good: 5 }, { finding });
    assert.deepEqual([cleanAnswers, cleanFrom, status], [0, null, undefined]);
  });
  it('where some are refused all along, a refusal is only proof after "I fixed this"', () => {
    assert.equal(next({ cleanRefused: 1 }, { bad: 1 }, { finding: { ...finding, alsoRefuses: true } }).alsoRefuses, true);
    assert.equal(next({ alsoRefuses: true, cleanRefused: 1 }, { bad: 1 }, { finding: { ...finding, alsoRefuses: false } }).alsoRefuses, false, 'fixed and broken again');
    assert.equal(next({ alsoRefuses: true }, { refused: 1 }).status, undefined);
    assert.equal(next({ alsoRefuses: true, status: 'checking', markedAt: at(1) }, { refused: 1 }).status, 'fixed');
  });
  it('opens again when it is seen after "I fixed this", and counts', () => {
    const marked = { status: 'checking', markedAt: at(0.5) };
    const seen = next(marked, { bad: 3 }, { finding });
    assert.deepEqual([seen.status, seen.badSinceMark], ['open', 3]);
    assert.equal(next({ ...marked, status: 'open', badSinceMark: 3 }, { bad: 2 }, { finding }).badSinceMark, 5);
    assert.equal(next({ ...marked, markedAt: new Date(NOW + 1) }, { bad: 3 }, { finding }).status, undefined, 'seen before the button');
  });
  it('comes back after it was fixed', () => {
    const { status, timesOpened, markedAt } = next({ status: 'fixed', markedAt: at(3) }, { bad: 1 }, { finding });
    assert.deepEqual([status, timesOpened, markedAt], ['open', 2, null]);
    assert.deepEqual(next({ status: 'fixed' }, { refused: 1 }), {});
  });
  it('stays accepted, until something new is given out or the date passes', () => {
    const accepted = { status: 'accepted', acceptedKinds: ['email'], acceptUntil: new Date(NOW + HOUR) };
    assert.equal(next(accepted, { bad: 1 }, { finding }).status, undefined);
    assert.equal(next(accepted, { bad: 1 }, { finding: { ...finding, kinds: ['email', 'phone'] } }).status, 'open');
    assert.equal(next({ ...accepted, acceptUntil: at(1) }, { bad: 1 }, { finding }).status, 'open');
  });
  it('a password: 20 answers without it, over a day; a refusal says nothing', () => {
    assert.equal(next({ check: SECRET }, { refused: 5 }).status, undefined);
    assert.equal(next({ check: SECRET, cleanFrom: at(25), cleanAnswers: 19 }, { good: 1 }).status, 'fixed');
  });
  it('an old version: a week unused while the new one is', () => {
    const old = { check: 'old_version', lastSeenAt: at(24 * 7) };
    assert.equal(next(old, {}, { newerInUse: true }).status, 'fixed');
    assert.equal(next(old, {}).status, undefined);
    assert.equal(next({ ...old, lastSeenAt: at(24 * 6) }, {}, { newerInUse: true }).status, undefined);
  });
  it('error details: 5 errors without them, or 2 weeks of traffic', () => {
    assert.equal(next({ check: ERRORS, cleanAnswers: 3 }, { good: 1 }).status, undefined);
    assert.equal(next({ check: ERRORS, cleanAnswers: 4 }, { good: 1 }).status, 'fixed');
    assert.equal(next({ check: ERRORS, lastSeenAt: at(24 * 14) }, {}).status, 'fixed');
  });
  it('old news from a collector that was cut off proves nothing', () =>
    assert.deepEqual(nextFinding(row(), { bad: 0, good: 0, refused: 9 }, { at: at(2) }), {}));
});

it('counts one batch per check', () => {
  const batch = {
    method: 'GET',
    answers: [{ signIn: 'none', ok: 3, refused: 1, errors: 1 }, { signIn: 'bearer', ok: 5, other: 2, errors: 2 }, { signIn: 'unsure', ok: 7 }],
    fields: [
      { fieldPath: 'response.body.email', category: 'email', notSignedIn: 2, signedIn: 5 },
      { fieldPath: 'response.body.password', category: 'password', notSignedIn: 0, signedIn: 4 },
      { fieldPath: 'response.body.stack', category: 'error_detail', inErrors: 1 },
    ],
  };
  const all = Object.keys(CHECKS).map((name) => Object.values(countForCheck(name, batch)));
  assert.deepEqual(all, [[2, 6, 1], [3, 5, 1], [4, 11, 0], [3, 5, 1], [15, 0, 0], [1, 2, 0]]);
});

it('hides what sensitive data without sign-in already says, until that is fixed', () => {
  const both = (status) => [{ check: DATA, status, endpointId: 1 }, { check: CHANGE, status: 'open', endpointId: 1 }, { check: CHANGE, status: 'open', endpointId: 2 }];
  assert.deepEqual(['open', 'accepted', 'fixed'].map((status) => visibleFindings(both(status)).length), [2, 2, 3]);
});

describe('is careful when', () => {
  const open = [answers('none', { ok: 9 })];

  it('others were refused: those who got in may have shown something we do not know', () => {
    const some = [answers('none', { ok: 9, refused: 4, turns: 3 })];
    const ssn = [field('ssn', 'ssn', { none: 9 })];
    assert.deepEqual(check('GET /api/customers/{id}', some, ssn), [`${DATA} medium`]);
    assert.deepEqual(check('DELETE /api/orders/{id}', [answers('none', { ok: 9, refused: 2, turns: 3 })]), [`${CHANGE} medium`]);
    assert.deepEqual(check('GET /api/customers/{id}', [answers('none', { ok: 90, refused: 4, turns: 4 })], ssn), [`${DATA} high`]);
  });

  it('it was fixed and came back: a sign-in that broke, not a check we do not know', () => {
    const ssn = [field('ssn', 'ssn', { none: 9 })];
    for (const turns of [0, 1, 2]) {
      assert.deepEqual(check('GET /api/customers/{id}', [answers('none', { ok: 9, refused: 40, turns })], ssn), [`${DATA} high`]);
    }
  });

  it('contact details may belong to a business', () => {
    const contact = [field('phone', 'phone', { none: 9 }), field('email', 'email', { none: 9 })];
    assert.deepEqual(check('GET /api/restaurants/{id}', open, contact), [`${DATA} medium`]);
    assert.deepEqual(check('GET /api/patients/{id}', open, contact), [`${DATA} high`]);
    const schema = { type: 'object', properties: { firstName: { type: 'string' } } };
    const [found] = checkEndpoint({ method: 'GET', pathTemplate: '/api/r/{id}', answers: open, fields: contact, responseSchema: schema }, NOW);
    assert.equal(found.severity, 'high');
  });

  it('a long number looks like a card by chance', () => {
    const cards = (name, n) => field(name, 'card', { signedIn: n });
    const others = (name, n) => field(name, 'long_number', { signedIn: n });
    const rows = [answers('bearer', { ok: 100 })];
    assert.deepEqual(check('GET /api/parcels', rows, [cards('rows[].number', 30), others('rows[].number', 100)]), []);
    assert.deepEqual(check('GET /api/parcels', rows, [cards('number', 1)]), []);
    assert.deepEqual(check('GET /api/parcels', rows, [cards('number', 40)]), [`${SECRET} medium`]);
    assert.deepEqual(check('GET /api/parcels', rows, [cards('payment.number', 1)]), [`${SECRET} high`]);
    assert.deepEqual(check('GET /api/cards/{id}', rows, [cards('number', 1), others('number', 9)]), [`${SECRET} high`]);
  });

  it('a POST answers with one token, or people sign in through GraphQL', () => {
    assert.deepEqual(check('POST /api/devices', open, [field('token', 'jwt', { none: 9 })]), [`${DATA} medium`]);
    assert.deepEqual(check('GET /api/devices', open, [field('token', 'jwt', { none: 9 })]), [`${DATA} high`]);
    assert.deepEqual(check('POST /graphql', open, [field('data.signIn.token', 'jwt', { none: 9 }), field('data.signIn.user.email', 'email', { none: 9 })]), []);
    assert.deepEqual(check('POST /graphql', open, [field('data.users[].email', 'email', { none: 9 })]), [`${DATA} high`]);
  });
});

it('a list of records is reported, also where people sign in', () => {
  const rows = [answers('none', { ok: 9 })];
  assert.deepEqual(check('GET /api/auth/users', rows, [field('email', 'email', { none: 9 })]), []);
  const listed = { ...field('x', 'email', { none: 9 }), fieldPath: 'response.body[].email' };
  assert.deepEqual(check('GET /api/auth/users', rows, [listed]), [`${DATA} high`]);
  assert.deepEqual(check('POST /api/customers/refresh', rows, [listed]), [`${DATA} high`]);
});

describe('a sign-in went missing', () => {
  const signedIn = answers('bearer', { ok: 25 }, 60, 40);
  const missing = (...rows) => signInWentMissing(rows)?.toISOString() ?? null;

  it('needs 20 signed-in answers, a day of watching and 3 open ones', () => {
    assert.equal(missing(signedIn, answers('none', { ok: 3 }, 2)), at(2).toISOString());
    assert.equal(missing(signedIn, answers('none', { ok: 2 }, 2)), null);
    assert.equal(missing(answers('bearer', { ok: 19 }, 60), answers('none', { ok: 3 }, 2)), null);
    assert.equal(missing(answers('bearer', { ok: 25 }, 5, 3), answers('none', { ok: 3 }, 2)), null);
    assert.equal(missing(answers('unsure', { ok: 25 }, 60), answers('none', { ok: 3 }, 2)), null);
    assert.equal(missing(signedIn), null);
  });

  it('keeps its date while it lasts, and is not an endpoint that was always open', () => {
    assert.equal(missing(signedIn, answers('none', { ok: 9 }, 30, 26), answers('none', { ok: 9 }, 6)), at(30).toISOString());
    assert.equal(missing(answers('none', { ok: 5 }, 61, 41), signedIn, answers('none', { ok: 5 }, 30), answers('none', { ok: 5 }, 6)), null);
  });
});

it('what does most harm comes first', () => {
  const of = (check_, kinds = [], severity = 'high') => ({ check: check_, kinds, severity });
  const list = [of('old_version'), of(DATA, ['email']), of(SECRET, ['a password field']), of(DATA, ['email', 'social security number']), of(DATA, ['card number'], 'medium')];
  assert.deepEqual(list.sort(byHarm).map((f) => f.kinds.at(-1)), ['social security number', 'a password field', 'email', undefined, 'card number']);
});

it('knows where people sign in', () => {
  for (const path of ['/api/auth/login', '/users/sign-up', '/oauth/token', '/reset-password/{token}', '/auth/callback/google', '/api/auth/callback/{id}', '/login/',
    '/users/sign_in', '/api/login_check', '/api/authenticate', '/api/login/2fa', '/api/auth/local', '/trpc/auth.signIn', '/account/verifyEmail', '/api/reset-links/{id}']) {
    assert.ok(isSignInEndpoint('POST', path), path);
  }
  assert.ok(isSignInEndpoint('POST', '/api/sessions'));
  for (const path of ['/api/token/{id}/revoke', '/api/users/{id}', '/api/orders', '/', '/api/sessions/{id}/notes', '/payments/callback',
    '/api/auth/users/{id}', '/api/login-attempts/export', '/api/login/{id}/notes', '/api/customers/{id}/verify', '/api/authors']) {
    assert.ok(!isSignInEndpoint('POST', path), path);
  }
  assert.ok(!isSignInEndpoint('GET', '/api/sessions'));
  assert.ok(isSignInEndpoint('DELETE', '/api/session'));
  assert.ok(!isSignInEndpoint('DELETE', '/api/auth/users/{id}'));
  assert.ok(!isSignInEndpoint('DELETE', '/api/auth/keys'));
});

describe('tokens and passwords for someone who is signed in', () => {
  const schemaOf = (...names) => ({ type: 'object', properties: Object.fromEntries(names.map((name) => [name, { type: 'string' }])) });
  const found = (name, one, names) => {
    const [method, pathTemplate] = name.split(' ');
    return checkEndpoint({ method, pathTemplate, answers: [answers('bearer', { ok: 9 })], fields: [one], responseSchema: schemaOf(...names) }, NOW).map((f) => [f.severity, f.why]);
  };
  const token = field('authToken', 'token', { signedIn: 9, byValue: false });

  it('next to the settings of another service a token is high', () => {
    assert.equal(found('GET /api/channels', token, ['authToken', 'accountSid'])[0][0], 'high');
  });
  it('elsewhere we say that we can not tell', () => {
    assert.deepEqual(found('GET /api/state', token, ['authToken', 'name']), [['medium', "We can't tell whether this is the caller's own. If it is, accept it."]]);
    assert.deepEqual(found('POST /api/state', token, ['authToken', 'name']), [], 'made for the caller');
    assert.deepEqual(found('GET /api/video/state', token, ['authToken', 'name']), [], 'for one call');
  });
  it('a password with a user name and an end may expire', () => {
    const password = (byValue) => field('password', 'password', { signedIn: 9, byValue });
    assert.deepEqual(found('GET /api/turn', password(false), ['username', 'password', 'ttl']), [['medium', 'This may be made for the caller and expire. If so, accept it.']]);
    assert.equal(found('GET /api/turn', password(true), ['username', 'password', 'ttl'])[0][0], 'high', 'a stored password');
    assert.equal(found('GET /api/turn', password(false), ['username', 'password'])[0][0], 'high');
  });
  it('the same batch counts the same way', () => {
    const batch = { method: 'GET', pathTemplate: '/api/state', answers: [answers('bearer', { ok: 9 })], fields: [token] };
    assert.equal(countForCheck(SECRET, batch).bad, 9);
    assert.equal(countForCheck(SECRET, { ...batch, fields: [{ ...token, notSignedIn: 2 }] }).bad, 0, 'data without sign-in says it');
  });
});

describe('bank accounts, documents and health', () => {
  const severity = (path, name, category, byValue) => check(`GET ${path}`, [answers('none', { ok: 9 })], [field(name, category, { none: 9, byValue })]);
  it('a bank account is high for someone, medium for who wants to be paid', () => {
    assert.deepEqual(severity('/api/refunds/{id}', 'iban', 'bank', true), [`${DATA} high`]);
    assert.deepEqual(severity('/api/donate', 'iban', 'bank', true), [`${DATA} medium`]);
  });
  it('found by name only is medium', () => {
    assert.deepEqual(severity('/api/renters/{id}', 'drivers_license', 'license', false), [`${DATA} medium`]);
    assert.deepEqual(severity('/api/patients/{id}', 'diagnosis', 'health', false), [`${DATA} medium`]);
    assert.deepEqual(severity('/api/garage/{id}', 'diagnosis', 'health', false), []);
  });
});
