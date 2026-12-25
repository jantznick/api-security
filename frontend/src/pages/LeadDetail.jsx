import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { adminAPI } from '../api/api';
import AppLayout from '../components/AppLayout';
import Button from '../components/Button';
import LoadError from '../components/LoadError';
import PageHeader from '../components/PageHeader';
import { useConfirm } from '../context/ConfirmContext';
import { daySaid, localDay, mailTo, STATUSES } from '../lib/leads';
import { dateWords, dayTimeWords } from '../lib/when';
import useAuthStore from '../store/authStore';

const field = 'w-full rounded-md border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900';
const SOURCES = { marketing: 'pricing page', contact: 'contact page', landing: 'landing page', billing: 'billing page' };

function Box({ title, children }) {
  return (
    <section className="rounded-lg border border-ink-200 bg-white p-5">
      <h2 className="font-display text-base font-bold text-ink-900">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** One person who wrote to us. All of it is text from a stranger: shown as text, never as a link. */
export default function LeadDetail() {
  const { id } = useParams();
  const { user, isLoading } = useAuthStore();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [person, setPerson] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('new');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState('');
  const [on, setOn] = useState('');
  const [note, setNote] = useState('');

  const show = useCallback((p) => {
    setPerson(p);
    setStatus(p.status);
    setReason(p.lostReason || '');
    setStep(p.nextStep || '');
    setOn(p.nextStepOn || '');
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      show((await adminAPI.getLead(id)).person);
    } catch (err) {
      setError(err);
    }
  }, [id, show]);

  useEffect(() => {
    if (user?.isAdmin) load();
  }, [user?.isAdmin, load]);

  if (isLoading) return null;
  if (!user?.isAdmin) return <Navigate to="/projects" replace />;

  /** Runs one change; what is typed stays when it fails. */
  const save = async (action, done) => {
    setBusy(true);
    try {
      await action();
      if (done) toast.success(done);
    } catch (err) {
      toast.error(err.message || 'Could not save');
    } finally {
      setBusy(false);
    }
  };
  const change = (body, done) =>
    save(async () => {
      const { person: p } = await adminAPI.updateLead(id, body);
      // Only what was saved, so a half-typed next step survives a change of status.
      setPerson(p);
    }, done);

  const pickStatus = (next) => {
    setStatus(next);
    if (next !== 'lost') change({ status: next }, 'Status saved');
  };
  const addNote = (e) => {
    e.preventDefault();
    save(async () => {
      const { note: added } = await adminAPI.addLeadNote(id, note);
      setPerson((p) => ({ ...p, notes: [added, ...p.notes] }));
      setNote('');
    });
  };
  const removeNote = async (n) => {
    if (!(await confirm({ title: 'Delete this note?', message: n.text.slice(0, 200), confirmLabel: 'Delete' }))) return;
    save(async () => {
      await adminAPI.deleteLeadNote(id, n.id);
      setPerson((p) => ({ ...p, notes: p.notes.filter((x) => x.id !== n.id) }));
    });
  };
  const remove = async () => {
    const ok = await confirm({
      title: 'Delete everything about this person?',
      message:
        `${person.email}: messages, notes and next step are gone at once and can’t be brought back. Backups lose them within about 30 days.\n\n` +
        `Not deleted: the emails in your mailbox, the line in the company chat${person.account ? ', and their API Glimpse account' : ''}.`,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    save(async () => {
      await adminAPI.deleteLead(id);
      navigate('/admin?tab=leads', { replace: true });
    }, 'Deleted');
  };

  const back = (
    <Link to="/admin?tab=leads" className="text-sm text-ink-500 hover:text-ink-800">
      ← Leads
    </Link>
  );
  if (!person) {
    return (
      <AppLayout>
        {back}
        {error ? (
          error.status === 404 ? (
            <p className="mt-6 text-sm text-ink-600">This person isn’t here. Maybe they were deleted.</p>
          ) : (
            <LoadError what="this person" onRetry={load} />
          )
        ) : (
          <p className="mt-6 text-sm text-ink-500">Loading…</p>
        )}
      </AppLayout>
    );
  }

  const stepChanged = step.trim() !== (person.nextStep || '') || on !== (person.nextStepOn || '');
  const overdue = person.nextStepOn && person.nextStepOn < localDay();

  return (
    <AppLayout>
      <PageHeader
        breadcrumb={back}
        title={<bdi className="break-words">{person.name}</bdi>}
        description={person.company ? <bdi className="break-words">{person.company}</bdi> : null}
        actions={
          <a
            href={mailTo(person.email)}
            className="inline-flex min-h-11 items-center rounded-lg bg-ink-900 px-4 py-2 text-sm font-medium text-white hover:bg-ink-800"
          >
            Write an email
          </a>
        }
      />

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Box title={person.messages.length === 1 ? 'Message' : `${person.messages.length} messages`}>
            <ul className="divide-y divide-ink-100">
              {person.messages.map((m) => (
                <li key={m.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm text-ink-500">
                    {dayTimeWords(m.createdAt)}, from the {SOURCES[m.source] || 'website'}
                    {m.planSlug ? <>, about <bdi>{m.planSlug}</bdi></> : null}
                    {m.name !== person.name ? <>, signed <bdi>{m.name}</bdi></> : null}
                    {m.signedIn ? ', sent from their account' : ''}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-ink-900" dir="auto">
                    {m.message || 'No message, only name and address.'}
                  </p>
                </li>
              ))}
            </ul>
          </Box>

          <Box title="Notes">
            <form onSubmit={addNote}>
              <textarea
                className={field}
                rows={3}
                maxLength={5000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What you talked about, what they need"
                aria-label="New note"
              />
              <Button type="submit" variant="secondary" className="mt-2" disabled={busy || !note.trim()}>
                Add note
              </Button>
            </form>
            {person.notes.length ? (
              <ul className="mt-4 divide-y divide-ink-100 border-t border-ink-100">
                {person.notes.map((n) => (
                  <li key={n.id} className="py-3 last:pb-0">
                    <div className="flex items-baseline justify-between gap-3 text-sm text-ink-500">
                      <span className="min-w-0 break-words">
                        {n.prepared ? 'Prepared by an agent, please check' : n.author}, {dayTimeWords(n.createdAt)}
                      </span>
                      <button type="button" className="shrink-0 hover:text-danger-700" disabled={busy} onClick={() => removeNote(n)}>
                        Delete
                      </button>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-900" dir="auto">{n.text}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Box>
        </div>

        <div className="space-y-6">
          <Box title="Status">
            <select className={field} value={status} disabled={busy} onChange={(e) => pickStatus(e.target.value)} aria-label="Status">
              {STATUSES.map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
            {status === 'lost' ? (
              <form
                className="mt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  change({ status: 'lost', lostReason: reason }, 'Status saved');
                }}
              >
                <input className={field} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Why?" aria-label="Why it was lost" />
                {person.status !== 'lost' || reason !== person.lostReason ? (
                  <Button type="submit" className="mt-2" disabled={busy || !reason.trim()}>Save as lost</Button>
                ) : null}
              </form>
            ) : null}
          </Box>

          <Box title="Next step">
            {overdue ? <p className="mb-2 text-sm font-semibold text-danger-700">Overdue since {daySaid(person.nextStepOn)}</p> : null}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                change({ nextStep: step, nextStepOn: on }, 'Next step saved');
              }}
            >
              <input className={field} value={step} maxLength={300} onChange={(e) => setStep(e.target.value)} placeholder="Call back about the trial" aria-label="Next step" />
              <input className={`${field} mt-2`} type="date" value={on} onChange={(e) => setOn(e.target.value)} aria-label="On which day" />
              <div className="mt-2 flex gap-2">
                {stepChanged ? (
                  <Button type="submit" disabled={busy || Boolean(step.trim()) !== Boolean(on)}>Save</Button>
                ) : null}
                {person.nextStep ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setStep('');
                      setOn('');
                      change({ nextStep: '' }, 'Next step done');
                    }}
                  >
                    Done
                  </Button>
                ) : null}
              </div>
            </form>
          </Box>

          <Box title="About them">
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-ink-500">Email</dt>
                <dd className="break-all text-ink-900"><bdi>{person.email}</bdi></dd>
              </div>
              <div>
                <dt className="text-ink-500">Account</dt>
                <dd className="text-ink-900">
                  {person.account ? `There is one with this address, since ${dateWords(person.account.since)}` : 'None with this address'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-500">First wrote</dt>
                <dd className="text-ink-900">{dateWords(person.createdAt)}</dd>
              </div>
            </dl>
            <p className="mt-4 text-xs text-ink-500">
              Anyone can type any address into the form. It’s theirs for sure once they answer you.
            </p>
            <button type="button" className="mt-4 text-sm font-medium text-danger-700 hover:underline" disabled={busy} onClick={remove}>
              Delete this person
            </button>
          </Box>
        </div>
      </div>
    </AppLayout>
  );
}
