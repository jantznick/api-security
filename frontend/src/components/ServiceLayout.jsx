import { useCallback } from 'react';
import { Link, NavLink, useLocation, useParams } from 'react-router-dom';
import { projectsAPI } from '../api/api';
import { useSyncActiveOrg } from '../hooks/useActiveOrg';
import { useLoaded } from '../hooks/useLoaded';
import AppLayout from './AppLayout';

const TABS = [
  ['', 'Findings'],
  ['/endpoints', 'Endpoints'],
  ['/changes', 'Changes'],
  ['/settings', 'Settings'],
];

/** The name of the service and its four tabs, around each of its pages. */
export default function ServiceLayout({ service: loaded, actions, children }) {
  const { projectId, serviceId } = useParams();
  const { pathname } = useLocation();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const ask = useCallback(
    async () => (loaded === undefined ? (await projectsAPI.getService(projectId, serviceId)).service : null),
    [loaded === undefined, projectId, serviceId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const { data } = useLoaded(ask);
  const service = loaded ?? data;
  const onFinding = pathname.startsWith(`${basePath}/findings/`);
  useSyncActiveOrg(service?.organizationId);

  return (
    <AppLayout>
      <nav className="flex flex-wrap items-center gap-2 text-sm text-ink-500" aria-label="Where you are">
        <Link to="/projects" className="hover:text-ink-900">
          Projects
        </Link>
        {service?.projectName ? (
          <>
            <span aria-hidden>/</span>
            <Link to={`/projects?project=${projectId}`} className="hover:text-ink-900">
              {service.projectName}
            </Link>
          </>
        ) : null}
      </nav>
      <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 break-words font-display text-2xl font-bold tracking-tight text-ink-900">{service?.name || '\u00a0'}</p>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <nav className="mt-3 flex gap-1 overflow-x-auto border-b border-ink-200" aria-label="Service">
        {TABS.map(([path, label]) => (
          <NavLink
            key={label}
            to={basePath + path}
            end={path === ''}
            className={({ isActive }) =>
              `-mb-px flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium ${
                isActive || (!path && onFinding) ? 'border-ink-900 text-ink-900' : 'border-transparent text-ink-500 hover:text-ink-900'
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      {children}
    </AppLayout>
  );
}
