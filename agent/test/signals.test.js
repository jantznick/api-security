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

test('being refused without a sign-in does not count as open', () => {
  const ep = seen(['bearer', 200], ['none', 401], ['none', 403]);
  assert.deepEqual(ep.authModes, ['bearer']);
  assert.equal(ep.hitCount, 3);
  assert.ok(!ep.signals.some((s) => s.category === 'none'));
  assert.deepEqual(seen(['bearer', 200], ['none', 200]).authModes, ['bearer', 'none']);
});

test('a yes/no field about a password is not a password', () => {
  const found = (type) =>
    detectSensitiveFields({ type: 'object', properties: { hasPassword: { type } } }).length;
  assert.equal(found('boolean'), 0);
  assert.equal(found('string'), 1);
});
