import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutTopology } from './topologyLayout.js';

const ids = (layout) => layout.columns.map((c) => c.map((b) => b.id));

test('services follow the ones that call them, callers come first', () => {
  const layout = layoutTopology({
    nodes: [{ id: 'ledger' }, { id: 'shop' }, { id: 'web' }],
    edges: [
      { from: 'web', to: 'shop' },
      { from: 'shop', to: 'ledger' },
      { from: 'report-job', to: 'ledger', status: 'shadow', observedHitCount: 3 },
    ],
    externalCallers: [{ callerId: 'mobile', label: 'Mobile App', to: 'shop', status: 'matched' }],
  });
  assert.deepEqual(ids(layout), [['web', 'mobile', 'report-job'], ['shop'], ['ledger']]);
  assert.equal(layout.links.length, 4);
  assert.equal(layout.links[2].hits, 3);
});

test('services that call each other still get a place', () => {
  const layout = layoutTopology({
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'a', to: 'a' }],
  });
  assert.equal(ids(layout).flat().length, 2);
  assert.equal(layout.links.length, 2);
});
