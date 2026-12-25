/**
 * High, medium or low per endpoint, from what was really seen (packages/shared/src/findings.js).
 * "low" only means that nothing was found.
 */
import { FINDING_WINDOW_MS, checkEndpoint } from '@apiglimpse/shared';

const RANK = { high: 3, medium: 2, low: 1 };

/** Prisma include: what scoreEndpoint needs. Answers go back 30 days, to spot a sign-in that went missing. */
export function findingRows(now = Date.now()) {
  return { answerDays: true, fieldDays: { where: { day: { gt: new Date(now - FINDING_WINDOW_MS) } } } };
}

/** @param {object} endpoint an Endpoint with answerDays and fieldDays */
export function scoreEndpoint(endpoint) {
  const method = String(endpoint?.method || 'GET').toUpperCase();
  const pathTemplate = String(endpoint?.pathTemplate || '');
  const findings = checkEndpoint({
    method,
    pathTemplate,
    answers: endpoint?.answerDays,
    fields: endpoint?.fieldDays,
    responseSchema: endpoint?.responseSchema,
  });
  return {
    id: endpoint?.id ?? null,
    method,
    pathTemplate,
    severity: findings[0]?.severity || 'low',
    reasons: findings.length ? findings.map((f) => f.title) : ['Nothing found'],
    findings,
    hitCount: typeof endpoint?.hitCount === 'number' ? endpoint.hitCount : null,
    lastSeenAt: endpoint?.lastSeenAt ?? null,
    authModes: Array.isArray(endpoint?.authModes) ? endpoint.authModes : [],
  };
}

/** Worst first. */
export function scoreServicePosture(list) {
  const endpoints = (list || []).map(scoreEndpoint).sort(
    (a, b) =>
      RANK[b.severity] - RANK[a.severity] ||
      a.pathTemplate.localeCompare(b.pathTemplate) ||
      a.method.localeCompare(b.method),
  );
  const count = (severity) => endpoints.filter((e) => e.severity === severity).length;
  return {
    score: endpoints[0]?.severity || 'low',
    highCount: count('high'),
    mediumCount: count('medium'),
    lowCount: count('low'),
    endpoints,
  };
}
