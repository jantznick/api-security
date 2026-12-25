/** The dashboard's rating and "Worth a look" list. The checks themselves: packages/shared/test/findings.test.js. */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { buildOpenApiDocument } from '../lib/openapi.js';
import { buildPolicySuggestions } from '../lib/policySuggestions.js';
import { scoreEndpoint, scoreServicePosture } from '../lib/risk.js';

const now = new Date();
const day = new Date(now.toISOString().slice(0, 10));
const row = (signIn, counts) => ({ day, signIn, ok: 0, refused: 0, other: 0, firstOkAt: now, lastOkAt: now, ...counts });
const endpoints = [
  { id: 'health', method: 'GET', pathTemplate: '/health', hitCount: 4, answerDays: [row('none', { ok: 4 })], fieldDays: [] },
  { id: 'orders', method: 'POST', pathTemplate: '/api/orders', answerDays: [row('none', { ok: 4 })], fieldDays: [] },
  { id: 'admin', method: 'GET', pathTemplate: '/api/admin', authModes: [], answerDays: [row('none', { refused: 4 })], fieldDays: [] },
  { id: 'remove', method: 'DELETE', pathTemplate: '/api/users/{id}', answerDays: [row('none', { ok: 4 })], fieldDays: [] },
  { id: 'hook', method: 'POST', pathTemplate: '/api/webhooks/billing', answerDays: [row('none', { ok: 4 })], fieldDays: [] },
];

it('rates endpoints by what was found, worst first', () => {
  const posture = scoreServicePosture(endpoints);
  assert.deepEqual([posture.score, posture.highCount, posture.mediumCount, posture.lowCount], ['high', 1, 1, 3]);
  assert.deepEqual(posture.endpoints.slice(0, 2).map((e) => e.id), ['remove', 'orders']);
  assert.deepEqual(posture.endpoints[0].reasons, ['DELETE /api/users/{id} works without sign-in']);
  assert.deepEqual(scoreServicePosture([]), { score: 'low', highCount: 0, mediumCount: 0, lowCount: 0, endpoints: [] });
});

it('an endpoint without counts is not a problem', () => {
  const scored = scoreEndpoint({ id: 'old', method: 'POST', pathTemplate: '/api/users', authModes: ['none'], hitCount: 9 });
  assert.equal(scored.severity, 'low');
  assert.deepEqual(scored.reasons, ['Nothing found']);
});

it('"Worth a look" lists findings with proof and a fix, and no webhook', () => {
  const { suggestions } = buildPolicySuggestions(endpoints);
  assert.deepEqual(suggestions.map((s) => s.rule.match.pathTemplate), ['/api/users/{id}', '/api/orders']);
  for (const s of suggestions) assert.ok(s.title && s.reason && s.proof && s.fix, s.id);
});

it('the OpenAPI export knows every kind of sign-in, and calls nothing open that is not', () => {
  const doc = buildOpenApiDocument({
    endpoints: [['none'], ['basic'], ['api_key', 'none'], ['none', 'unsure'], []].map((authModes, i) => ({ method: 'GET', pathTemplate: `/${i}`, authModes })),
  });
  assert.deepEqual(Object.keys(doc.components.securitySchemes), ['basicAuth', 'apiKeyAuth']);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => doc.paths[`/${i}`].get.security), [[], [{ basicAuth: [] }], [{ apiKeyAuth: [] }], undefined, undefined]);
});
