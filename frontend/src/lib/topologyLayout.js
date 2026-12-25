/**
 * Where to draw each caller and service: callers on the left, then each service one column
 * after the furthest one that calls it. Loops stop at the first repeat.
 */
export function layoutTopology({ nodes = [], edges = [], externalCallers = [] }) {
  const boxes = new Map();
  const add = (id, label, kind) => {
    if (!boxes.has(id)) boxes.set(id, { id, label: label || id, kind });
  };
  for (const n of nodes) add(n.id, n.label, 'service');
  const callers = new Set(externalCallers.map((c) => c.callerId));
  for (const c of externalCallers) add(c.callerId, c.label, 'caller');
  for (const e of edges) {
    add(e.from, e.from, 'caller');
    add(e.to, e.to, 'service');
  }

  const links = [
    ...edges.map((e) => ({ ...e, hits: e.observedHitCount ?? e.hitCount ?? 0 })),
    ...externalCallers.map((c) => ({ from: c.callerId, to: c.to, status: c.status, hits: c.observedHitCount ?? c.hitCount ?? 0 })),
  ].filter((l) => l.from !== l.to);

  const into = new Map();
  for (const l of links) into.set(l.to, [...(into.get(l.to) || []), l.from]);
  const depths = new Map();
  const depth = (id, seen) => {
    if (depths.has(id)) return depths.get(id);
    if (seen.has(id)) return 0;
    const next = new Set(seen).add(id);
    const before = (into.get(id) || []).filter((from) => !next.has(from));
    const d = before.length ? 1 + Math.max(...before.map((from) => depth(from, next))) : 0;
    if (seen.size === 0) depths.set(id, d);
    return d;
  };

  const columns = [];
  for (const box of boxes.values()) {
    const d = callers.has(box.id) ? 0 : depth(box.id, new Set());
    (columns[d] ||= []).push(box);
  }
  return { columns: columns.filter(Boolean), links };
}
