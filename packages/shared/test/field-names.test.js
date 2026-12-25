import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shapeBody } from '../src/index.js';
import { FIELD_WORDS } from '../src/fieldWords.js';

const { words, cases } = JSON.parse(readFileSync(new URL('../fixtures/field-names.json', import.meta.url), 'utf8'));

it('data used as a field name never leaves the app', () => {
  assert.equal(FIELD_WORDS.trim().split(/\s+/).join(' '), words);
  for (const { object, sent } of cases) {
    const { properties } = shapeBody(Object.fromEntries(object.map((key) => [key, 1])));
    assert.deepEqual(Object.keys(properties).sort(), [...new Set(sent)].sort(), object.join());
  }
});
