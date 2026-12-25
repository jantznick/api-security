/** What must be reported, and what must stay quiet. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkEndpoint, isSignInEndpoint, signInWentMissing } from '../src/index.js';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-25T18:00:00Z');
const at = (hoursAgo) => new Date(NOW - hoursAgo * HOUR);
const dayOf = (hoursAgo) => new Date(`${at(hoursAgo).toISOString().slice(0, 10)}T00:00:00Z`);

/** answers('none', { ok: 3 }, hoursAgo) */
const answers = (signIn, { ok = 0, refused = 0, other = 0 } = {}, from = 2, until = from) => ({
  day: dayOf(from), signIn, ok, refused, other, errors: refused,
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
  quiet('an error with a stack, for now', 'GET /api/reports', [answers('bearer', { other: 4 })], [field('stack', 'error_detail', { inErrors: 4 })]);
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
    assert.equal(found[0].title, 'GET /api/customers/{id} gives out social security number and email without sign-in');
    assert.equal(found[0].proof, 'Seen 20 times in the last 7 days. 20 went to signed-in callers. 0 callers were refused.');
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

  it('changes without sign-in', () => {
    const open = [answers('none', { ok: 9 })];
    assert.deepEqual(check('DELETE /api/orders/{id}', open), [`${CHANGE} high`]);
    assert.deepEqual(check('DELETE /api/events/{id}', open), [`${CHANGE} high`]);
    assert.deepEqual(check('POST /api/admin/jobs', open), [`${CHANGE} high`]);
    assert.deepEqual(check('POST /api/orders', open), [`${CHANGE} medium`]);
  });

  it('the same cause once', () =>
    assert.deepEqual(
      check('PUT /api/customers/{id}', [answers('none', { ok: 9 })], [field('email', 'email', { none: 9 })]),
      [`${DATA} high`],
    ));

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
    assert.match(found[0].why, /^This used to need a sign-in. Something changed on 2026-12-25/);
  });
});

describe('is careful when', () => {
  const open = [answers('none', { ok: 9 })];

  it('others were refused: those who got in may have shown something we do not know', () => {
    const some = [answers('none', { ok: 9, refused: 4 })];
    const ssn = [field('ssn', 'ssn', { none: 9 })];
    assert.deepEqual(check('GET /api/customers/{id}', some, ssn), [`${DATA} medium`]);
    assert.deepEqual(check('DELETE /api/orders/{id}', [answers('none', { ok: 9, refused: 2 })]), [`${CHANGE} medium`]);
    assert.deepEqual(check('GET /api/customers/{id}', [answers('none', { ok: 90, refused: 4 })], ssn), [`${DATA} high`]);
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
