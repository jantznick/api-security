import test from 'node:test';
import assert from 'node:assert/strict';
import { daySaid, localDay, mailTo } from './leads.js';

test('an address can add nothing to the mail', () => {
  assert.equal(mailTo('ann@shop.example'), 'mailto:ann@shop.example');
  assert.equal(mailTo('a?bcc=x&body=y@shop.example'), 'mailto:a%3Fbcc%3Dx%26body%3Dy@shop.example');
});

test('days stay the day they are', () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(daySaid('2026-12-28', new Date(2026, 11, 25)), '28 December');
  assert.equal(daySaid('2027-01-02', new Date(2026, 11, 25)), '2 January 2027');
});
