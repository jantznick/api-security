import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { inventoryAPI } from '../api/api';
import Card from '../components/Card';
import EmptyState from '../components/EmptyState';
import SchemaTree from '../components/SchemaTree';
import ServiceLayout from '../components/ServiceLayout';
import Severity from '../components/Severity';
import { signInWords } from '../lib/signIns';
import { timeWords } from '../lib/when';

const isGraphQL = (path) => /\/graphql\/?$/i.test(path);

function MetaBlock({ label, children }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-500">{label}</p>
      <div className="mt-1 text-sm text-ink-800">{children}</div>
    </div>
  );
}

export default function EndpointDetail() {
  const { projectId, serviceId, endpointId } = useParams();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const [endpoint, setEndpoint] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const data = await inventoryAPI.getEndpoint(serviceId, endpointId);
        if (!cancelled) setEndpoint(data.endpoint);
      } catch (err) {
        toast.error(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, serviceId, endpointId]);

  return (
    <ServiceLayout>
      <p className="mt-5 text-sm">
        <Link to={`${basePath}/endpoints`} className="font-medium text-signal-700 hover:text-signal-800">
          ← All endpoints
        </Link>
      </p>
      {endpoint ? (
        <>
          <h1 className="mt-3 break-all font-mono text-xl font-semibold text-ink-900">
            <span className="text-ink-500">{endpoint.method}</span> {endpoint.pathTemplate}
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Called {endpoint.hitCount.toLocaleString('en-US')} times · first {timeWords(endpoint.firstSeenAt)} · last{' '}
            {timeWords(endpoint.lastSeenAt)}
          </p>
          {isGraphQL(endpoint.pathTemplate) ? (
            <p className="mt-4 text-sm text-ink-700">
              <strong>GraphQL:</strong> One address, many actions. We can’t check these yet.
            </p>
          ) : null}
          {endpoint.findings.length ? (
            <ul className="mt-4 divide-y divide-ink-100 rounded-lg border border-ink-200 bg-white text-sm">
              {endpoint.findings.map((finding) => (
                <li key={finding.id}>
                  <Link to={`${basePath}/findings/${finding.id}`} className="flex items-baseline gap-3 px-4 py-3 hover:bg-ink-50">
                    <Severity value={finding.severity} />
                    <span className="min-w-0 break-words font-medium text-ink-900">{finding.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      {loading ? (
        <p className="mt-8 text-sm text-ink-600">Loading…</p>
      ) : !endpoint ? (
        <Card className="mt-8">
          <EmptyState
            title="Endpoint not found"
            description="It may have been removed, or the link is incorrect."
            action={
              <Link
                to={`${basePath}/endpoints`}
                className="text-sm font-medium text-signal-600 hover:text-signal-800"
              >
                ← All endpoints
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <Card className="mt-8 p-5">
            <div className="grid gap-6 sm:grid-cols-3">
              <MetaBlock label="Answers went to">
                {signInWords(endpoint.authModes) || 'No successful answer yet'}
                {endpoint.unknownSignIn ? (
                  <p className="mt-1 text-ink-600">
                    Something looks like a sign-in, but we don’t know it.{' '}
                    <Link to={`${basePath}/settings#sign-in`} className="font-medium text-signal-700 hover:text-signal-800">
                      Name it here
                    </Link>
                  </p>
                ) : null}
              </MetaBlock>
              <MetaBlock label="Status codes">
                <span className="font-mono">
                  {endpoint.statusCodes
                    ? Object.entries(endpoint.statusCodes)
                        .map(([c, n]) => `${c}×${n}`)
                        .join(', ')
                    : '—'}
                </span>
              </MetaBlock>
              <MetaBlock label="Content types">
                {(Array.isArray(endpoint.contentTypes) ? endpoint.contentTypes : []).join(', ') ||
                  '—'}
              </MetaBlock>
            </div>
          </Card>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <SchemaTree title="Request schema" schema={endpoint.requestSchema} />
            <SchemaTree title="Response schema" schema={endpoint.responseSchema} />
          </div>

          <div className="mt-8">
            <h2 className="font-display text-lg font-semibold text-ink-900">Sensitive fields</h2>
            <p className="mt-1 text-sm text-ink-500">
              Seen in requests or answers, by name or by how the value looks. Being here is not a problem by itself.
            </p>
            {(endpoint.signals || []).length === 0 ? (
              <Card className="mt-4">
                <EmptyState
                  title="None seen"
                  description="Emails, tokens, card numbers and the like show up here when they are seen."
                />
              </Card>
            ) : (
              <ul className="mt-4 divide-y divide-ink-100 overflow-hidden rounded-lg border border-ink-200 bg-white">
                {endpoint.signals.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"
                  >
                    <span className="font-medium text-ink-800">{s.category}</span>
                    <span className="break-all font-mono text-ink-600">{s.fieldPath}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </ServiceLayout>
  );
}
