import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { alertsAPI } from '../api/api';
import { useLoaded } from '../hooks/useLoaded';
import Button from './Button';
import Card from './Card';
import ConfirmAddress from './ConfirmAddress';
import FormField, { inputClassName } from './FormField';
import LoadError from './LoadError';

/** Who hears about a new high finding: email per person, and one Slack channel. */
export default function AlertSettings({ serviceId }) {
  const { hash } = useLocation();
  const ask = useCallback(async () => (await alertsAPI.get(serviceId)).alerts, [serviceId]);
  const { data, error, load, setData } = useLoaded(ask);
  const [busy, setBusy] = useState(false);
  const loaded = Boolean(data);

  // The link in the emails ends in #alerts; the card is not there yet when the page opens.
  useEffect(() => {
    if (loaded && hash === '#alerts') document.getElementById('alerts')?.scrollIntoView();
  }, [loaded, hash]);

  /** Runs one change and shows the settings as they are then. */
  const run = async (action, done) => {
    setBusy(true);
    try {
      const result = await action();
      setData(result.alerts);
      if (done) toast.success(done);
      return result;
    } catch (err) {
      toast.error(err.message || 'Could not save');
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-8 p-6" id="alerts">
      <h2 className="font-display text-lg font-semibold text-ink-900">Alerts</h2>
      <p className="mt-1 text-sm text-ink-500">
        A message when a new high finding opens, or one that was fixed comes back. Several at once make one message, at
        most one an hour and three a day. It says which endpoint and what kind of data, never the data itself.
      </p>
      {error && !data ? <LoadError what="the alerts" onRetry={load} /> : null}
      {data ? (
        <>
          <Email email={data.email} canManage={data.canManage} busy={busy} run={run} serviceId={serviceId} reload={load} />
          <Slack slack={data.slack} canManage={data.canManage} busy={busy} run={run} serviceId={serviceId} />
        </>
      ) : null}
    </Card>
  );
}

function Note({ children }) {
  return children ? (
    <p role="status" className="mt-3 rounded-lg border border-warn-700/30 bg-warn-50 px-4 py-3 text-sm text-ink-800">
      {children}
    </p>
  ) : null;
}

function Email({ email, canManage, busy, run, serviceId, reload }) {
  const mine = email.people.find((p) => p.me);
  const shown = canManage ? email.people : email.people.filter((p) => p.me);
  if (!email.possible) {
    return (
      <Section title="Email">
        <p className="mt-1 text-sm text-ink-500">This copy of API Glimpse can’t send email.</p>
      </Section>
    );
  }
  return (
    <Section title="Email">
      <Note>{mine?.note}</Note>
      {mine?.on && !mine.confirmed ? <ConfirmAddress email={mine.email} onConfirmed={reload} /> : null}
      <ul className="mt-2 space-y-1">
        {shown.map((person) => {
          const theirChoice = !person.me && person.stopped;
          return (
            <li key={person.userId}>
              <label className="flex min-h-9 items-start gap-2 py-1 text-sm text-ink-800">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={person.on}
                  disabled={busy || theirChoice}
                  onChange={(e) => run(() => alertsAPI.setEmail(serviceId, person.userId, e.target.checked))}
                />
                <span className="min-w-0 break-words">
                  {person.me ? `Me, ${person.email}` : person.name}
                  {theirChoice ? <span className="text-ink-500">, switched them off themselves</span> : null}
                  {!person.me && person.on && !person.confirmed ? (
                    <span className="text-ink-500">, starts when they confirm their address</span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {canManage ? <p className="mt-1 text-xs text-ink-500">Only people in the team can get them. Every email has a link to stop.</p> : null}
    </Section>
  );
}

function Slack({ slack, canManage, busy, run, serviceId }) {
  const [address, setAddress] = useState('');
  const [changing, setChanging] = useState(false);
  const [result, setResult] = useState(null);
  const { saved, inPlan } = slack;

  const save = async (event) => {
    event.preventDefault();
    setResult(null);
    if (await run(() => alertsAPI.setSlack(serviceId, { address }), 'Saved')) {
      setAddress('');
      setChanging(false);
    }
  };
  const test = async () => {
    setResult(null);
    const answer = await run(() => alertsAPI.testSlack(serviceId));
    if (answer) setResult(answer);
  };

  if (!canManage) {
    return (
      <Section title="Slack">
        <Note>{inPlan ? saved?.note : null}</Note>
        <p className="mt-1 text-sm text-ink-500">{saved?.on && inPlan ? 'On.' : 'Off.'} People who manage this service can change it.</p>
      </Section>
    );
  }
  if (!inPlan) {
    return (
      <Section title="Slack">
        <p className="mt-1 text-sm text-ink-600">
          {saved ? 'Your plan no longer has alerts in Slack, so nothing is sent there. ' : 'Not in your plan. '}
          <Link to="/billing" className="font-medium text-signal-700 hover:text-signal-800">See the plans</Link>
        </p>
        {saved ? (
          <Button variant="secondary" className="mt-3" disabled={busy} onClick={() => run(() => alertsAPI.removeSlack(serviceId), 'Removed')}>
            Remove the address
          </Button>
        ) : null}
      </Section>
    );
  }
  return (
    <Section title="Slack">
      {result ? null : <Note>{saved?.note}</Note>}
      {saved && !changing ? (
        <>
          <p className="mt-1 text-sm text-ink-600">
            {saved.on ? 'On' : 'Off'}, to the address that ends in <code className="font-mono text-ink-900">{saved.hint}</code>.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy} onClick={test}>Send a test</Button>
            <Button variant="secondary" disabled={busy} onClick={() => run(() => alertsAPI.setSlack(serviceId, { on: !saved.on }))}>
              {saved.on ? 'Switch off' : 'Switch on'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setChanging(true)}>Change the address</Button>
            <Button variant="secondary" disabled={busy} onClick={() => run(() => alertsAPI.removeSlack(serviceId), 'Removed')}>Remove</Button>
          </div>
          {result ? (
            <p role="status" className={`mt-3 text-sm font-medium ${result.ok ? 'text-signal-800' : 'text-danger-700'}`}>{result.message}</p>
          ) : null}
        </>
      ) : (
        <form onSubmit={save} className="mt-2">
          <FormField
            id="slack-address"
            label="Paste an incoming webhook address from Slack"
            hint="In Slack: Apps, Incoming Webhooks, pick a channel. The address is like a password: we store it encrypted and never show it again."
          >
            <input
              id="slack-address"
              type="password"
              autoComplete="off"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className={inputClassName}
              placeholder="https://hooks.slack.com/services/…"
            />
          </FormField>
          <div className="mt-3 flex gap-2">
            <Button type="submit" disabled={busy || !address.trim()}>Save</Button>
            {changing ? <Button variant="secondary" onClick={() => setChanging(false)}>Cancel</Button> : null}
          </div>
        </form>
      )}
    </Section>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-5 border-t border-ink-100 pt-5">
      <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
      {children}
    </section>
  );
}
