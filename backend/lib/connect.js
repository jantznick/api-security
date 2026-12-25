/**
 * The first ten minutes: a service and key without a form, and how far the app is with connecting.
 */
import { generateApiKey } from './apiKeys.js';
import { ensurePersonalOrg } from './orgs.js';
import { resolveOrgEndpointLimit } from './plans.js';
import prisma from './prisma.js';

export const FRAMEWORKS = ['express', 'fastify', 'nestjs', 'next'];

/** This long without a hello, and the page says what is usually wrong. */
const STUCK_MS = 5 * 60_000;
/** Findings come with the same message as the request, so after this there is nothing to wait for. */
const LOOKING_MS = 15_000;

/**
 * Where someone belongs after signing in: their service, or a new one with its key if they have none.
 * @param {object} user
 * @param {string} [preferredOrgId] the organization they looked at last
 * @returns {Promise<{ organizationId?: string, projectId?: string, serviceId?: string, apiKey?: string,
 *   connected?: boolean, several?: boolean }>} empty: a team without a service, nothing to open
 */
export async function whereToStart(user, preferredOrgId) {
  const { organization, project } = await ensurePersonalOrg(user);
  const endpointLimit = await resolveOrgEndpointLimit(organization);
  return prisma.$transaction(async (tx) => {
    // Two tabs at once make one service.
    await tx.$queryRaw`SELECT 1 FROM "Organization" WHERE id = ${organization.id} FOR UPDATE`;
    const mine = { organization: { memberships: { some: { userId: user.id } } } };
    const services = await tx.service.findMany({
      where: { project: mine },
      orderBy: { createdAt: 'desc' },
      select: { id: true, projectId: true, helloAt: true, firstRequestAt: true, project: { select: { organizationId: true } } },
    });

    if (!services.length) {
      if (await tx.membership.count({ where: { userId: user.id, organizationId: { not: organization.id } } })) return {};
      const key = generateApiKey();
      const service = await tx.service.create({
        data: {
          name: 'My API',
          projectId: project.id,
          endpointLimit,
          createdById: user.id,
          alertTargets: { create: { kind: 'email', userId: user.id } },
          apiKeys: { create: { name: 'default', keyHash: key.hash, keyPrefix: key.prefix, createdById: user.id } },
        },
      });
      return { organizationId: organization.id, projectId: project.id, serviceId: service.id, apiKey: key.raw, connected: false };
    }

    // The organization you looked at last, if there is something in it. Not your own workspace with only
    // the service we made for you, which never said anything, when a team's services are running.
    const orgOf = (service) => service.project.organizationId;
    const running = services.find((s) => s.firstRequestAt && orgOf(s) !== organization.id);
    const last = services.filter((s) => orgOf(s) === preferredOrgId);
    const untouched = preferredOrgId === organization.id && !last.some((s) => s.helloAt || s.firstRequestAt);
    const organizationId = last.length && !(untouched && running)
      ? preferredOrgId
      : orgOf(running ?? services.find((s) => s.firstRequestAt) ?? services[0]);
    const here = services.filter((s) => orgOf(s) === organizationId);
    const connected = here.some((s) => s.firstRequestAt);
    if (connected && here.length > 1) return { organizationId, several: true };
    return { organizationId, projectId: here[0].projectId, serviceId: here[0].id, connected };
  });
}

const RESULT_ORDER = [/^2/, /^3/, /^4/, /^5/];

/**
 * What the status box on "Connect your app" says.
 * @param {object} service with helloAt, firstRequestAt and apiKeys
 * @param {{ endpoints: object[], unmatched: number, finding: object | null }} seen oldest endpoint first
 */
export function connectStatus(service, { endpoints, unmatched, finding }, now = Date.now()) {
  const count = endpoints.length;
  if (count) {
    const [first] = endpoints;
    const codes = Object.keys(first.statusCodes || {});
    const status = RESULT_ORDER.map((group) => codes.find((code) => group.test(code))).find(Boolean);
    const request = { method: first.method, pathTemplate: first.pathTemplate, status: status ? Number(status) : null };
    const looking = now - new Date(service.firstRequestAt ?? 0).getTime() < LOOKING_MS;
    return { state: finding ? 'finding' : looking ? 'looking' : 'nothing_found', endpoints: count, request, finding };
  }
  if (unmatched) return { state: 'no_routes', endpoints: 0 };
  if (service.helloAt) return { state: 'connected', endpoints: 0 };
  const newestKey = (service.apiKeys || []).find((key) => !key.revokedAt);
  const waitingSince = new Date(newestKey?.createdAt ?? service.createdAt).getTime();
  return { state: 'waiting', endpoints: 0, stuck: now - waitingSince >= STUCK_MS };
}
