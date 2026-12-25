import { layoutTopology } from '../lib/topologyLayout';

const BOX = { w: 150, h: 40, gapX: 90, gapY: 24 };
const LINE = {
  matched: 'stroke-signal-600',
  missing: 'stroke-danger-700',
  shadow: 'stroke-warn-700',
};
const TEXT = { matched: 'fill-signal-800', missing: 'fill-danger-700', shadow: 'fill-warn-700' };

/** Who calls what, left to right. Colours follow the compare result when there is one. */
export default function TopologyMap({ nodes, edges, externalCallers }) {
  const { columns, links } = layoutTopology({ nodes, edges, externalCallers });
  if (!columns.length) return <p className="text-sm text-ink-500">Nothing to draw yet.</p>;

  const tallest = Math.max(...columns.map((c) => c.length));
  const height = tallest * (BOX.h + BOX.gapY) + BOX.gapY;
  const width = columns.length * (BOX.w + BOX.gapX) - BOX.gapX + 2;
  const at = new Map();
  columns.forEach((column, x) => {
    const top = (height - column.length * (BOX.h + BOX.gapY) + BOX.gapY) / 2;
    column.forEach((box, y) => {
      at.set(box.id, { x: 1 + x * (BOX.w + BOX.gapX), y: top + y * (BOX.h + BOX.gapY) });
    });
  });

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ minWidth: width * 0.75, maxWidth: width * 1.15 }}
        className="w-full font-sans"
        role="img"
        aria-label={`Traffic map: ${links.map((l) => `${l.from} to ${l.to}`).join(', ')}`}
      >
        {links.map((l) => {
          const a = at.get(l.from);
          const b = at.get(l.to);
          const status = LINE[l.status] ? l.status : 'matched';
          const x1 = a.x + BOX.w;
          const y1 = a.y + BOX.h / 2;
          const x2 = b.x - 6;
          const y2 = b.y + BOX.h / 2;
          const bend = Math.max(40, Math.abs(x2 - x1) / 2);
          return (
            <g key={`${l.from}-${l.to}`} className={LINE[status]}>
              <path
                d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`}
                fill="none"
                strokeWidth={1.75}
                strokeDasharray={status === 'missing' ? '5 5' : undefined}
              />
              <path d={`M${x2 - 5},${y2 - 5} L${x2 + 2},${y2} L${x2 - 5},${y2 + 5}`} fill="none" strokeWidth={1.75} />
              {b.x > a.x && b.x - a.x <= BOX.w + BOX.gapX ? (
                <text
                  x={(x1 + x2) / 2}
                  y={(y1 + y2) / 2 + 4}
                  textAnchor="middle"
                  fontSize={11}
                  strokeWidth={6}
                  style={{ paintOrder: 'stroke' }}
                  className={`stroke-white ${TEXT[status]}`}
                >
                  {status === 'missing' ? 'not seen' : l.hits.toLocaleString()}
                </text>
              ) : null}
            </g>
          );
        })}
        {columns.flat().map((box) => {
          const p = at.get(box.id);
          return (
            <g key={box.id}>
              <title>{box.id}</title>
              <rect
                x={p.x}
                y={p.y}
                width={BOX.w}
                height={BOX.h}
                rx={8}
                className={box.kind === 'service' ? 'fill-white stroke-ink-400' : 'fill-ink-50 stroke-ink-200'}
                strokeDasharray={box.kind === 'service' ? undefined : '4 3'}
              />
              <text x={p.x + BOX.w / 2} y={p.y + BOX.h / 2 + 4} textAnchor="middle" fontSize={12.5} className="fill-ink-900">
                {box.label.length > 22 ? `${box.label.slice(0, 21)}…` : box.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
