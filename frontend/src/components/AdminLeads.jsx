import { Link } from 'react-router-dom';
import { leadsCsvUrl } from '../api/api';
import { daySaid, STATUSES, statusWords } from '../lib/leads';
import { agoWords } from '../lib/when';

const DUE = {
  overdue: ['Overdue', 'text-danger-700'],
  today: ['Today', 'text-warn-700'],
};

/** Everyone who wrote to us: what is due first, then who is new. */
export default function AdminLeads({ data, loading, status, onStatus }) {
  const people = data?.people || [];
  const total = data?.total ?? 0;

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-ink-900">Leads</h2>
          <p className="mt-0.5 text-sm text-ink-500">
            People who wrote through the contact form. Signing up doesn’t put anyone here.
          </p>
        </div>
        {total ? (
          <a href={leadsCsvUrl()} className="text-sm font-medium text-signal-700 hover:text-signal-800">
            Download CSV
          </a>
        ) : null}
      </div>

      {total ? (
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          {[['', 'All', total], ...STATUSES.map(([id, label]) => [id, label, data.counts[id]])].map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-pressed={status === id}
              onClick={() => onStatus(id)}
              className={`min-h-9 rounded-full border px-3 text-sm ${
                status === id ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white text-ink-700 hover:bg-ink-50'
              }`}
            >
              {label} <span className="tabular-nums opacity-70">{count}</span>
            </button>
          ))}
        </div>
      ) : null}

      {people.length === 0 ? (
        <p className="py-8 text-sm text-ink-500">
          {loading ? 'Loading leads…' : total ? 'Nobody with this status.' : 'Nobody has written yet. You get an email when someone does.'}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-ink-100 border-y border-ink-200">
          {people.map((p) => (
            <li key={p.id}>
              <Link
                to={`/admin/leads/${p.id}`}
                className="grid gap-x-6 gap-y-1 px-1 py-3.5 hover:bg-ink-50 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_minmax(0,1fr)]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-900"><bdi>{p.name}</bdi></p>
                  <p className="truncate text-sm text-ink-500"><bdi>{p.company || p.email}</bdi></p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink-700"><bdi>{p.lastMessage || 'No message'}</bdi></p>
                  <p className="text-sm text-ink-500">
                    {agoWords(p.lastMessageAt)}
                    {p.messageCount > 1 ? `, ${p.messageCount} messages` : ''}
                    {p.planSlug ? <>, asked about <bdi>{p.planSlug}</bdi></> : null}
                  </p>
                </div>
                <div className="min-w-0 text-sm">
                  <p className={p.status === 'new' ? 'font-semibold text-signal-700' : 'text-ink-700'}>{statusWords(p.status)}</p>
                  {p.nextStep ? (
                    <p className="truncate text-ink-500">
                      <span className={p.due ? `font-semibold ${DUE[p.due][1]}` : ''}>
                        {p.due === 'today' ? DUE.today[0] : `${p.due ? `${DUE.overdue[0]}, ` : ''}${daySaid(p.nextStepOn)}`}
                      </span>
                      : {p.nextStep}
                    </p>
                  ) : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
