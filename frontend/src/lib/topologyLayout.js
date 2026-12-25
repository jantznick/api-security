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

/**
 * Coordinates for the boxes and lines. A line that passes a column gets a free slot there, between the
 * boxes; one that goes back (services that call each other) runs below them all. So no line is ever
 * behind a box.
 * @returns {{ width: number, height: number, boxes: object[], lines: { link: object, d: string, end: {x,y}, label: {x,y} }[] }}
 */
export function placeTopology({ columns, links }, { w, h, gapX, gapY, slot = 8 }) {
  const col = new Map(columns.flatMap((column, i) => column.map((box) => [box.id, i])));
  const back = links.filter((l) => col.get(l.to) <= col.get(l.from));
  const left = back.length ? gapX / 2 : 0;
  const x = (i) => 1 + left + i * (w + gapX);

  // Column by column: each passing line goes in where it is closest to where it came from.
  const rows = columns.map((column) => column.map((box) => ({ box, size: h })));
  const middles = new Map(); // box id, or link and column -> y before centring
  const measure = (row) => {
    const total = row.reduce((sum, item) => sum + item.size + gapY, -gapY);
    let y = -total / 2;
    return row.map((item) => {
      const middle = y + item.size / 2;
      y += item.size + gapY;
      return middle;
    });
  };
  const key = (link, i) => `${links.indexOf(link)}|${i}`;
  rows.forEach((row, i) => {
    const passing = links
      .filter((l) => col.get(l.from) < i && col.get(l.to) > i)
      .map((link) => ({ link, from: middles.get(i - 1 === col.get(link.from) ? link.from : key(link, i - 1)) }))
      .sort((a, b) => a.from - b.from);
    for (const { link, from } of passing) {
      const ys = measure(row);
      const at = ys.findIndex((y) => y > from);
      row.splice(at < 0 ? row.length : at, 0, { link, size: slot });
    }
    measure(row).forEach((y, n) => middles.set(row[n].box ? row[n].box.id : key(row[n].link, i), y));
  });

  const tallest = Math.max(...rows.map((row) => row.reduce((sum, item) => sum + item.size + gapY, -gapY)));
  const y = (id) => gapY + tallest / 2 + middles.get(id);
  const lane = (n) => gapY + tallest + gapY / 2 + n * 14;

  const lines = links.map((link) => {
    const [a, b] = [col.get(link.from), col.get(link.to)];
    const end = { x: x(b) - 6, y: y(link.to) };
    let at = { x: x(a) + w, y: y(link.from) };
    let d = `M${at.x},${at.y}`;
    // Only between two columns, where there are no boxes.
    const curve = (to) => {
      const mid = (at.x + to.x) / 2;
      d += ` C${mid},${at.y} ${mid},${to.y} ${to.x},${to.y}`;
      at = to;
    };
    if (b <= a) {
      const down = lane(back.indexOf(link));
      const [right, before] = [at.x + gapX / 4, x(b) - gapX / 4];
      d += ` H${right} V${down} H${before} V${end.y} H${end.x}`;
      return { link, d, end, label: { x: (right + before) / 2, y: down } };
    }
    for (let i = a + 1; i < b; i += 1) {
      curve({ x: x(i), y: y(key(link, i)) });
      d += ` H${x(i) + w}`;
      at = { x: x(i) + w, y: at.y };
    }
    const label = { x: (at.x + end.x) / 2, y: (at.y + end.y) / 2 };
    curve(end);
    return { link, d, end, label };
  });

  return {
    width: x(columns.length - 1) + w + 1 + (back.length ? gapX / 2 : 0),
    height: back.length ? lane(back.length - 1) + gapY : tallest + 2 * gapY,
    boxes: rows.flatMap((row, i) => row.filter((item) => item.box).map(({ box }) => ({ ...box, x: x(i), y: y(box.id) - h / 2 }))),
    lines,
  };
}
