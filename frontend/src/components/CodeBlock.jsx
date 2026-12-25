import { toast } from 'sonner';

export async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error('Could not copy');
  }
}

/** Code with a button that copies it. */
export default function CodeBlock({ code, label = 'Code' }) {
  return (
    <div className="relative mt-2 rounded-lg bg-ink-950">
      <pre className="overflow-x-auto p-4 pt-12 text-xs sm:pr-20 sm:pt-4 leading-relaxed text-ink-50">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={() => copyText(code, label)}
        aria-label={`Copy: ${label}`}
        className="absolute right-2 top-2 min-h-8 cursor-pointer rounded-md bg-ink-800 px-3 text-xs font-medium text-white hover:bg-ink-700"
      >
        Copy
      </button>
    </div>
  );
}
