/**
 * Privacy and Terms. The wording waits for the owner's review: until the site is built with
 * LEGAL_REVIEWED=yes a line says so, and go-live is held back (deploy/railway/README.md).
 */
const REVIEWED = import.meta.env.VITE_LEGAL_REVIEWED === 'yes';

export default function LegalPage({ title, updated, children }) {
  return (
    <div className="prose-page">
      <h1 className="anim-rise section-title text-4xl sm:text-5xl">{title}</h1>
      <p className="anim-rise-delay-1 mt-3 text-sm text-muted">Last updated: {updated}</p>
      {REVIEWED ? null : (
        <p className="mt-6 border border-line bg-surface p-4 text-sm text-ink-soft">
          Draft, waiting for review. This text may change before launch.
        </p>
      )}
      <div className="legal-prose anim-rise-delay-2 mt-12">{children}</div>
    </div>
  );
}
