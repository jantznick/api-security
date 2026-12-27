/**
 * Endpoints that gave a good answer to a caller who wasn't signed in, whatever was in it. That they are
 * open is certain; what is in the answer we can only guess from names and forms. So this list says what the
 * findings can't. It is no finding: no severity, no alert.
 */
import { FINDING_WINDOW_MS, isSignInEndpoint } from '@apiglimpse/shared';
import prisma from './prisma.js';

const DAY = 24 * 60 * 60 * 1000;
/** A finding with one of these already says that the endpoint is open. */
const SAYS_IT = ['data_without_sign_in', 'change_without_sign_in', 'sign_in_sometimes_missing'];

export async function openEndpoints(service, now = new Date()) {
  const rows = await prisma.endpoint.findMany({
    where: {
      serviceId: service.id,
      answerDays: { some: { signIn: 'none', ok: { gt: 0 }, day: { gt: new Date(now - FINDING_WINDOW_MS) } } },
      findings: { none: { check: { in: SAYS_IT }, status: { not: 'fixed' } } },
    },
    select: {
      id: true, method: true, pathTemplate: true, publicAt: true,
      answerDays: { where: { signIn: 'none', ok: { gt: 0 } }, select: { day: true, ok: true, firstOkAt: true, lastOkAt: true } },
    },
  });
  // In the first day everything is new, so nothing is marked as new then.
  const settled = service.firstRequestAt ? Number(service.firstRequestAt) + DAY : Infinity;
  return rows
    .map(({ answerDays, publicAt, ...endpoint }) => {
      const openSince = Math.min(...answerDays.map((row) => Number(row.firstOkAt ?? row.day)));
      return {
        ...endpoint,
        times: answerDays.filter((row) => row.day > now - FINDING_WINDOW_MS).reduce((sum, row) => sum + row.ok, 0),
        lastAt: new Date(Math.max(...answerDays.map((row) => Number(row.lastOkAt ?? row.day)))),
        openSince: new Date(openSince),
        isNew: !publicAt && openSince > settled && openSince > now - FINDING_WINDOW_MS,
        isSignIn: isSignInEndpoint(endpoint.method, endpoint.pathTemplate),
        isPublic: Boolean(publicAt),
      };
    })
    .sort((a, b) => b.isNew - a.isNew || a.isSignIn - b.isSignIn || a.pathTemplate.localeCompare(b.pathTemplate) || a.method.localeCompare(b.method));
}

/** "Meant to be public", or back. @returns {Promise<boolean>} false when the endpoint isn't there */
export async function setPublic(service, endpointId, userId, isPublic) {
  const { count } = await prisma.endpoint.updateMany({
    where: { id: endpointId, serviceId: service.id },
    data: isPublic ? { publicAt: new Date(), publicBy: userId } : { publicAt: null, publicBy: null },
  });
  return count > 0;
}
