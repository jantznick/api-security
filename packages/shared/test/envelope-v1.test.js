import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createSample,
  createEnvelope,
  validateEnvelope,
  redactHeaders,
  shapeBody,
  ENVELOPE_VERSION,
} from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, '..', 'fixtures');

function loadFixture(name) {
  return JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'));
}

describe('envelope v1 golden fixtures', () => {
  it('validateEnvelope accepts envelope-v1-minimal.json', () => {
    const minimal = loadFixture('envelope-v1-minimal.json');
    assert.equal(minimal.version, ENVELOPE_VERSION);
    assert.deepEqual(validateEnvelope(minimal), { ok: true });
  });

  it('validateEnvelope accepts envelope built around sample-shaped.json', () => {
    const sample = loadFixture('sample-shaped.json');
    const envelope = {
      version: 1,
      apiKey: 'ask_test_key_fixture',
      samples: [sample],
      sentAt: '2026-01-15T12:00:01.000Z',
    };
    assert.deepEqual(validateEnvelope(envelope), { ok: true });
  });

  it('validateEnvelope rejects wrong version and missing samples', () => {
    assert.equal(validateEnvelope({ version: 2, samples: [] }).ok, false);
    assert.equal(validateEnvelope({ version: 1 }).ok, false);
    assert.equal(validateEnvelope(null).ok, false);
  });
});

describe('createSample + redaction stable shapes', () => {
  it('matches sample-shaped.json for known inputs', () => {
    const expected = loadFixture('sample-shaped.json');
    const actual = createSample({
      method: 'POST',
      path: '/api/users',
      statusCode: 201,
      latencyMs: 42,
      requestHeaders: {
        'content-type': 'application/json',
        authorization: 'Bearer secret-token',
        'x-request-id': 'req-abc-123',
      },
      responseHeaders: {
        'content-type': 'application/json',
        'set-cookie': 'session=abc',
      },
      requestBody: {
        email: 'user@example.com',
        password: 'hunter2',
        profile: { name: 'Ada', age: 36 },
      },
      responseBody: {
        id: 'usr_01',
        email: 'user@example.com',
        token: 'should-redact',
      },
      authObserved: 'bearer',
      timestamp: '2026-01-15T12:00:00.000Z',
    });
    assert.deepEqual(actual, expected);
  });

  it('redactHeaders strips sensitive values', () => {
    const out = redactHeaders({
      Authorization: 'Bearer xyz',
      Cookie: 'a=1',
      'X-Request-Id': 'abc',
    });
    assert.equal(out.authorization, '[REDACTED]');
    assert.equal(out.cookie, '[REDACTED]');
    assert.equal('x-request-id' in out, false);
  });

  it('no value from a body or header is ever in a sample', () => {
    const f = loadFixture('no-values.json');
    const sample = createSample({
      method: 'POST',
      path: '/x',
      statusCode: 200,
      latencyMs: 1,
      requestHeaders: f.requestHeaders,
      responseHeaders: f.responseHeaders,
      requestBody: f.body,
      responseBody: f.body,
    });
    assert.deepEqual(sample.request.headers, f.sentRequestHeaders);
    assert.deepEqual(sample.response.headers, f.sentResponseHeaders);
    // Written in groups a card is certain. The connectors in other languages say "card" for both, still.
    const plainCard = (shape) => JSON.parse(JSON.stringify(shape).replaceAll('"card_number"', '"card"'));
    assert.deepEqual(plainCard(sample.request.bodyShape), f.bodyShape);
    // The same values came back: each is marked, and otherwise the shape is the same.
    const marked = JSON.stringify(sample.response.bodyShape);
    assert.ok(marked.includes('"sent":true'));
    assert.deepEqual(plainCard(JSON.parse(marked.replaceAll(',"sent":true', ''))), f.bodyShape);
    const sent = JSON.stringify(sample);
    for (const v of f.neverSent) assert.ok(!sent.includes(v), `${v} leaked`);
    assert.ok(sample.request.headerNames.includes('referer'));
  });

  it('connectors in other languages test against these same fixtures', () => {
    for (const dir of [
      'go/apiglimpse/testdata',
      'java/src/test/resources/fixtures',
      'dotnet/ApiGlimpse.AspNetCore.Tests/Fixtures',
    ]) {
      const copies = join(__dirname, '..', '..', '..', 'connectors', dir);
      for (const name of ['connection.json', 'no-values.json', 'sign-in.json', 'paths.json', 'field-names.json', 'labels.json', 'sample-shaped.json', 'envelope-v1-minimal.json', 'envelope-v1-sample.json']) {
        assert.deepEqual(JSON.parse(readFileSync(join(copies, name), 'utf8')), loadFixture(name), `${dir}/${name}`);
      }
    }
  });

  it('createEnvelope uses version 1 and samples array', () => {
    const sample = loadFixture('sample-shaped.json');
    const env = createEnvelope({ apiKey: 'ask_x', samples: [sample] });
    assert.equal(env.version, 1);
    assert.equal(env.apiKey, 'ask_x');
    assert.equal(env.samples.length, 1);
    assert.equal(typeof env.sentAt, 'string');
    assert.deepEqual(validateEnvelope(env), { ok: true });
  });

  it('includes responseBodyCaptured only when explicitly provided', () => {
    const without = createSample({
      method: 'GET',
      path: '/',
      statusCode: 200,
      latencyMs: 1,
      responseBody: { ok: true },
    });
    assert.equal('responseBodyCaptured' in without, false);

    const captured = createSample({
      method: 'GET',
      path: '/',
      statusCode: 200,
      latencyMs: 1,
      responseBody: { ok: true },
      responseBodyCaptured: true,
    });
    assert.equal(captured.responseBodyCaptured, true);
    assert.equal(captured.response.bodyShape?.type, 'object');

    const skipped = createSample({
      method: 'GET',
      path: '/',
      statusCode: 200,
      latencyMs: 1,
      responseBodyCaptured: false,
    });
    assert.equal(skipped.responseBodyCaptured, false);
    assert.equal(skipped.response.bodyShape, null);
  });
});

describe('nothing to protect: masked and empty', () => {
  it('says so, and only then', () => {
    const formats = {
      empty: [''],
      masked: ['***-**-1234', 'xxxx', 'XXX-XX-6789', '**** **** **** 4242', '••••••4242', '...', '(***) ***-4477'],
      ssn: ['078-05-1120'],
      email: ['jane@example.com', 'j***@example.com'],
      none: ['x', '**', 'xxx-big-12345', '***secret-token', 'hello', '-', ' '],
    };
    for (const [format, values] of Object.entries(formats)) {
      for (const value of values) {
        assert.deepEqual(shapeBody(value), { type: 'string', ...(format === 'none' ? {} : { format }) }, value);
      }
    }
  });

  it('never hides an email among held-back names', () => {
    const { properties } = shapeBody({ jane: '', bob: 'bob@example.com', eve: '***' });
    assert.deepEqual(properties, { '{key}': { type: 'string', format: 'email' } });
  });
});
