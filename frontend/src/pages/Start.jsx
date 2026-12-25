import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { projectsAPI } from '../api/api';
import AppLayout from '../components/AppLayout';
import Button from '../components/Button';
import { useActiveOrg } from '../hooks/useActiveOrg';
import { rememberKey } from '../lib/newKeys';

let asking = null;

/** After signing in: "Connect your app" until the first request has arrived, then what we found. */
export default function Start() {
  const navigate = useNavigate();
  const { activeOrgId, setActiveOrgId } = useActiveOrg();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (failed) return undefined;
    let left = false;
    // One question at a time: a second one would not get the key again.
    asking ||= projectsAPI.start(activeOrgId).finally(() => {
      asking = null;
    });
    asking
      .then(({ organizationId, projectId, serviceId, apiKey, connected, several }) => {
        rememberKey(serviceId, apiKey);
        if (left) return;
        if (organizationId) setActiveOrgId(organizationId);
        const service = `/projects/${projectId}/services/${serviceId}`;
        if (serviceId) navigate(connected ? service : `${service}/connect`, { replace: true });
        else navigate(several ? '/projects?project=all' : '/projects', { replace: true });
      })
      .catch(() => !left && setFailed(true));
    return () => {
      left = true;
    };
    // Only when the page opens, or on "Try again".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  return (
    <AppLayout>
      {failed ? (
        <div className="rounded-lg border border-ink-200 bg-white p-6">
          <p className="text-sm text-ink-800">
            <strong>We can’t open your service right now.</strong> Nothing is lost.
          </p>
          <Button variant="secondary" className="mt-4" onClick={() => setFailed(false)}>
            Try again
          </Button>
        </div>
      ) : (
        <p className="text-sm text-ink-600">Loading…</p>
      )}
    </AppLayout>
  );
}
