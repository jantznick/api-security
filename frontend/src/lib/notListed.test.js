import assert from 'node:assert/strict';
import test from 'node:test';
import { limitText, lostText, unreadText, unmatchedText } from './notListed.js';

test('says what the endpoint list leaves out, with the real number', () => {
  assert.equal(limitText(25, 25, 7), 'You’re at 25 of 25 endpoints. 7 more were called but aren’t checked.');
  assert.equal(limitText(25, 25, 1), 'You’re at 25 of 25 endpoints. 1 more was called but isn’t checked.');
  assert.equal(limitText(25, 25, 0), 'You’re at 25 of 25 endpoints. New ones won’t be checked.');
  assert.equal(limitText(25, 25, 1000), 'You’re at 25 of 25 endpoints. 1,000 or more others were called but aren’t checked.');
  assert.equal(limitText(21, 25, 0), 'You’re at 21 of 25 endpoints.');
  assert.match(unmatchedText(1), /^Last 7 days: 1 request for a page/);
  assert.match(unmatchedText(1412), /^Last 7 days: 1,412 requests for pages that don’t exist\. None got data\./);
  assert.match(lostText(1412), /^Last 7 days: 1,412 requests were not looked at/);
});

test('answers we could not read, or only partly', () => {
  assert.equal(unreadText({ all: 9, unread: 0, partly: 0 }), null);
  assert.equal(unreadText(undefined), null);
  assert.match(unreadText({ all: 1340, unread: 12, partly: 0 }), /^Last 7 days: of 1,340 good answers we couldn’t read 12 \(/);
  assert.match(unreadText({ all: 9, unread: 1, partly: 2 }), /read 1 \(.*\), and we read only a part of 2/);
});
