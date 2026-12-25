import { useCallback, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { inventoryAPI } from '../api/api';
import Button from '../components/Button';
import Card from '../components/Card';
import EmptyState from '../components/EmptyState';
import GreyRows from '../components/GreyRows';
import LoadError from '../components/LoadError';
import ServiceLayout from '../components/ServiceLayout';
import { useLoaded } from '../hooks/useLoaded';
import { describeGroup, groupEvents } from '../lib/groupEvents';
import { timeWords } from '../lib/when';

const REFRESH_MS = 10_000;

/** New endpoints, new sensitive fields, and sign-ins that went missing. Newest first. */
export default function Changes() {
  const { projectId, serviceId } = useParams();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const ask = useCallback(() => inventoryAPI.listEvents(serviceId, { limit: 200 }), [serviceId]);
  const { data, error, load } = useLoaded(ask, REFRESH_MS);
  const groups = useMemo(() => groupEvents(data?.events), [data]);

  const markAllRead = async () => {
    try {
      await inventoryAPI.markEventsRead(serviceId);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <ServiceLayout>
      <div className="mt-6 flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold text-ink-900">
          Changes{data?.unreadCount ? <span className="font-normal text-ink-500"> · {data.unreadCount} new</span> : null}
        </h1>
        {data?.unreadCount ? (
          <Button variant="secondary" className="min-h-9" onClick={markAllRead}>
            Mark all as read
          </Button>
        ) : null}
      </div>
      {error ? <LoadError what="the changes" onRetry={load} /> : null}
      {!data ? (
        error ? null : <GreyRows />
      ) : groups.length === 0 ? (
        <Card className="mt-3">
          <EmptyState title="No changes yet" description="New endpoints and new sensitive fields show up here." />
        </Card>
      ) : (
        <ul className="mt-3 divide-y divide-ink-100 rounded-lg border border-ink-200 bg-white text-sm">
          {groups.map((group) => {
            const name = `${group.method} ${group.pathTemplate}`;
            return (
              <li key={group.id} className="grid gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <span className="break-all font-mono text-xs font-medium leading-5 text-ink-900">
                  {group.unread ? <span className="mr-2 inline-block size-2 rounded-full bg-signal-600" title="New" /> : null}
                  {group.endpointId ? (
                    <Link to={`${basePath}/endpoints/${group.endpointId}`} className="hover:underline">
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                </span>
                <span className="text-ink-700">{describeGroup(group)}</span>
                <span className="text-ink-500">{group.latestAt ? timeWords(group.latestAt) : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </ServiceLayout>
  );
}
