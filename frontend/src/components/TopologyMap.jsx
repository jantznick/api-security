import { layoutTopology, placeTopology } from '../lib/topologyLayout';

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

  const { width, height, boxes, lines } = placeTopology({ columns, links }, BOX);

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ minWidth: width * 0.75, maxWidth: width * 1.15 }}
        className="w-full font-sans"
        role="img"
        aria-label={`Traffic map: ${links.map((l) => `${l.from} to ${l.to}`).join(', ')}`}
      >
        {lines.map(({ link: l, d, end, label }) => {
          const status = LINE[l.status] ? l.status : 'matched';
          return (
            <g key={`${l.from}-${l.to}`} className={LINE[status]}>
              <path d={d} fill="none" strokeWidth={1.75} strokeDasharray={status === 'missing' ? '5 5' : undefined} />
              <path d={`M${end.x - 5},${end.y - 5} L${end.x + 2},${end.y} L${end.x - 5},${end.y + 5}`} fill="none" strokeWidth={1.75} />
              <text
                x={label.x}
                y={label.y + 4}
                textAnchor="middle"
                fontSize={11}
                strokeWidth={6}
                style={{ paintOrder: 'stroke' }}
                className={`stroke-white ${TEXT[status]}`}
              >
                {status === 'missing' ? 'not seen' : l.hits.toLocaleString()}
              </text>
            </g>
          );
        })}
        {boxes.map((box) => {
          return (
            <g key={box.id}>
              <title>{box.id}</title>
              <rect
                x={box.x}
                y={box.y}
                width={BOX.w}
                height={BOX.h}
                rx={8}
                className={box.kind === 'service' ? 'fill-white stroke-ink-400' : 'fill-ink-50 stroke-ink-200'}
                strokeDasharray={box.kind === 'service' ? undefined : '4 3'}
              />
              <text x={box.x + BOX.w / 2} y={box.y + BOX.h / 2 + 4} textAnchor="middle" fontSize={12.5} className="fill-ink-900">
                {box.label.length > 22 ? `${box.label.slice(0, 21)}…` : box.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
