import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutTopology, placeTopology } from './topologyLayout.js';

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

/** Points along a path made of M, H, V and C. */
function points(d) {
  const out = [];
  let at;
  for (const [, kind, rest] of d.matchAll(/([MHVC])([^MHVC]*)/g)) {
    const n = rest.trim().split(/[ ,]+/).map(Number);
    if (kind === 'M') at = { x: n[0], y: n[1] };
    const from = at;
    const to = { M: at, H: { x: n[0], y: from.y }, V: { x: from.x, y: n[0] }, C: { x: n[4], y: n[5] } }[kind];
    for (let t = 0; t <= 1; t += 0.02) {
      const u = 1 - t;
      const mix = (a, b, c, e) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * e;
      out.push(kind === 'C'
        ? { x: mix(from.x, n[0], n[2], to.x), y: mix(from.y, n[1], n[3], to.y) }
        : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
    }
    at = to;
  }
  return out;
}

const BOX = { w: 150, h: 40, gapX: 90, gapY: 24 };
const chain = (...pairs) => ({ nodes: [], edges: pairs.map(([from, to]) => ({ from, to })) });

test('no line runs behind a box, and all of it is on the drawing', () => {
  const maps = {
    skips: chain(['web', 'shop'], ['shop', 'stock'], ['stock', 'ledger'], ['web', 'ledger'], ['shop', 'ledger'], ['web', 'stock']),
    loop: chain(['a', 'b'], ['b', 'c'], ['c', 'a'], ['c', 'b'], ['x', 'c']),
    wide: chain(...'bcdefg'.split('').map((id) => ['a', id]), ...'bcdefg'.split('').map((id) => [id, 'z']), ['a', 'z'], ['m', 'z']),
  };
  for (const [name, input] of Object.entries(maps)) {
    const layout = layoutTopology(input);
    const { boxes, lines, width, height } = placeTopology(layout, BOX);
    assert.equal(lines.length, input.edges.length);
    for (const { link, d } of lines) {
      for (const p of points(d)) {
        assert.ok(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height, `${name}: ${link.from}-${link.to} leaves the drawing`);
        const hit = boxes.find((b) => p.x > b.x + 1 && p.x < b.x + BOX.w - 1 && p.y > b.y && p.y < b.y + BOX.h);
        assert.equal(hit?.id, undefined, `${name}: ${link.from}-${link.to}`);
      }
    }
    for (const a of boxes) for (const b of boxes) assert.ok(a === b || a.x !== b.x || Math.abs(a.y - b.y) >= BOX.h, 'boxes overlap');
  }
});
