import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { inventoryAPI } from '../api/api';
import Button from '../components/Button';
import Card from '../components/Card';
import CodeBlock from '../components/CodeBlock';
import FindingText from '../components/FindingText';
import FormField, { inputClassName } from '../components/FormField';
import GreyRows from '../components/GreyRows';
import LoadError from '../components/LoadError';
import ServiceLayout from '../components/ServiceLayout';
import Severity from '../components/Severity';
import StackTabs from '../components/StackTabs';
import { useLoaded } from '../hooks/useLoaded';
import { notCalledText, stillText } from '../lib/findingText';
import { dateWords, timeWords } from '../lib/when';

const REFRESH_MS = 10_000;
const THANKS = 'Thanks. We count these to improve the check. Your note stays in your account.';

export default function FindingDetail() {
  const { projectId, serviceId, findingId } = useParams();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const ask = useCallback(() => inventoryAPI.getFinding(serviceId, findingId), [serviceId, findingId]);
  const { data, error, load, setData } = useLoaded(ask, REFRESH_MS);
  const [saving, setSaving] = useState(false);

  const change = async (body) => {
    setSaving(true);
    try {
      setData(await inventoryAPI.setFindingStatus(serviceId, findingId, body));
      return true;
    } catch (err) {
      toast.error(err.message);
      load();
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <ServiceLayout>
      <p className="mt-5 text-sm">
        <Link to={basePath} className="font-medium text-signal-700 hover:text-signal-800">
          ← All findings
        </Link>
      </p>
      {error?.status === 404 ? (
        <Card className="mt-6 p-6 text-sm text-ink-700">
          <strong>This finding isn’t here.</strong> Its endpoint may have been removed.
        </Card>
      ) : (
        <>
          {error ? <LoadError what="this finding" onRetry={load} /> : null}
          {data ? (
            <Loaded key={findingId} finding={data.finding} canManage={data.canManage} basePath={basePath} change={change} saving={saving} />
          ) : error ? null : (
            <GreyRows />
          )}
        </>
      )}
    </ServiceLayout>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="font-display text-lg font-semibold text-ink-900">{title}</h2>
      <div className="mt-2 text-sm leading-relaxed text-ink-700">{children}</div>
    </section>
  );
}

function Loaded({ finding, canManage, basePath, change, saving }) {
  const [accepting, setAccepting] = useState(false);
  const isOpen = finding.status === 'open' || finding.status === 'checking';

  return (
    <article className="mt-3 max-w-3xl">
      <div className="flex flex-wrap items-center gap-2">
        <Severity value={finding.severity} />
        <Status finding={finding} />
      </div>
      <h1 className="mt-2 break-words font-display text-xl font-bold leading-snug tracking-tight text-ink-900 sm:text-2xl">
        {finding.title}
      </h1>
      <p className="mt-2 text-ink-700">
        <FindingText>{finding.why}</FindingText>
      </p>

      <Card className="mt-6 space-y-6 p-5 sm:p-6">
        <Section title="Proof">
          <p>
            <FindingText>{finding.proof}</FindingText>
          </p>
          <p className="mt-2 text-ink-500">
            First seen {timeWords(finding.firstSeenAt)}. Last seen {timeWords(finding.lastSeenAt)}.
            {finding.timesOpened > 1 ? ' It was fixed before and came back.' : ''}{' '}
            <Link to={`${basePath}/endpoints/${finding.endpointId}`} className="font-medium text-signal-700 hover:text-signal-800">
              See the endpoint
            </Link>
          </p>
        </Section>
        {isOpen ? (
          <>
            <Fix finding={finding} />
            <Next finding={finding} />
          </>
        ) : null}
        {finding.status === 'accepted' ? <Accepted finding={finding} /> : null}

        {canManage && accepting ? (
          <AcceptForm
            reasons={finding.reasons}
            saving={saving}
            onCancel={() => setAccepting(false)}
            onAccept={async (body) => {
              if (await change({ status: 'accepted', ...body })) setAccepting(false);
            }}
          />
        ) : canManage && finding.status !== 'fixed' ? (
          <div className="flex flex-wrap gap-3 border-t border-ink-100 pt-5">
            {finding.status === 'open' ? (
              <Button disabled={saving} onClick={() => change({ status: 'checking' })}>
                I fixed this
              </Button>
            ) : null}
            {isOpen ? (
              <Button variant="secondary" disabled={saving} onClick={() => setAccepting(true)}>
                Accept
              </Button>
            ) : null}
            {finding.status === 'open' ? null : (
              <Button variant="secondary" disabled={saving} onClick={() => change({ status: 'open' })}>
                {finding.status === 'checking' ? 'It isn’t fixed yet' : 'Open it again'}
              </Button>
            )}
          </div>
        ) : null}
      </Card>

      <History changes={finding.changes} />
    </article>
  );
}

function Status({ finding }) {
  const text = {
    open: finding.timesOpened > 1 ? 'Open again' : 'Open',
    checking: 'Checking',
    fixed: `Fixed ${dateWords(finding.fixedAt ?? Date.now())}`,
    accepted: 'Accepted',
  }[finding.status];
  const tone = ['fixed', 'checking'].includes(finding.status) ? 'bg-signal-50 text-signal-800' : 'bg-ink-100 text-ink-700';
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${tone}`}>{text}</span>;
}

function Fix({ finding }) {
  const [stack, setStack] = useState(finding.framework || 'express');
  const shown = finding.code?.[stack];
  return (
    <Section title="How to fix it">
      <p>{finding.fix}</p>
      {finding.code ? (
        <div className="mt-4">
          <StackTabs value={stack} onChange={setStack} />
          {shown.text ? <p className="mt-3">{shown.text}</p> : null}
          {shown.code ? <CodeBlock code={shown.code} label="Fix" /> : null}
        </div>
      ) : null}
    </Section>
  );
}

/** What happens with it now: waiting for proof, seen again, or no traffic to tell from. */
function Next({ finding }) {
  const quiet = notCalledText(finding);
  const seenAgain = finding.status === 'open' && finding.badSinceMark > 0;
  if (!quiet && !seenAgain && finding.status !== 'checking') {
    return <p className="text-sm text-ink-500">It closes by itself {finding.closes}.</p>;
  }
  return (
    <div className="rounded-lg border border-signal-600/30 bg-signal-50 p-4 text-sm text-ink-800" role="status">
      {seenAgain ? <p className="font-semibold">{stillText(finding.badSinceMark)}</p> : null}
      {finding.status === 'checking' ? (
        <p>
          <strong>Checking.</strong> It closes by itself {finding.closes}.
        </p>
      ) : null}
      {quiet ? <p className="mt-1">{quiet}</p> : null}
      {finding.tryIt ? (
        <>
          <p className="mt-2">Call it without signing in. You should get 401:</p>
          <CodeBlock code={finding.tryIt} label="Command" />
        </>
      ) : null}
    </div>
  );
}

function Accepted({ finding }) {
  return (
    <Section title="Accepted">
      <p>
        {finding.acceptReason}
        {finding.acceptUntil ? `, until ${dateWords(finding.acceptUntil)}` : ''}.
      </p>
      {finding.acceptNote ? <p className="mt-1 whitespace-pre-wrap break-words text-ink-600">“{finding.acceptNote}”</p> : null}
      {finding.acceptReason === 'This finding is wrong' ? <p className="mt-2">{THANKS}</p> : null}
      <p className="mt-2 text-ink-500">It opens again when a new kind of field is given out, or when the end date passes.</p>
    </Section>
  );
}

/** Tomorrow, as the date field wants it. */
function tomorrow() {
  const at = new Date();
  at.setDate(at.getDate() + 1);
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function AcceptForm({ reasons, saving, onAccept, onCancel }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [until, setUntil] = useState('');
  const submit = (event) => {
    event.preventDefault();
    // The end of that day, where you are.
    onAccept({ reason, note, until: until ? new Date(`${until}T23:59:59`).toISOString() : null });
  };
  return (
    <form onSubmit={submit} className="space-y-4 border-t border-ink-100 pt-5">
      <fieldset>
        <legend className="text-sm font-medium text-ink-900">Why is this fine?</legend>
        <div className="mt-2 space-y-1">
          {reasons.map(({ value, label }) => (
            <label key={value} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm text-ink-800">
              <input type="radio" name="reason" value={value} required checked={reason === value} onChange={() => setReason(value)} className="size-4 accent-ink-900" />
              {label}
            </label>
          ))}
        </div>
        {reason === 'wrong' ? <p className="mt-2 text-sm text-ink-600">{THANKS}</p> : null}
      </fieldset>
      <FormField id="accept-note" label="Note (optional)">
        <textarea id="accept-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputClassName} />
      </FormField>
      <FormField id="accept-until" label="End date (optional)">
        <input id="accept-until" type="date" min={tomorrow()} value={until} onChange={(e) => setUntil(e.target.value)} className={`${inputClassName} sm:max-w-48`} />
      </FormField>
      <div className="flex gap-3">
        <Button type="submit" disabled={saving || !reason}>
          Accept
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function changeText({ from, to, by, reason }) {
  if (by) {
    if (to === 'checking') return `${by} said it’s fixed`;
    if (to === 'accepted') return `${by} accepted it: ${reason}`;
    return `${by} opened it again`;
  }
  if (!from) return 'Found';
  if (to === 'fixed') return 'Proven fixed';
  if (from === 'accepted') return 'Opened again: something new was given out, or the end date passed';
  return from === 'checking' ? 'Seen again' : 'Came back';
}

function History({ changes }) {
  if (!changes.length) return null;
  return (
    <section className="mt-6">
      <h2 className="text-sm font-semibold text-ink-900">What happened</h2>
      <ul className="mt-2 space-y-1.5 text-sm text-ink-600">
        {changes.map((change) => (
          <li key={`${change.at}${change.to}`} className="flex flex-wrap gap-x-3 break-words">
            <span className="shrink-0 text-ink-500">{timeWords(change.at)}</span>
            <span>{changeText(change)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
