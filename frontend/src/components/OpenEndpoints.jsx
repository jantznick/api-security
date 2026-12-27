import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { inventoryAPI } from '../api/api';
import { openTitle } from '../lib/openText';
import { seenText } from '../lib/findingText';

/** Every endpoint that answers without sign-in and has no finding. No color and no alert: it is a question, not a warning. */
export default function OpenEndpoints({ list, hasFindings, canManage, serviceId, basePath, onChange }) {
  const [saving, setSaving] = useState(null);
  const [showPublic, setShowPublic] = useState(false);
  const asked = list.filter((one) => !one.isPublic);
  const known = list.filter((one) => one.isPublic);

  const mark = async (endpoint, isPublic) => {
    setSaving(endpoint.id);
    try {
      onChange((await inventoryAPI.setPublic(serviceId, endpoint.id, isPublic)).openEndpoints);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(null);
    }
  };

  const rows = (endpoints) => (
    <ul className="mt-3 divide-y divide-ink-100 rounded-lg border border-ink-200 bg-white">
      {endpoints.map((one) => (
        <li key={one.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
          <span className="min-w-0">
            <Link to={`${basePath}/endpoints/${one.id}`} className="break-all font-mono text-ink-900 hover:underline">
              {one.method} {one.pathTemplate}
            </Link>
            {one.isNew ? <span className="ml-2 rounded bg-signal-50 px-1.5 py-0.5 text-xs font-medium text-signal-800">New</span> : null}
            <span className="block text-ink-500">
              {seenText({ times: one.times, lastSeenAt: one.lastAt })}
              {one.isSignIn ? '. Looks like a sign-in page' : ''}
            </span>
          </span>
          {canManage ? (
            <button
              type="button"
              disabled={saving === one.id}
              onClick={() => mark(one, !one.isPublic)}
              aria-label={`${one.isPublic ? 'Ask again about' : 'Meant to be public:'} ${one.method} ${one.pathTemplate}`}
              className="min-h-9 cursor-pointer rounded-md px-2 text-sm font-medium text-signal-700 hover:text-signal-800 disabled:opacity-50"
            >
              {one.isPublic ? 'Ask again' : 'Meant to be public'}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <section className="mt-10" aria-labelledby="open-endpoints">
      <h2 id="open-endpoints" className="font-display text-lg font-semibold text-ink-900">
        Open without sign-in
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-ink-700">
        <strong>{openTitle(asked.length, list.length, hasFindings)}</strong>
        {asked.length ? ' We didn’t recognize anything sensitive in them, but we only know some kinds of data. Is each one meant to be public?' : ''}
      </p>
      {asked.length ? rows(asked) : null}
      {known.length ? (
        <>
          <button type="button" aria-expanded={showPublic} onClick={() => setShowPublic(!showPublic)} className="mt-3 min-h-9 cursor-pointer text-sm font-medium text-signal-700 hover:text-signal-800">
            {showPublic ? 'Hide' : 'Show'} {known.length} meant to be public
          </button>
          {showPublic ? rows(known) : null}
        </>
      ) : null}
    </section>
  );
}
