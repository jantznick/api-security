import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimiter } from '../src/lib/rateLimit.js';

test('so many at once, then one more every so often, and it says how long to wait', () => {
  let now = 0;
  const { check } = createRateLimiter({ windowMs: 60_000, maxRequests: 120, now: () => now });
  for (let i = 0; i < 120; i += 1) assert.equal(check('a'), 0);
  assert.equal(check('a'), 1);
  assert.equal(check('b'), 0);
  now += 500;
  assert.equal(check('a'), 0);
  assert.equal(check('a'), 1);
  // One message a second is always fine.
  for (let i = 0; i < 600; i += 1) {
    now += 1000;
    assert.equal(check('a'), 0);
  }
});
