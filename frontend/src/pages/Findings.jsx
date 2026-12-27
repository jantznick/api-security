import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { inventoryAPI } from '../api/api';
import Card from '../components/Card';
import ConnectStatus from '../components/ConnectStatus';
import GreyRows from '../components/GreyRows';
import LoadError from '../components/LoadError';
import OpenEndpoints from '../components/OpenEndpoints';
import ServiceLayout from '../components/ServiceLayout';
import Severity from '../components/Severity';
import { useLoaded } from '../hooks/useLoaded';
import { seenText } from '../lib/findingText';
import { limitText, lostText, unreadText, unmatchedText } from '../lib/notListed';
import { agoWords, dateWords, dayTimeWords } from '../lib/when';

const DAY = 24 * 60 * 60 * 1000;
const REFRESH_MS = 10_000;
const LISTS = [
  ['open', 'Open', (f) => f.status === 'open' || f.status === 'checking'],
  ['fixed', 'Fixed', (f) => f.status === 'fixed'],
  ['accepted', 'Accepted', (f) => f.status === 'accepted'],
];

export default function Findings() {
  const { projectId, serviceId } = useParams();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const ask = useCallback(() => inventoryAPI.listFindings(serviceId), [serviceId]);
  const { data, error, load, setData } = useLoaded(ask, REFRESH_MS);

  return (
    <ServiceLayout>
      <h1 className="sr-only">Findings</h1>
      {error ? <LoadError what="your findings" onRetry={load} /> : null}
      {data ? <Loaded data={data} setData={setData} serviceId={serviceId} basePath={basePath} /> : error ? null : <GreyRows />}
    </ServiceLayout>
  );
}

function Loaded({ data, setData, serviceId, basePath }) {
  const [listName, setListName] = useState('open');
  const { findings, endpoints, open, limit, unchecked, unmatched, lost, answers, lastRequestAt, checks } = data;

  if (!endpoints && !findings.length) {
    return (
      <div className="mt-6 max-w-xl">
        <ConnectStatus serviceId={serviceId} basePath={basePath} />
        <p className="mt-3 text-sm">
          <Link to={`${basePath}/connect`} className="font-medium text-signal-700 hover:text-signal-800">
            Show the steps to connect your app
          </Link>
        </p>
      </div>
    );
  }

  const [, , inThisList] = LISTS.find(([name]) => name === listName);
  const shown = findings.filter(inThisList);

  return (
    <>
      {lastRequestAt && Date.now() - new Date(lastRequestAt) > DAY ? (
        <Banner>
          <strong>Nothing received since {dayTimeWords(lastRequestAt)}.</strong> Findings below may be out of date.
        </Banner>
      ) : null}
      {(data.alertNotes || []).map((note) => (
        <Banner key={note}>
          {note}{' '}
          <Link to={`${basePath}/settings#alerts`} className="font-medium text-signal-700 hover:text-signal-800">
            Alert settings
          </Link>
        </Banner>
      ))}
      {limit && endpoints >= limit ? (
        <Banner>
          <strong>{limitText(endpoints, limit, unchecked)}</strong>{' '}
          <Link to="/billing" className="font-medium text-signal-700 hover:text-signal-800">
            See the plans
          </Link>
        </Banner>
      ) : null}

      {findings.length ? (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="font-semibold text-ink-900">
              <span className={open.high ? 'text-danger-700' : ''}>{open.high} high</span> ·{' '}
              <span className={open.medium ? 'text-warn-700' : ''}>{open.medium} medium</span> · {open.low} low
            </p>
            <div className="flex gap-1" role="group" aria-label="Which findings">
              {LISTS.map(([name, label, test]) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={listName === name}
                  onClick={() => setListName(name)}
                  className={`min-h-9 cursor-pointer rounded-md px-3 text-sm font-medium ${
                    listName === name ? 'bg-ink-900 text-white' : 'text-ink-700 hover:bg-ink-100'
                  }`}
                >
                  {label} {findings.filter(test).length}
                </button>
              ))}
            </div>
          </div>
          {shown.length ? (
            <ul className="mt-3 divide-y divide-ink-100 overflow-hidden rounded-lg border border-ink-200 bg-white">
              {shown.map((finding) => (
                <Row key={finding.id} finding={finding} to={`${basePath}/findings/${finding.id}`} />
              ))}
            </ul>
          ) : (
            <Card className="mt-3 px-4 py-8 text-center text-sm text-ink-700">
              {listName === 'open' ? (
                <>
                  <strong>No open findings.</strong> {data.fixed} fixed, {data.accepted} accepted.
                </>
              ) : (
                `Nothing ${listName} yet.`
              )}
            </Card>
          )}
        </>
      ) : (
        <Card className="mt-6 p-5 text-sm text-ink-700 sm:p-6">
          <p>
            <strong className="text-ink-900">No findings.</strong> We checked{' '}
            <Link to={`${basePath}/endpoints`} className="font-medium text-signal-700 hover:text-signal-800">
              {endpoints === 1 ? '1 endpoint' : `${endpoints} endpoints`}
            </Link>{' '}
            for {checks.length} problems:
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
          <p className="mt-3">
            That is not the same as safe. We know only some kinds of data, and we can’t see endpoints nobody has called,
            whether one customer can read another’s data, or attacks.
            {data.openEndpoints.some((one) => !one.isPublic && !one.isSignIn) ? ' Go through the list below, too: is each of these meant to be open?' : ''}
          </p>
        </Card>
      )}

      {endpoints ? (
        <OpenEndpoints
          list={data.openEndpoints}
          hasFindings={findings.some((f) => f.status !== 'fixed')}
          canManage={data.canManage}
          serviceId={serviceId}
          basePath={basePath}
          onChange={(openEndpoints) => setData({ ...data, openEndpoints })}
        />
      ) : null}

      {unmatched > 0 ? <p className="mt-4 text-sm italic text-ink-500">{unmatchedText(unmatched)}</p> : null}
      {unreadText(answers) ? <p className="mt-2 text-sm text-ink-700">{unreadText(answers)}</p> : null}
      {lost > 0 ? <p className="mt-2 text-sm text-ink-700">{lostText(lost)}</p> : null}
    </>
  );
}

function Banner({ children }) {
  return (
    <p className="mt-6 rounded-lg border border-warn-700/30 bg-warn-50 px-4 py-3 text-sm text-ink-800" role="status">
      {children}
    </p>
  );
}

function detail(finding) {
  if (finding.status === 'fixed') return `Fixed ${agoWords(finding.fixedAt)}`;
  if (finding.status === 'accepted') {
    return `${finding.acceptReason}${finding.acceptUntil ? `, until ${dateWords(finding.acceptUntil)}` : ''}`;
  }
  return seenText(finding);
}

function Row({ finding, to }) {
  return (
    <li>
      <Link to={to} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 px-4 py-3.5 text-sm hover:bg-ink-50 md:grid-cols-[4.5rem_minmax(0,1fr)_15rem]">
        <span>
          <Severity value={finding.severity} />
        </span>
        <span className="break-words font-medium text-ink-900">
          {finding.title}
          {finding.status === 'checking' ? (
            <span className="ml-2 whitespace-nowrap rounded bg-signal-50 px-1.5 py-0.5 text-xs font-medium text-signal-800">Checking</span>
          ) : null}
        </span>
        <span className="col-start-2 text-ink-500 md:col-start-3 md:text-right">{detail(finding)}</span>
      </Link>
    </li>
  );
}
