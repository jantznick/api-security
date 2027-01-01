import { RULES_ARRIVE_MS, isSignInEndpoint } from '@apiglimpse/shared';
import prisma from './prisma.js';

/**
 * The kinds of sign-in on the endpoint pages. After a change of the rules they are counted afresh, from
 * the moment every copy of the app has the new ones; an endpoint nobody called since keeps its old ones.
 * @template {{ id: string, method: string, pathTemplate: string, authModes: unknown }} T
 * @param {{ id: string, signInRulesAt?: Date | null }} service
 * @param {T[]} endpoints
 * @returns {Promise<(T & { unknownSignIn: boolean })[]>} unknownSignIn: a name from the customer would help
 */
export async function withSignIns(service, endpoints) {
  const since = new Map();
  if (service.signInRulesAt && endpoints.length) {
    const days = await prisma.endpointAnswerDay.findMany({
      where: {
        endpoint: { serviceId: service.id },
        ...(endpoints.length === 1 ? { endpointId: endpoints[0].id } : {}),
        lastOkAt: { gt: new Date(Number(service.signInRulesAt) + RULES_ARRIVE_MS) },
      },
      select: { endpointId: true, signIn: true },
      distinct: ['endpointId', 'signIn'],
    });
    for (const { endpointId, signIn } of days) since.set(endpointId, [...(since.get(endpointId) ?? []), signIn]);
  }
  return endpoints.map((endpoint) => {
    const authModes = since.get(endpoint.id) ?? (Array.isArray(endpoint.authModes) ? endpoint.authModes : []);
    // Someone who is signing in is "unsure" too, and there is nothing to name.
    const unknownSignIn = authModes.includes('unsure') && !isSignInEndpoint(endpoint.method, endpoint.pathTemplate);
    return { ...endpoint, authModes, unknownSignIn };
  });
}
