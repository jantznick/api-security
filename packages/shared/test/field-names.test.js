import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSample, resolveCallerHints, shapeBody } from '../src/index.js';
import { FieldMemory } from '../src/fieldNames.js';
import { FIELD_WORDS } from '../src/fieldWords.js';
import { CONTENT_TYPES, HEADER_WORDS, METHODS } from '../src/labels.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
const { words, cases, requests } = fixture('field-names.json');

it('data used as a field name never leaves the app', () => {
  assert.equal(FIELD_WORDS.trim().split(/\s+/).join(' '), words);
  for (const { object, sent } of cases) {
    const { properties } = shapeBody(Object.fromEntries(object.map((key) => [key, 1])));
    assert.deepEqual(Object.keys(properties).sort(), [...new Set(sent)].sort(), object.join());
  }
});

it('a name we do not know is sent once it keeps coming back', () => {
  for (const { why, endpoint, body, times, sent, format } of requests) {
    let shape;
    for (let i = 0; i < times; i += 1) {
      shape = createSample({ route: endpoint, statusCode: 200, responseBody: body }).response.bodyShape;
    }
    const { properties } = shape.items?.[0] || shape;
    assert.deepEqual(Object.keys(properties).sort(), [...sent].sort(), why);
    if (format) assert.equal(properties['{key}'].format, format, why);
  }
});

it('a field added after a lot of traffic is learned too, and the memory stays small', () => {
  const memory = new FieldMemory();
  const ask = (endpoint, name) => memory.look(endpoint)('')(name);
  for (let i = 0; i < 10_000; i += 1) ask('GET /parts', `name${i}`);
  let needed = 0;
  while (!ask('GET /parts', 'torque')) needed += 1;
  assert.ok(needed < 100, `${needed} requests`);
  for (let i = 0; i < 10_000; i += 1) ask(`GET /${i}`, 'torque');
  assert.equal(ask('GET /parts', 'torque'), false, 'forgotten, so held back again');
});

it('of what a caller can write in headers, only labels on a list are sent', () => {
  const { methods, contentTypeList, headerWords, methodCases, callers, serviceNames, contentTypes, headerNames } = fixture('labels.json');
  for (const [ours, theirs] of [[METHODS, methods], [CONTENT_TYPES, contentTypeList], [HEADER_WORDS, headerWords]]) {
    assert.equal(ours.trim().split(/\s+/).join(' '), theirs);
  }
  for (const { value, sent } of methodCases) assert.equal(createSample({ route: '/x', method: value }).method, sent, value);
  for (const { value, sent } of serviceNames) {
    const headers = { 'X-Service-Name': value, 'X-Client-Name': 'checkout' };
    assert.equal(resolveCallerHints({ headers, callers }).serviceName, sent, value);
    assert.equal(resolveCallerHints({ headers }).serviceName, null, 'nothing listed');
  }
  for (const { value, sent } of contentTypes) {
    const { request } = createSample({ route: '/x', requestHeaders: { 'content-type': value } });
    assert.equal(request.contentType, sent, value);
    assert.equal(request.headers['content-type'] ?? null, sent, value);
  }
  for (const { value, sent } of headerNames) {
    assert.deepEqual(createSample({ route: '/x', requestHeaders: { [value]: '1' } }).request.headerNames, sent ? [sent] : [], value);
  }
});
