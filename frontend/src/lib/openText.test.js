import assert from 'node:assert/strict';
import test from 'node:test';
import { openTitle } from './openText.js';

test('says how many endpoints are open, also when it is one or none', () => {
  assert.equal(openTitle(1, 1, false), '1 endpoint answers without sign-in.');
  assert.equal(openTitle(12, 14, true), '12 more endpoints answer without sign-in.');
  assert.match(openTitle(0, 2, true), /^Every other endpoint .* meant to be public/);
  assert.match(openTitle(0, 0, false), /^In the last 7 days no endpoint/);
});
