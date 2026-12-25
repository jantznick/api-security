import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { inventoryAPI } from '../api/api';
import { COLLECT_URL } from '../lib/urls';
import Button from './Button';

const REFRESH_MS = 2000;

/** How far the app is with connecting. Asks again by itself until there is a first result. */
export default function ConnectStatus({ serviceId, basePath, onRequest }) {
  const [status, setStatus] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let timer;
    let left = false;
    const ask = async () => {
      try {
        const next = await inventoryAPI.getStatus(serviceId);
        if (left) return;
        setStatus(next);
        setFailed(false);
        if (next.request) onRequest?.();
      } catch {
        if (left) return;
        setFailed(true);
      }
      timer = setTimeout(ask, REFRESH_MS);
    };
    ask();
    return () => {
      left = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, tries]);

  return (
    <div className="rounded-lg border border-signal-600/30 bg-signal-50 p-5 text-sm text-ink-800" role="status" aria-live="polite">
      {failed ? (
        <>
          <p>
            <strong>We can’t load the status right now.</strong> Your app isn’t affected.
          </p>
          <Button variant="secondary" className="mt-3 min-h-9" onClick={() => setTries((n) => n + 1)}>
            Try again
          </Button>
        </>
      ) : status ? (
        <Text status={status} basePath={basePath} />
      ) : (
        <div className="h-5 w-2/3 animate-pulse rounded bg-ink-200/60" />
      )}
    </div>
  );
}

function Waits({ children }) {
  return (
    <p className="flex items-start gap-3">
      <span className="mt-1.5 size-2 shrink-0 animate-pulse rounded-full bg-signal-600" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Text({ status, basePath }) {
  const { state, stuck, request, endpoints, finding } = status;
  if (state === 'waiting' && stuck) {
    return (
      <>
        <p>
          <strong>Nothing yet. Usually it’s one of these:</strong>
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>the key isn’t set where the app runs</li>
          <li>the app wasn’t restarted</li>
          <li>the app can’t reach {new URL(COLLECT_URL).host}</li>
        </ul>
        <p className="mt-2">Your app’s log says which: look for “API Glimpse”.</p>
      </>
    );
  }
  if (state === 'waiting') {
    return (
      <Waits>
        <strong>Waiting for your app.</strong> Start it with the key set. This page updates by itself.
      </Waits>
    );
  }
  if (state === 'connected') {
    return (
      <Waits>
        <strong>Your app is connected.</strong> Now open a page or call one of your endpoints.
      </Waits>
    );
  }
  if (state === 'no_routes') {
    return (
      <p>
        <strong>We see requests, but none reach your routes.</strong> Put the API Glimpse line before your routes.
      </p>
    );
  }

  const name = `${request.method} ${request.pathTemplate}`;
  if (state === 'looking') {
    return (
      <Waits>
        <strong>
          Got it: <span className="break-all font-mono">{name}</span>
          {request.status ? ` answered ${request.status}` : ''}.
        </strong>{' '}
        Looking for problems…
      </Waits>
    );
  }
  if (state === 'finding') {
    return (
      <>
        <p className="break-words">
          <strong>First finding.</strong> {finding.title}.
        </p>
        <ShowMe to={`${basePath}/findings/${finding.id}`}>Show me</ShowMe>
      </>
    );
  }
  return (
    <>
      <p>
        <strong>
          Nothing wrong found in the {endpoints === 1 ? 'one endpoint' : `${endpoints} endpoints`} seen so far.
        </strong>{' '}
        We only know what gets called. Click through your app or run your tests, and check back.
      </p>
      <ShowMe to={`${basePath}/endpoints`}>{endpoints === 1 ? 'See the endpoint' : `See the ${endpoints} endpoints`}</ShowMe>
    </>
  );
}

function ShowMe({ to, children }) {
  return (
    <Link
      to={to}
      className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-ink-900 px-4 py-2 font-medium text-white hover:bg-ink-800"
    >
      {children}
    </Link>
  );
}
