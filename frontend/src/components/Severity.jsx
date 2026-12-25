const CLASSES = {
  high: 'bg-danger-50 text-danger-700',
  medium: 'bg-warn-50 text-warn-700',
  low: 'bg-ink-100 text-ink-700',
};

export default function Severity({ value }) {
  return (
    <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${CLASSES[value] || CLASSES.low}`}>
      {value}
    </span>
  );
}
