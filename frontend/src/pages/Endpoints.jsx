import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { inventoryAPI } from '../api/api';
import Button from '../components/Button';
import Card from '../components/Card';
import ConnectStatus from '../components/ConnectStatus';
import EmptyState from '../components/EmptyState';
import GreyRows from '../components/GreyRows';
import LoadError from '../components/LoadError';
import ServiceLayout from '../components/ServiceLayout';
import Severity from '../components/Severity';
import { useLoaded } from '../hooks/useLoaded';
import { limitText, lostText, unmatchedText } from '../lib/notListed';
import { agoWords } from '../lib/when';

const REFRESH_MS = 10_000;

/** Every successful answer went to someone who hadn't signed in, as far as we can tell. */
const noSignIn = (ep) => ep.authModes.length > 0 && ep.authModes.every((mode) => mode === 'none' || mode === 'unsure');
const sensitiveFields = (ep) => ep._count.signals;

const SIGN_INS = {
  none: 'not signed in', bearer: 'bearer', basic: 'basic', cookie: 'cookie', api_key: 'API key', user: 'user', unsure: 'unsure',
};

const filterControlClass =
  'rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-sm text-ink-800 focus:border-signal-600 focus:outline-none focus:ring-2 focus:ring-signal-600/20';

function downloadJson(filename, doc) {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const EXPORTS = [
  ['evidence', 'Evidence pack', (serviceId) => inventoryAPI.exportEvidence(serviceId)],
  ['openapi', 'Export OpenAPI', (serviceId) => inventoryAPI.exportOpenApi(serviceId)],
];

export default function Endpoints() {
  const { projectId, serviceId } = useParams();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const ask = useCallback(() => inventoryAPI.listEndpoints(serviceId), [serviceId]);
  const { data, error, load } = useLoaded(ask, REFRESH_MS);
  const [method, setMethod] = useState('all');
  const [only, setOnly] = useState({ findings: false, sensitive: false, noSignIn: false });
  const [exporting, setExporting] = useState(null);

  const endpoints = useMemo(() => data?.endpoints ?? [], [data]);
  const methods = [...new Set(endpoints.map((ep) => ep.method))].sort();
  const filtered = method !== 'all' || Object.values(only).some(Boolean);
  const shown = endpoints.filter(
    (ep) =>
      (method === 'all' || ep.method === method) &&
      (!only.findings || ep.findings.length > 0) &&
      (!only.sensitive || sensitiveFields(ep) > 0) &&
      (!only.noSignIn || noSignIn(ep)),
  );
  const clearFilters = () => {
    setMethod('all');
    setOnly({ findings: false, sensitive: false, noSignIn: false });
  };

  const download = async (kind, get) => {
    setExporting(kind);
    try {
      const doc = await get(serviceId);
      const name = String(doc.service?.name || doc.info?.title || 'api').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
      const day = kind === 'evidence' ? `-${String(doc.generatedAt).slice(0, 10)}` : '';
      downloadJson(`${name || 'api'}-${kind}${day}.json`, doc);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(null);
    }
  };

  const check = (name, label) => (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-ink-700">
      <input type="checkbox" className="size-4 accent-ink-900" checked={only[name]} onChange={(e) => setOnly({ ...only, [name]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <ServiceLayout
      actions={
        <>
          <Link to={`/projects/${projectId}/topology`}>
            <Button variant="secondary" className="min-h-9">Who calls what</Button>
          </Link>
          {EXPORTS.map(([kind, label, get]) => (
            <Button key={kind} variant="secondary" className="min-h-9" disabled={!endpoints.length || exporting !== null} onClick={() => download(kind, get)}>
              {exporting === kind ? 'Exporting…' : label}
            </Button>
          ))}
        </>
      }
    >
      <h1 className="sr-only">Endpoints</h1>
      {error ? <LoadError what="your endpoints" onRetry={load} /> : null}
      {!data && !error ? <GreyRows rows={5} /> : null}
      {data && !endpoints.length ? (
        <div className="mt-6 max-w-xl">
          <ConnectStatus serviceId={serviceId} basePath={basePath} />
        </div>
      ) : null}

      {data?.limit && endpoints.length >= data.limit * 0.8 ? (
        <p className="mt-6 rounded-lg border border-warn-700/30 bg-warn-50 px-4 py-3 text-sm text-ink-800" role="status">
          {limitText(endpoints.length, data.limit, data.unchecked)}{' '}
          <Link to="/billing" className="font-medium text-signal-700 hover:text-signal-800">
            See the plans
          </Link>
        </p>
      ) : null}

      {endpoints.length ? (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <label className="flex items-center gap-2 text-ink-700">
              Method
              <select className={filterControlClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="all">All</option>
                {methods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            {check('findings', 'Has findings')}
            {check('sensitive', 'Has sensitive fields')}
            {check('noSignIn', 'No auth observed')}
            <p className="ml-auto text-ink-500">
              {filtered ? `${shown.length} of ${endpoints.length}` : `${endpoints.length} endpoints`}
            </p>
          </div>
          {shown.length ? (
            <EndpointTable endpoints={shown} basePath={basePath} />
          ) : (
            <Card className="mt-3">
              <EmptyState
                title="No endpoints match"
                action={
                  <Button variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              />
            </Card>
          )}
        </>
      ) : null}
      {data?.unmatched > 0 ? <p className="mt-4 text-sm italic text-ink-500">{unmatchedText(data.unmatched)}</p> : null}
      {data?.lost > 0 ? <p className="mt-2 text-sm text-ink-700">{lostText(data.lost)}</p> : null}
    </ServiceLayout>
  );
}

/** The endpoint's name is already in the row. */
const shortTitle = (title, name) => (title.startsWith(name) ? title.slice(name.length) : title);

function EndpointTable({ endpoints, basePath }) {
  const cell = 'px-4 py-3 align-top';
  return (
    <Card className="mt-3 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-ink-200 bg-ink-50 text-ink-700">
          <tr>
            <th className="px-4 py-3 font-medium">Endpoint</th>
            <th className="px-4 py-3 font-medium">Calls</th>
            <th className="px-4 py-3 font-medium">Answers went to</th>
            <th className="whitespace-nowrap px-4 py-3 font-medium">Sensitive fields</th>
            <th className="whitespace-nowrap px-4 py-3 font-medium">Last call</th>
          </tr>
        </thead>
        <tbody>
          {endpoints.map((ep) => (
            <tr key={ep.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/80">
              <td className={`${cell} min-w-64`}>
                <Link to={`${basePath}/endpoints/${ep.id}`} className="break-words font-mono text-ink-900 hover:underline">
                  <span className="font-semibold">{ep.method}</span> {ep.pathTemplate}
                </Link>
                {ep.findings.map((finding) => (
                  <Link key={finding.id} to={`${basePath}/findings/${finding.id}`} className="mt-1.5 flex items-baseline gap-2 text-ink-700 hover:underline">
                    <Severity value={finding.severity} />
                    <span>{shortTitle(finding.title, `${ep.method} ${ep.pathTemplate} `)}</span>
                  </Link>
                ))}
              </td>
              <td className={`${cell} text-ink-700`}>{ep.hitCount.toLocaleString('en-US')}</td>
              <td className={`${cell} text-ink-700`}>{ep.authModes.map((mode) => SIGN_INS[mode] ?? mode).join(', ') || 'nobody yet'}</td>
              <td className={`${cell} text-ink-700`}>{sensitiveFields(ep)}</td>
              <td className={`${cell} whitespace-nowrap text-ink-600`}>{agoWords(ep.lastSeenAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
