import Button from './Button';

/** "We can't load your findings. Nothing is lost." Never an empty list instead. */
export default function LoadError({ what, onRetry }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn-700/30 bg-warn-50 px-4 py-3 text-sm text-ink-800" role="alert">
      <p>
        <strong>We can’t load {what}.</strong> Nothing is lost.
      </p>
      <Button variant="secondary" className="min-h-9" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
