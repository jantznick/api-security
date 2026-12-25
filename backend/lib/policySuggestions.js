/**
 * "Worth a look": the findings of every endpoint, worst first, each with its proof and a fix.
 * Detect only. A sign-in finding also carries the rule that would refuse those callers.
 */
import { scoreServicePosture } from './risk.js';

/** @param {object[]} endpoints with answerDays and fieldDays */
export function buildPolicySuggestions(endpoints) {
  const suggestions = scoreServicePosture(endpoints).endpoints.flatMap(({ method, pathTemplate, findings }) =>
    findings.map((f) => ({
      id: `${f.check}-${method}-${pathTemplate}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      check: f.check,
      title: f.title,
      reason: f.why,
      proof: f.proof,
      fix: f.fix,
      severity: f.severity,
      ...(f.check === 'secret_in_answer'
        ? {}
        : { rule: { match: { method, pathTemplate, authModes: ['none'] }, action: 'deny' } }),
    })),
  );
  return { suggestions: [...suggestions.filter((s) => s.severity === 'high'), ...suggestions.filter((s) => s.severity !== 'high')] };
}
