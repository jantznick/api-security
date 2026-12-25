import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { projectsAPI } from '../api/api';
import AppLayout from '../components/AppLayout';
import Button from '../components/Button';
import Card from '../components/Card';
import EmptyState from '../components/EmptyState';
import FormField, { inputClassName } from '../components/FormField';
import PageHeader from '../components/PageHeader';
import TopologyMap from '../components/TopologyMap';
import { useSyncActiveOrg } from '../hooks/useActiveOrg';
import {
  ACME_DEMO_PROJECT_ID,
  ACME_DEMO_STOREFRONT_URL,
  ACME_DEMO_WEB_URL,
} from '../lib/urls';

const STATUS_ORDER = ['missing', 'shadow', 'matched', 'stale'];
const STATUS_LABEL = {
  missing: 'Documented, not seen',
  shadow: 'Seen, not documented',
  matched: 'As documented',
  stale: 'Stale',
};

function statusBadgeClass(status) {
  if (status === 'missing') return 'bg-danger-50 text-danger-700';
  if (status === 'shadow') return 'bg-warn-50 text-warn-700';
  if (status === 'matched') return 'bg-signal-50 text-signal-800';
  return 'bg-ink-100 text-ink-700';
}

function validateBaselineShape(doc) {
  if (!doc || typeof doc !== 'object') return 'Baseline must be a JSON object';
  if (doc.version !== 1) return 'version must be 1';
  if (!Array.isArray(doc.nodes) || doc.nodes.length === 0) return 'nodes must be a non-empty array';
  if (!Array.isArray(doc.edges)) return 'edges must be an array';
  const nodeIds = new Set();
  for (const node of doc.nodes) {
    if (!node?.id || typeof node.id !== 'string') return 'each node needs a string id';
    nodeIds.add(node.id);
  }
  for (const edge of doc.edges) {
    if (!edge?.from || !edge?.to) return 'each edge needs from and to';
    if (!nodeIds.has(edge.from)) return `edge from unknown node: ${edge.from}`;
    if (!nodeIds.has(edge.to)) return `edge to unknown node: ${edge.to}`;
  }
  if (doc.externalCallers != null) {
    if (!Array.isArray(doc.externalCallers)) return 'externalCallers must be an array';
    for (const caller of doc.externalCallers) {
      if (!caller?.id) return 'each external caller needs an id';
      if (caller.targets) {
        for (const target of caller.targets) {
          if (!nodeIds.has(target)) return `caller targets unknown node: ${target}`;
        }
      }
    }
  }
  return null;
}

function groupByStatus(items, statusKey = 'status') {
  const groups = {};
  for (const status of STATUS_ORDER) groups[status] = [];
  for (const item of items || []) {
    const status = item[statusKey] || 'matched';
    if (!groups[status]) groups[status] = [];
    groups[status].push(item);
  }
  return groups;
}

function EdgeList({ title, edges, compared = true }) {
  const groups = groupByStatus(edges);
  const hasAny = edges?.length > 0;

  return (
    <Card className="mt-6 overflow-hidden">
      <div className="border-b border-ink-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-ink-900">{title}</h2>
      </div>
      {!hasAny ? (
        <p className="p-4 text-sm text-ink-500">No calls between services seen yet.</p>
      ) : (
        <div className="divide-y divide-ink-100">
          {STATUS_ORDER.filter((s) => groups[s]?.length).map((status) => (
            <div key={status} className="p-4">
              <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-ink-500">
                {compared ? (
                  <span className={`rounded px-1.5 py-0.5 ${statusBadgeClass(status)}`}>
                    {STATUS_LABEL[status]}
                  </span>
                ) : null}
                <span>{groups[status].length}</span>
              </p>
              <ul className="space-y-2 text-sm">
                {groups[status].map((edge) => (
                  <li
                    key={`${edge.from}-${edge.to}-${edge.baselineEdgeId || ''}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 text-ink-700"
                  >
                    <span>
                      <span className="font-medium text-ink-900">{edge.from}</span>
                      <span className="mx-1 text-ink-400">→</span>
                      <span className="font-medium text-ink-900">{edge.to}</span>
                    </span>
                    <span className="text-xs text-ink-500">
                      {edge.observedHitCount != null ? `${edge.observedHitCount} hits` : null}
                      {edge.samples?.[0]
                        ? ` · ${edge.samples[0].method} ${edge.samples[0].pathTemplate}`
                        : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function ExternalCallerList({ callers, compared = true }) {
  const groups = groupByStatus(callers);
  const hasAny = callers?.length > 0;

  return (
    <Card className="mt-6 overflow-hidden">
      <div className="border-b border-ink-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-ink-900">External callers</h2>
      </div>
      {!hasAny ? (
        <p className="p-4 text-sm text-ink-500">No outside callers seen yet.</p>
      ) : (
        <div className="divide-y divide-ink-100">
          {STATUS_ORDER.filter((s) => groups[s]?.length).map((status) => (
            <div key={status} className="p-4">
              <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-ink-500">
                {compared ? (
                  <span className={`rounded px-1.5 py-0.5 ${statusBadgeClass(status)}`}>
                    {STATUS_LABEL[status]}
                  </span>
                ) : null}
                <span>{groups[status].length}</span>
              </p>
              <ul className="space-y-2 text-sm">
                {groups[status].map((caller) => (
                  <li
                    key={`${caller.callerId}-${caller.to}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 text-ink-700"
                  >
                    <span>
                      <span className="font-medium text-ink-900">{caller.callerId}</span>
                      <span className="mx-1 text-ink-400">→</span>
                      <span className="font-medium text-ink-900">{caller.to}</span>
                    </span>
                    {caller.observedHitCount != null ? (
                      <span className="text-xs text-ink-500">{caller.observedHitCount} hits</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function ProjectTopology() {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [observed, setObserved] = useState(null);
  const [compare, setCompare] = useState(null);
  const [events, setEvents] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [uploadText, setUploadText] = useState('');
  const [uploadError, setUploadError] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [projectRes, baselineRes, observedRes] = await Promise.all([
        projectsAPI.get(projectId),
        projectsAPI.getTopologyBaseline(projectId).catch(() => ({ baseline: null })),
        projectsAPI.getTopologyObserved(projectId).catch(() => null),
      ]);
      setProject(projectRes.project || projectRes.service?.project || null);
      const currentBaseline = baselineRes?.baseline ?? baselineRes ?? null;
      setBaseline(currentBaseline);
      setObserved(observedRes);

      if (currentBaseline) {
        const [compareRes, eventsRes] = await Promise.all([
          projectsAPI.getTopologyCompare(projectId, { recordDrift: true }).catch(() => null),
          projectsAPI.getTopologyEvents(projectId, { limit: 20 }).catch(() => ({
            events: [],
            unreadCount: 0,
          })),
        ]);
        setCompare(compareRes?.compare ?? compareRes ?? null);
        setEvents(eventsRes?.events || []);
        setUnreadCount(eventsRes?.unreadCount || 0);
      } else {
        setCompare(null);
        setEvents([]);
        setUnreadCount(0);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [projectId]);

  useSyncActiveOrg(project?.organizationId);

  useEffect(() => {
    load();
    const id = setInterval(load, 15_000);
    return () => clearInterval(id);
  }, [load]);

  const summary = compare?.summary;

  const handleValidate = () => {
    setUploadError(null);
    try {
      const doc = JSON.parse(uploadText);
      const err = validateBaselineShape(doc);
      if (err) {
        setUploadError(err);
        toast.error(err);
        return;
      }
      toast.success('Baseline JSON is valid');
    } catch {
      const msg = 'Invalid JSON — check syntax';
      setUploadError(msg);
      toast.error(msg);
    }
  };

  const handleUpload = async () => {
    setUploadError(null);
    let doc;
    try {
      doc = JSON.parse(uploadText);
    } catch {
      const msg = 'Invalid JSON — check syntax';
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    const err = validateBaselineShape(doc);
    if (err) {
      setUploadError(err);
      toast.error(err);
      return;
    }

    setUploading(true);
    try {
      await projectsAPI.putTopologyBaseline(projectId, doc);
      toast.success('Baseline uploaded');
      setUploadText('');
      await load();
    } catch (uploadErr) {
      setUploadError(uploadErr.message);
      toast.error(uploadErr.message);
    } finally {
      setUploading(false);
    }
  };

  const markAllRead = async () => {
    try {
      await projectsAPI.markTopologyEventsRead(projectId);
      toast.success('Topology events marked read');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const projectName = project?.name || 'Project';
  const firstService = project?.services?.[0];
  const showAcmeDemoLinks =
    ACME_DEMO_STOREFRONT_URL &&
    (!ACME_DEMO_PROJECT_ID || ACME_DEMO_PROJECT_ID === projectId);

  return (
    <AppLayout>
      <PageHeader
        breadcrumb={
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-500">
            <Link to="/projects" className="hover:text-ink-900">
              Projects
            </Link>
            <span aria-hidden>/</span>
            <Link
              to={`/projects?project=${projectId}`}
              className="hover:text-ink-900"
            >
              {projectName || 'Project'}
            </Link>
            <span aria-hidden>/</span>
            <span className="text-ink-700">Topology</span>
          </div>
        }
        title={`${projectName} — Topology`}
        description="Compare documented architecture against live traffic across all services in this project."
        actions={
          <>
            <Link to={`/projects/${projectId}/settings`}>
              <Button variant="secondary">Project settings</Button>
            </Link>
            {firstService ? (
              <Link to={`/projects/${projectId}/services/${firstService.id}`}>
                <Button variant="secondary">Inventory</Button>
              </Link>
            ) : null}
            <Button variant="secondary" onClick={load} disabled={refreshing}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
          </>
        }
      />

      {showAcmeDemoLinks ? (
        <Card className="mt-6 border-signal-600/20 bg-signal-50/40 p-4">
          <h2 className="text-sm font-semibold text-ink-900">Acme live demo</h2>
          <p className="mt-1 text-xs text-ink-600">
            Run traffic against storefront-api, then refresh above.
          </p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>
              <a
                href={ACME_DEMO_STOREFRONT_URL}
                target="_blank"
                rel="noreferrer"
                className="text-signal-700 underline hover:text-signal-900"
              >
                storefront-api
              </a>
              <span className="text-ink-500"> — traffic target</span>
            </li>
            {ACME_DEMO_WEB_URL ? (
              <li>
                <a
                  href={ACME_DEMO_WEB_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="text-signal-700 underline hover:text-signal-900"
                >
                  web-storefront
                </a>
                <span className="text-ink-500"> — browser UI</span>
              </li>
            ) : null}
          </ul>
          <p className="mt-3 font-mono text-xs text-ink-500">
            node demo/acme/traffic.mjs --profile full --once
          </p>
        </Card>
      ) : null}

      {loading ? (
        <p className="mt-8 text-sm text-ink-600">Loading…</p>
      ) : (
        <>
          {!baseline ? (
            <Card className="mt-6 p-4">
              <h2 className="text-sm font-semibold text-ink-900">Live traffic</h2>
              <p className="mt-1 text-xs text-ink-500">
                Who calls which service, from the traffic itself. Upload your documented
                architecture below to see what differs.
              </p>
              {!(observed?.edges || []).length && !(observed?.externalCallers || []).length ? (
                <EmptyState
                  title="No calls between services yet"
                  description="Services show up here once one calls another with its name in an X-Service-Name header, and that name is listed in API_SENSOR_CALLERS of the service it calls."
                />
              ) : (
                <>
                  <div className="mt-4">
                    <TopologyMap
                      nodes={observed.nodes}
                      edges={observed.edges}
                      externalCallers={observed.externalCallers}
                    />
                  </div>
                  <EdgeList
                    title="Calls between services"
                    compared={false}
                    edges={observed.edges.map((e) => ({ ...e, observedHitCount: e.hitCount }))}
                  />
                  {observed.externalCallers.length > 0 ? (
                    <ExternalCallerList
                      compared={false}
                      callers={observed.externalCallers.map((c) => ({
                        ...c,
                        observedHitCount: c.hitCount,
                      }))}
                    />
                  ) : null}
                </>
              )}
            </Card>
          ) : (
            <>
              <div className="mt-6 flex flex-wrap gap-3">
                <span className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm">
                  <span className="font-medium text-ink-900">As documented</span>{' '}
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-medium ${statusBadgeClass('matched')}`}
                  >
                    {(summary?.matched ?? 0) + (summary?.externalMatched ?? 0)}
                  </span>
                </span>
                <span className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm">
                  <span className="font-medium text-ink-900">Not seen</span>{' '}
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-medium ${statusBadgeClass('missing')}`}
                  >
                    {(summary?.missing ?? 0) + (summary?.externalMissing ?? 0)}
                  </span>
                </span>
                <span className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm">
                  <span className="font-medium text-ink-900">Not documented</span>{' '}
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-medium ${statusBadgeClass('shadow')}`}
                  >
                    {(summary?.shadow ?? 0) + (summary?.externalShadow ?? 0)}
                  </span>
                </span>
                {compare?.comparedAt ? (
                  <span className="self-center text-xs text-ink-400">
                    Compared {new Date(compare.comparedAt).toLocaleString()}
                  </span>
                ) : null}
              </div>

              <Card className="mt-6 p-4">
                <h2 className="text-sm font-semibold text-ink-900">Traffic map</h2>
                <p className="mt-1 text-xs text-ink-500">
                  Green: as documented. Orange: seen in traffic but not documented. Red dashes:
                  documented but not seen. Numbers are calls.
                </p>
                <div className="mt-4">
                  <TopologyMap
                    nodes={baseline.nodes}
                    edges={compare?.edges || baseline.edges}
                    externalCallers={compare?.externalCallers || []}
                  />
                </div>
              </Card>

              <EdgeList title="Calls between services" edges={compare?.edges || []} />
              <ExternalCallerList callers={compare?.externalCallers || []} />

              {events.length > 0 ? (
                <Card className="mt-6 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-4 py-3">
                    <h2 className="text-sm font-semibold text-ink-900">
                      Architecture changes
                      {unreadCount > 0 ? (
                        <span className="ml-2 rounded-full bg-warn-50 px-2 py-0.5 text-xs font-medium text-warn-700">
                          {unreadCount} unread
                        </span>
                      ) : null}
                    </h2>
                    {unreadCount > 0 ? (
                      <Button
                        variant="secondary"
                        className="min-h-9 px-3 py-1.5 text-sm"
                        onClick={markAllRead}
                      >
                        Mark all read
                      </Button>
                    ) : null}
                  </div>
                  <ul className="divide-y divide-ink-100 text-sm">
                    {events.map((ev) => (
                      <li key={ev.id} className="px-4 py-3 text-ink-700">
                        <span className="text-ink-900">{ev.payload?.message || ev.type}</span>
                        {!ev.payload?.message && ev.payload?.from && ev.payload?.to
                          ? ` — ${ev.payload.from} → ${ev.payload.to}`
                          : null}
                        <span className="ml-2 text-xs text-ink-400">
                          {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
            </>
          )}

          <Card className="mt-6 p-4">
            <details open={!baseline}>
              <summary className="cursor-pointer text-sm font-semibold text-ink-900">
                {baseline ? 'Replace the documented architecture' : 'Upload your documented architecture'}
              </summary>
              <p className="mt-1 text-xs text-ink-500">
                Paste <code className="font-mono">topology-baseline.v1.json</code>. Node ids must match{' '}
                <code className="font-mono">API_SENSOR_SERVICE_NAME</code> on instrumented services.
              </p>
              <FormField id="baseline-json" label="Baseline JSON" className="mt-4">
                <textarea
                  id="baseline-json"
                  rows={12}
                  value={uploadText}
                  onChange={(e) => {
                    setUploadText(e.target.value);
                    setUploadError(null);
                  }}
                  placeholder='{"version":1,"nodes":[...],"edges":[...]}'
                  className={`${inputClassName} font-mono text-xs`}
                />
              </FormField>
              {uploadError ? <p className="mt-2 text-sm text-danger-700">{uploadError}</p> : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={handleValidate} disabled={!uploadText.trim()}>
                  Validate
                </Button>
                <Button onClick={handleUpload} disabled={uploading || !uploadText.trim()}>
                  {uploading ? 'Uploading…' : 'Upload baseline'}
                </Button>
              </div>
            </details>
          </Card>
        </>
      )}
    </AppLayout>
  );
}
