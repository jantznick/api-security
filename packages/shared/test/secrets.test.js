import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { detectFormat, readJson, shapeBody } from '../src/index.js';
import { isNoSecret, secretFormatOf, secretKindOf } from '../src/secrets.js';

it('knows stored passwords and well-known keys by how they look', () => {
  const pad = 'Ab3'.repeat(14);
  for (const hash of [`$2b$12$${pad}`, `$argon2id$v=19$m=65536$${pad}`, `pbkdf2_sha256$600000$${pad}`, `$P$B${pad}`, `{SSHA}${pad}`, `scrypt:32768:8:1$${pad}`, `AQAAAAIAAYag${pad}`]) {
    assert.equal(secretFormatOf(hash), 'password', hash);
  }
  for (const key of [`sk_live_${pad}`, `whsec_${pad}`, 'AKIAABCDEFGHIJKLMNOP', `ghp_${pad}`, '-----BEGIN PRIVATE KEY-----\nMII', 'postgres://app:pw@db.internal/shop', 'Server=db;User=sa;Password=pw;', `https://hooks.slack.com/services/${pad}`]) {
    assert.equal(secretFormatOf(key), 'secret', key);
  }
  for (const plain of [`pk_live_${pad}`, 'https://example.com/a/b?c=d', 'postgres://db.internal/shop', '2026-12-25T10:00:00.000Z', 'price: $20 and more text', `sha512-${pad}`, 'desk-lamp-with-a-long-name']) {
    assert.equal(secretFormatOf(plain), null, plain);
  }
});

it('tells a label, a setting or a placeholder from a password', () => {
  for (const text of ['Password', 'Forgot your password?', 'Mot de passe', 'Neues Passwort', 'パスワード', 'At least 8 characters', 'string', 'required', 'errors.password.required', '{{password}}', '/run/secrets/key.pem']) {
    assert.ok(isNoSecret(text), text);
  }
  for (const text of ['hunter2', 'letmein', 'Summer2026!', 'correct horse battery staple', 'password', 'a8f5f167f44f4964e6c998dee827110c', 'changeme']) assert.ok(!isNoSecret(text), text);
});

it('says when a value is not what its name promises', () => {
  for (const [name, value, format] of [
    ['address', `0x${'ab12'.repeat(10)}`, 'other'], ['address', '10.0.0.4', 'other'], ['address', '1 Main St', 'address'], ['address', 'Oak Wood', null], ['dob', '1980-05-06', 'birth'], ['address', 'Enter your address', 'other'],
    ['phone-login', 'on', 'other'], ['phone', '555-0142', 'phone'], ['ssn', '219099000', 'ssn'], ['applicantSSN', 219099000, 'ssn'], ['ssn', '1234', 'other'],
    ['client_secret', 'pi_3Mt_secret_abc', 'other'], ['otp', 'on', 'other'], ['otp', '482913', null], ['pin', 13, 'other'], ['number', 219099000, null], ['anonKey', 'eyJhbGciOiJIUzI1NiJ9.e30.c2ln', 'other'],
  ]) {
    assert.equal(detectFormat(value, name), format, `${name}: ${value}`);
  }
});

it('keeps the kind of a secret when its name is held back, and finds the name next to a value', () => {
  assert.deepEqual(shapeBody({ zorb_password: 'x1', 'zorb.datasource.password': { value: 'x1' }, id: 1 }).properties, {
    '{password}': { type: 'object', properties: { value: { type: 'string' } }, truncatedKeys: false },
    id: { type: 'integer' },
  });
  assert.equal(shapeBody([{ name: 'DB_PASSWORD', value: 'x1' }]).items[0].properties.value.format, 'password');
  assert.equal(shapeBody([{ name: 'DB_HOST', value: 'x1' }]).items[0].properties.value.format, undefined);
});

it('describes what is sent: a record that leaves its password out of the answer has none', () => {
  const record = { id: 1, password: 'x', toJSON: () => ({ id: 1 }) };
  assert.deepEqual(Object.keys(shapeBody(record).properties), ['id']);
});

it('looks at big answers: rows from the beginning to the end, and says that it did not see all', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => ({ id: i, note: 'x', ...(i > 4000 ? { email: `a${i}@example.com` } : {}) }));
  const shape = shapeBody(rows);
  assert.equal(shape.partly, true);
  assert.ok(shape.items.some((item) => item.properties.email?.format === 'email'));
  assert.equal(shapeBody(rows.slice(0, 100)).partly, undefined);

  const whole = JSON.stringify(rows.slice(4100, 4200));
  assert.deepEqual(readJson(whole), { value: rows.slice(4100, 4200), partly: false });
  const big = JSON.stringify({ rows: Array.from({ length: 40_000 }, (_, i) => ({ id: i, text: 'a "quoted", [text] \\' })) });
  for (const raw of [big, Buffer.from(big)]) {
    const { value, partly } = readJson(raw);
    assert.equal(partly, true);
    assert.ok(value.rows.length > 1000);
    assert.deepEqual(value.rows[0], { id: 0, text: 'a "quoted", [text] \\' });
  }
  assert.deepEqual(readJson('[{"a":1},{"b":[1,{"c":"x', true), { value: [{ a: 1 }, { b: [1] }], partly: true });
  for (const none of ['', 'null', '<html>', '{"a":', 'x'.repeat(2_000_000)]) assert.equal(readJson(none), undefined);
});

it('sorts the field names of 40 well-known apps', () => {
  const { about, ...sets } = JSON.parse(readFileSync(new URL('../fixtures/secret-names.json', import.meta.url), 'utf8'));
  for (const [set, { secret, not }] of Object.entries(sets)) {
    const secrets = secret.split(' ');
    const missed = secrets.filter((name) => !secretKindOf(name));
    const wrong = not.split(' ').filter((name) => secretKindOf(name));
    assert.deepEqual(missed.filter((name) => /pass|pwd/i.test(name)), [], `${set}: passwords`);
    assert.ok(missed.length <= secrets.length * 0.08, `${set} missed ${missed.length} of ${secrets.length}: ${missed.join(' ')}`);
    assert.ok(wrong.length <= 3, `${set} wrong: ${wrong.join(' ')}`);
  }
});

it('looks inside longer texts and JSON stored as text, and sends only the kind', () => {
  const ssn = ['219', '10', '4821'].join('-');
  const inText = (text) => shapeBody({ note: text }).properties.note;
  assert.deepEqual(inText(`Please use 4111 1111 1111 1111, it expires 04/28.`), { type: 'string', format: 'card_number' });
  assert.deepEqual(inText(`{"card":"4111111111111111"} was refused`), { type: 'string', format: 'card_number' });
  assert.deepEqual(inText(`My number is ${ssn}, thanks`), { type: 'string', format: 'ssn' });
  for (const text of ['Order 4111 1111 1111 1111 has left', 'It says 4111111111111111 here', 'Write it as 123-45-6789', `Part ${ssn} fits`, 'Tracking 9400 1000 0000 0000 0000 00', `abc-${ssn}-7`]) {
    assert.deepEqual(inText(text), { type: 'string' }, text);
  }
  const body = { note: JSON.stringify({ user: 'Ann', password: 'geheim9', notes: JSON.stringify({ password: 'geheim9' }), ssn }) };
  const shape = shapeBody(body);
  assert.equal(shape.properties.note.json.properties.ssn.format, 'ssn');
  assert.deepEqual(shape.properties.note.json.properties.notes, { type: 'string' }, 'opened once');
  for (const value of ['geheim9', 'Ann', ssn]) assert.ok(!JSON.stringify(shape).includes(value), value);
  // The caller had just sent it.
  assert.deepEqual(shapeBody(body, undefined, new Set([body.note.toLowerCase()])).properties.note, { type: 'string', sent: true });
  assert.equal(shapeBody({ a: 'x1234 '.repeat(40_000) }).partly, true, 'too long to look at');
});

it('knows a bank account by its check digits, and a stored password by the salt next to it', () => {
  const { properties: iban } = shapeBody({ iban: 'DE89 3704 0044 0532 0130 00', other: 'DE88 3704 0044 0532 0130 00' });
  assert.deepEqual([iban.iban.format, iban.other.format], ['iban', undefined]);
  const bank = (routing) => shapeBody({ routing_number: routing, account_number: '000123456789' }).properties.account_number.format;
  assert.deepEqual([bank('011401533'), bank('011401534')], ['bank_account', undefined]);
  const hash = 'a1b2'.repeat(16);
  assert.equal(shapeBody({ hash, salt: 'c3d4e5f6' }).properties.hash.format, 'password');
  for (const one of [{ hash }, { hash: 'browns', salt: '1 tsp' }, { hash, salt: 'c3d4e5f6', seed: 'x' }]) assert.equal(shapeBody(one).properties.hash.format, undefined);
});

it('an amount in a price list is no key, and rows of a map by number are rows', () => {
  for (const value of ['unlimited', '10', 'up to 5', '30 days', '1,000,000']) assert.equal(detectFormat(value, 'api_tokens'), 'other', value);
  assert.equal(detectFormat('10', 'db_password'), null, 'can be a password');
  const { properties } = shapeBody({ 17: { email: 'ann@example.com' }, 18: { name: 'Bo' } });
  assert.deepEqual(properties['{id}'].properties, { email: { type: 'string', format: 'email' }, name: { type: 'string' } });
});
