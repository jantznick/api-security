import assert from 'node:assert/strict';
import test from 'node:test';
import { InventoryAggregator } from '../src/pipeline/aggregate.js';
import { detectSensitiveFields } from '../src/pipeline/heuristics.js';

const seen = (...samples) => {
  const agg = new InventoryAggregator();
  for (const [authObserved, statusCode] of samples) {
    agg.ingestSample({ method: 'GET', path: '/api/account', authObserved, statusCode });
  }
  return agg.drain().endpoints[0];
};

const ofType = (ep, type) => ep.signals.filter((s) => s.type === type).map((s) => s.category);

test('being refused without a sign-in does not count as open', () => {
  const ep = seen(['bearer', 200], ['none', 401], ['none', 403], ['none', 404], ['none', 302]);
  assert.deepEqual(ep.authModes, ['bearer']);
  assert.equal(ep.hitCount, 5);
  assert.deepEqual(ofType(ep, 'auth_observed'), ['bearer']);
  assert.deepEqual(seen(['bearer', 200], ['none', 200]).authModes, ['bearer', 'none']);
  assert.deepEqual(seen(['none', 401]).authModes, []);
});

const withoutStretch = (answers) => answers.map(({ stretch, ...counts }) => counts);

test('answers are counted per kind of sign-in and result', () => {
  assert.deepEqual(
    withoutStretch(seen(['bearer', 200], ['bearer', 201], ['none', 401], ['none', 403], ['none', 500], ['none', 302], ['api_key', 200], ['smoke-signal', 200], [undefined, 200]).answers),
    [
      { signIn: 'bearer', ok: 2, errors: 0 },
      { signIn: 'none', refused: 2, other: 2, errors: 3 },
      { signIn: 'api_key', ok: 1, errors: 0 },
      { signIn: 'unsure', ok: 2, errors: 0 },
    ],
  );
});

test('how often someone got in right after a refusal is counted, also over batches', () => {
  const turns = (...stretches) => {
    const agg = new InventoryAggregator();
    let undelivered = null;
    for (const statuses of stretches) {
      for (const status of statuses) agg.ingestSample({ method: 'GET', path: '/x', statusCode: status, authObserved: 'none' });
      if (undelivered) agg.requeue(undelivered);
      undelivered = agg.drain();
    }
    return undelivered.endpoints[0].answers[0].stretch.turns;
  };
  assert.equal(turns([401, 401, 401, 200, 200]), 0, 'first locked, then open');
  assert.equal(turns([200, 401, 401, 200]), 1, 'fixed and broken again');
  assert.equal(turns([200, 401, 200, 403, 200, 404, 200]), 2);
  assert.equal(turns([200, 401], [200, 401], [200]), 2);
  assert.equal(turns([200], [401], [401, 200]), 1);
  assert.equal(turns([401], [200]), 0);
});

test('a good answer that nobody could look into is counted', () => {
  const read = (contentType, captured, bodyShape = null, statusCode = 200) => {
    const agg = new InventoryAggregator();
    agg.ingestSample({ method: 'GET', path: '/x', statusCode, authObserved: 'none', responseBodyCaptured: captured, response: { contentType, bodyShape } });
    const [{ unread, partly }] = agg.drain().endpoints[0].answers;
    return unread ? 'unread' : partly ? 'partly' : '';
  };
  assert.equal(read('text/csv', false), 'unread');
  assert.equal(read('application/json', false), 'unread', 'a stream');
  assert.equal(read('application/json', true, { type: 'array', items: [], partly: true }), 'partly');
  assert.equal(read('application/json', true, { type: 'array', items: [] }), '');
  assert.equal(read('text/html', false), '');
  assert.equal(read(null, false), '', 'nothing in it');
  assert.equal(read('text/csv', false, null, 404), '');
});

const text = (format) => ({ type: 'string', ...(format ? { format } : {}) });
const object = (properties) => ({ type: 'object', properties });
const answer = (authObserved, statusCode, response, request) => ({
  method: 'GET',
  path: '/api/customers/1',
  authObserved,
  statusCode,
  request: { bodyShape: request ?? null },
  response: { bodyShape: response },
});
const fieldsOf = (...samples) => {
  const agg = new InventoryAggregator();
  for (const sample of samples) agg.ingestSample(sample);
  return agg.drain().endpoints[0].fields;
};

test('sensitive fields are counted once per answer, by who got it', () => {
  const people = object({ people: { type: 'array', items: [object({ email: text('email') }), object({ email: text('email') })] } });
  assert.deepEqual(
    fieldsOf(answer('none', 200, people), answer('cookie', 200, people), answer('user', 200, people), answer('unsure', 200, people), answer('none', 401, people)),
    [{ fieldPath: 'response.body.people[].email', category: 'email', byValue: true, notSignedIn: 1, signedIn: 2, unsure: 1 }],
  );
});

test('what a caller sends is not something the endpoint gives out', () => {
  assert.deepEqual(fieldsOf(answer('none', 200, object({ status: text() }), object({ cardPan: text('card'), password: text() }))), []);
});

test('error answers that show code are counted, trace ids are not', () => {
  const crash = object({ error: object({ stack: text(), traceId: text(), trace: text() }) });
  assert.deepEqual(fieldsOf(answer('none', 500, crash), answer('bearer', 500, crash), answer('none', 200, crash)), [
    { fieldPath: 'response.body.error.stack', category: 'error_detail', byValue: false, inErrors: 2 },
  ]);
});

test('counts stay small whatever an app sends', () => {
  const keys = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, text('email')]));
  assert.equal(fieldsOf(answer('none', 200, object(keys))).length, 100);
});

test('a batch that could not be delivered is counted once, together with newer ones', () => {
  const agg = new InventoryAggregator();
  const one = answer('none', 200, object({ email: text('email') }));
  agg.ingestSample(one);
  const undelivered = agg.drain();
  agg.ingestSample(one);
  agg.ingestSample(answer('bearer', 500, object({ stack: text() })));
  agg.requeue(undelivered);
  const { endpoints, edges } = agg.drain();
  assert.equal(edges.length, 0);
  assert.equal(endpoints.length, 1);
  assert.deepEqual([endpoints[0].hitCount, endpoints[0].statusCodes], [3, { 200: 2, 500: 1 }]);
  assert.deepEqual(withoutStretch(endpoints[0].answers), [{ signIn: 'none', ok: 2, errors: 0 }, { signIn: 'bearer', other: 1, errors: 1 }]);
  assert.deepEqual(endpoints[0].fields.map((f) => [f.fieldPath, f.notSignedIn ?? 0, f.inErrors ?? 0]), [
    ['response.body.email', 2, 0],
    ['response.body.stack', 0, 1],
  ]);
});

const categories = (name, type = 'string', format) =>
  detectSensitiveFields(object({ [name]: { type, ...(format ? { format } : {}) } })).map((s) => s.category);

test('field names: what counts and what only sounds like it', () => {
  for (const [want, ...names] of [
    ['password', 'password', 'userPassword', 'password_hash', 'pwd'],
    ['secret', 'clientSecret', 'api_key', 'privateKey', 'resetToken', 'cvv', 'otp'],
    ['ssn', 'ssn', 'social_security'],
    ['card', 'cardNumber', 'cardPan', 'pan'],
    ['phone', 'phone', 'driverPhone', 'mobile'],
    ['token', 'token', 'accessToken'],
    ['pii', 'dateOfBirth', 'dob', 'street', 'address', 'shipping_address', 'postalCode'],
  ]) {
    for (const name of names) assert.deepEqual(categories(name), [want], name);
  }
  for (const name of ['nextPageToken', 'csrfToken', 'tokenType', 'timespan', 'hotel', 'ipAddress', 'emailTemplate', 'secretary', 'passwordUpdatedAt', 'email']) {
    assert.deepEqual(categories(name), [], name);
  }
  assert.deepEqual(categories('hasPassword', 'boolean'), []);
  assert.deepEqual(categories('tokenCount', 'integer'), []);
  assert.deepEqual(categories('token', 'integer'), []);
  assert.deepEqual(categories('address', 'null'), []);
  assert.deepEqual(categories('password', 'string', 'masked'), []);
  assert.deepEqual(categories('password', 'string', 'empty'), []);
});

const found = (shape) => detectSensitiveFields(shape).map((s) => `${s.fieldPath} ${s.category}`);

test('what a field is also depends on what is around it and in it', () => {
  assert.deepEqual(categories('password', 'string', 'other'), [], 'a label');
  assert.deepEqual(categories('x', 'string', 'password'), ['password'], 'a hash');
  assert.deepEqual(categories('x', 'string', 'secret'), ['secret'], 'a well-known kind of key');
  assert.deepEqual(categories('ssn', 'integer', 'ssn'), ['ssn']);
  assert.deepEqual(found(object({ errors: object({ password: text(), email: text() }), fieldErrors: object({ password: { type: 'array', items: [text()] } }) })), []);
  assert.deepEqual(found(object({ '{password}': object({ value: text() }) })), ['body.{password}.value password']);
  assert.deepEqual(found(object({ backup_codes: { type: 'array', items: [text()] } })), ['body.backup_codes[] secret']);
  assert.deepEqual(found(object({ to: { type: 'array', items: [text('email')] } })), ['body.to[] email']);
});

test('ten digits are a phone, but not in a bank account number', () => {
  assert.deepEqual(categories('contact', 'string', 'phone'), ['phone']);
  assert.deepEqual(categories('phoneNumber', 'string', 'phone'), ['phone']);
  assert.deepEqual(categories('bankAccountNumber', 'string', 'phone'), []);
  assert.deepEqual(categories('orderId', 'string', 'phone'), []);
});

test('a request the app has no route for is not an endpoint', () => {
  const agg = new InventoryAggregator();
  const at = new Date('2026-12-25T10:00:00Z');
  for (const statusCode of [404, 404, 401]) {
    agg.ingestSample({ method: 'GET', path: 'unmatched', statusCode, caller: { serviceName: 'web' } }, at);
  }
  const unmatched = [{ status: '404', count: 2, lastSeenAt: at.toISOString() }, { status: '401', count: 1, lastSeenAt: at.toISOString() }];
  assert.deepEqual(agg.drain(), { endpoints: [], edges: [], unmatched, hello: false });
});

test('getting back what you just sent is no leak, except a password', () => {
  const sent = (format) => ({ ...text(format), sent: true });
  assert.deepEqual(fieldsOf(answer('none', 200, object({ email: sent('email'), phone: sent('phone'), address: sent() }))), []);
  assert.deepEqual(fieldsOf(answer('none', 200, object({ password: sent() }))).map((f) => f.category), ['password']);
  const others = object({ rows: { type: 'array', items: [object({ email: sent('email') }), object({ email: text('email') })] } });
  assert.equal(fieldsOf(answer('none', 200, others)).length, 1);
});

test('names say when a number is something else', () => {
  const kinds = (name, format) => detectSensitiveFields(object({ [name]: text(format) })).map((s) => s.category);
  for (const name of ['barcode', 'orderNumber', 'tracking_number', 'id', 'postId', 'cursor']) assert.deepEqual(kinds(name, 'card'), [], name);
  for (const name of ['number', 'value', 'cardNumber', 'paymentReference']) assert.ok(kinds(name, 'card').includes('card'), name);
  assert.deepEqual(kinds('partNumber', 'ssn'), []);
  assert.deepEqual(kinds('taxId', 'ssn'), ['ssn']);
  assert.deepEqual(kinds('number', 'digits'), ['long_number']);
});

test('long numbers are counted next to cards, and are not a signal', () => {
  const agg = new InventoryAggregator();
  agg.ingestSample(answer('none', 200, object({ number: text('digits') })));
  const [endpoint] = agg.drain().endpoints;
  assert.deepEqual(endpoint.fields.map((f) => f.category), ['long_number']);
  assert.deepEqual(ofType(endpoint, 'long_number'), []);
});

test('a POST that brings a password is someone signing in, whatever the address says', () => {
  const word = (path, response, request) => {
    const agg = new InventoryAggregator();
    agg.ingestSample({ ...answer('none', 200, response, request), method: 'POST', path });
    return agg.drain().endpoints[0].answers[0].signIn;
  };
  const token = object({ token: text('jwt') });
  assert.equal(word('/api/entry', token, object({ name: text(), password: text() })), 'unsure');
  assert.equal(word('/api/entry', token, object({ variables: object({ passcode: text() }) })), 'unsure');
  assert.equal(word('/api/entry', token, object({ name: text(), hasPassword: { type: 'boolean' } })), 'none');
  assert.equal(word('/api/customers/{id}', token, object({ password: text() })), 'none');
  const list = object({ rows: { type: 'array', items: [object({ email: text('email') })] } });
  assert.equal(word('/api/export', list, object({ password: text() })), 'none');
});

test('requests nobody looked at are counted per day, whatever number comes in', () => {
  const agg = new InventoryAggregator();
  for (const count of [3, 4, undefined, -1, '9', 1.5]) agg.addLost(count, new Date('2026-12-25T10:00:00Z'));
  assert.deepEqual(agg.drain().unmatched, [{ status: 'lost', count: 7, lastSeenAt: '2026-12-25T10:00:00.000Z' }]);
});

const kindsIn = (properties) => detectSensitiveFields({ type: 'object', properties }).map((one) => [one.fieldPath, one.category, one.byValue]);

test('a long number in a field for a card does not stop the collector', () => {
  assert.deepEqual(kindsIn({ card_number: { type: 'string', format: 'digits' } }), [['body.card_number', 'long_number', true], ['body.card_number', 'card', false]]);
});

test('new kinds, by their check digits, their form or their name', () => {
  const text = { type: 'string' };
  assert.deepEqual(kindsIn({ note: { ...text, format: 'card_number' } }), [['body.note', 'card_number', true]]);
  assert.deepEqual(kindsIn({ card_number: { ...text, format: 'card_number' } }), [['body.card_number', 'card_number', true]], 'once');
  assert.deepEqual(kindsIn({ iban: { ...text, format: 'iban' }, account_number: { ...text, format: 'bank_account' } }).map(([, kind]) => kind), ['bank', 'bank']);
  assert.deepEqual(kindsIn({ passport_number: text, driversLicense: text, diagnosis: text, license: text, passport: { type: 'boolean' } }).map(([, kind]) => kind), ['passport', 'license', 'health']);
  assert.deepEqual(kindsIn({ link_token: text }), [], 'a one-time token for the caller');
});

test('JSON that was stored as text is part of the answer', () => {
  const json = { type: 'object', properties: { smtp: { type: 'object', properties: { password: { type: 'string' } } } } };
  assert.deepEqual(kindsIn({ payload: { type: 'string', json } }), [['body.payload.smtp.password', 'password', false]]);
});

test('the errors of .NET show code one level down', () => {
  const errors = (exception) => {
    const agg = new InventoryAggregator();
    agg.ingestSample({ method: 'GET', path: '/x', statusCode: 500, authObserved: 'none', response: { bodyShape: { type: 'object', properties: { exception } } } });
    return agg.drain().endpoints[0].fields.map((one) => one.fieldPath);
  };
  assert.deepEqual(errors({ type: 'object', properties: { details: { type: 'string' }, path: { type: 'string' } } }), ['response.body.exception.details']);
  assert.deepEqual(errors({ type: 'object', properties: { code: { type: 'integer' } } }), []);
  assert.deepEqual(errors({ type: 'null' }), []);
});
