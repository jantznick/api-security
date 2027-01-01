/**
 * One place that decides who may do what with a project or service. Every route under
 * /api/projects, /api/services and /api/inventory loads its row here and names the permission it
 * needs, so a new route can't forget the check.
 */

import { membershipHasPermission } from './authz.js';
import { accessibleProject, accessibleService, apiKeySelect, getMembership } from './orgs.js';
import prisma from './prisma.js';

/** Any member of the organization, whatever their role. */
export const MEMBER = null;

async function check(req, res, row, organizationId, permission, what) {
  const membership = row && (await getMembership(organizationId, req.session.userId));
  if (!membership) {
    // Same answer for "doesn't exist" and "another organization's".
    res.status(404).json({ error: `${what} not found` });
    return null;
  }
  if (permission !== MEMBER && !membershipHasPermission(membership, permission)) {
    res.status(403).json({ error: 'Insufficient permissions' });
    return null;
  }
  return membership;
}

/**
 * The project in the URL and the caller's membership, or null after answering 404/403.
 * @param {string|null} permission a flag from permissions.js, or MEMBER
 */
export async function projectFor(req, res, permission) {
  const project = await accessibleProject(req.params.projectId, req.session.userId);
  const membership = await check(req, res, project, project?.organizationId, permission, 'Project');
  return membership && { project, membership };
}

/** Same for a service. When the URL also names a project, the service must be in it. */
export async function serviceFor(req, res, permission) {
  const { serviceId, projectId } = req.params;
  let service = await accessibleService(serviceId, req.session.userId);
  if (projectId && service?.projectId !== projectId) service = null;
  const orgId = service?.project.organizationId;
  const membership = await check(req, res, service, orgId, permission, 'Service');
  return membership && { service, membership };
}

/** What a member may see of a service. A webhook URL can hold a secret: managers only. */
export function serializeService(service, membership) {
  return {
    id: service.id,
    name: service.name,
    projectId: service.projectId,
    projectName: service.project?.name,
    organizationId: service.project?.organizationId,
    endpointLimit: service.endpointLimit,
    framework: service.framework ?? null,
    signInRules: service.signInRules ?? { off: [], names: [] },
    /** So a page leaves out what would be refused. */
    can: {
      manage: membershipHasPermission(membership, 'service.manage'),
      manageKeys: membershipHasPermission(membership, 'service.manage_keys'),
    },
    ...(membershipHasPermission(membership, 'service.manage')
      ? { webhookUrl: service.webhookUrl ?? null }
      : {}),
    createdAt: service.createdAt,
    updatedAt: service.updatedAt,
    apiKeys: service.apiKeys,
    _count: service._count,
  };
}

/** What a member may see of a project, with its services when they were loaded. */
export function serializeProject({ webhookUrl, services, ...project }, membership) {
  return {
    ...project,
    ...(membershipHasPermission(membership, 'project.manage') ? { webhookUrl } : {}),
    ...(services
      ? { services: services.map((s) => serializeService({ ...s, project }, membership)) }
      : {}),
  };
}

/**
 * For people who manage keys: who made each key, and whether that person still may. A key belongs
 * to the service, so it keeps working when its maker leaves (revoking it would stop the
 * customer's data without warning); this is how the others see that it needs replacing.
 */
export async function withKeyMakers(service, membership) {
  if (!membershipHasPermission(membership, 'service.manage_keys')) return service;
  const makers = await prisma.apiKey.findMany({
    where: { serviceId: service.id, createdById: { not: null } },
    select: {
      id: true,
      createdBy: {
        select: {
          email: true,
          displayName: true,
          memberships: {
            where: { organizationId: service.project.organizationId },
            include: { customRole: { select: { permissions: true } } },
          },
        },
      },
    },
  });
  const byKey = new Map(
    makers.map(({ id, createdBy }) => [
      id,
      {
        name: createdBy.displayName || createdBy.email,
        canManageKeys: membershipHasPermission(createdBy.memberships[0], 'service.manage_keys'),
      },
    ]),
  );
  return {
    ...service,
    apiKeys: service.apiKeys.map((k) => ({ ...k, createdBy: byKey.get(k.id) ?? null })),
  };
}

/**
 * Active keys of all services of an organization, for people who manage keys. `maker` is null when we
 * don't know: the account was deleted, or the key is from before 2026-12-24.
 */
export async function activeKeys(organizationId) {
  const keys = await prisma.apiKey.findMany({
    where: { revokedAt: null, service: { project: { organizationId } } },
    orderBy: { createdAt: 'desc' },
    select: {
      ...apiKeySelect,
      service: { select: { id: true, name: true, projectId: true } },
      createdBy: {
        select: { id: true, email: true, displayName: true, memberships: { where: { organizationId }, select: { id: true } } },
      },
    },
  });
  return keys.map(({ createdBy, revokedAt, ...key }) => ({
    ...key,
    maker: createdBy && {
      userId: createdBy.id,
      name: createdBy.displayName || createdBy.email,
      inTeam: createdBy.memberships.length > 0,
    },
  }));
}
