import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSample, resolveCallerHints, shapeBody } from '../src/index.js';
import { FieldMemory } from '../src/fieldNames.js';
import { FIELD_WORDS } from '../src/fieldWords.js';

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

it('only labels in a safe format are sent', () => {
  const { serviceNames, contentTypes, headerNames } = fixture('labels.json');
  for (const { value, sent } of serviceNames) {
    assert.equal(resolveCallerHints({ headers: { 'X-Service-Name': value } }).serviceName, sent, value);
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
