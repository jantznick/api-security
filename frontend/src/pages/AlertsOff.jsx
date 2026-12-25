import { useEffect, useRef, useState } from 'react';
import { alertsAPI } from '../api/api';
import Button from '../components/Button';
import { APP_NAME } from '../lib/brand';

/** From the link in an alert email, without signing in. The token is after the #, so no server logs it. */
export default function AlertsOff() {
  const [state, setState] = useState({});
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const change = async (on) => {
    setBusy(true);
    try {
      setState(await alertsAPI.byLink(window.location.hash.slice(1), on));
    } catch (err) {
      setState({ error: err.status === 404 ? err.message : 'That didn’t work. Please try again.', again: err.status !== 404 });
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    change(false);
  }, []);

  const { service, on, error, again } = state;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4 text-center">
      <p className="font-display text-lg font-bold text-ink-900">{APP_NAME}</p>
      <div role="status" className="mt-6 max-w-md">
        {error ? <p className="text-ink-800">{error}</p> : null}
        {service ? (
          <>
            <h1 className="break-words font-display text-2xl font-bold text-ink-900">
              {on ? `Alerts for ${service} are on again` : `No more alert emails about ${service}`}
            </h1>
            <p className="mt-3 text-ink-600">
              {on
                ? 'You hear from us when something new is open.'
                : 'New findings are still on its page. Your other services and other people’s emails stay as they are.'}
            </p>
          </>
        ) : error ? null : <p className="text-ink-600">One moment…</p>}
      </div>
      {service || again ? (
        <Button variant="secondary" className="mt-6" disabled={busy} onClick={() => change(again ? false : !on)}>
          {again ? 'Try again' : on ? 'Stop them' : 'Switch them on again'}
        </Button>
      ) : null}
    </main>
  );
}
