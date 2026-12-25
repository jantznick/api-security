import { INSTALL_STACKS } from '../lib/installSnippets';

/** Express, Fastify, NestJS or Next.js. */
export default function StackTabs({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Your app uses">
      {INSTALL_STACKS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-9 cursor-pointer rounded-md border px-3 py-1.5 text-sm font-medium ${
            value === id
              ? 'border-ink-900 bg-ink-900 text-white'
              : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
