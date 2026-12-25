export default function GreyRows({ rows = 3 }) {
  return (
    <div className="mt-6 divide-y divide-ink-100 rounded-lg border border-ink-200 bg-white" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-4 px-4 py-4">
          <div className="h-5 w-14 rounded bg-ink-100" />
          <div className="h-5 flex-1 rounded bg-ink-100" />
        </div>
      ))}
    </div>
  );
}
