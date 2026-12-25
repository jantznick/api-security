/** What the dashboard makes of stored findings. The checks themselves: packages/shared/test/findings.test.js. */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKS } from '@apiglimpse/shared';
import { openFindings, posture } from '../lib/findings.js';
import { fixCode, howToTry } from '../lib/fixCode.js';
import { buildOpenApiDocument } from '../lib/openapi.js';

const finding = (severity, status = 'open', openedAt = 1) => ({ check: 'secret_in_answer', endpointId: 'e', severity, status, openedAt, title: `${severity} ${status}` });

it('lists what is open, worst first, then newest', () => {
  const list = [finding('low'), finding('high', 'fixed'), finding('high'), finding('high', 'checking', 2), finding('medium', 'accepted')];
  assert.deepEqual(openFindings(list).map((f) => f.title), ['high checking', 'high open', 'low open']);
});

it('rates endpoints by what is open', () => {
  const endpoint = (id, findings) => ({ id, method: 'GET', pathTemplate: `/${id}`, findings });
  const rated = posture([endpoint('a', []), endpoint('b', [finding('medium')]), endpoint('c', [finding('high', 'fixed')])]);
  assert.deepEqual([rated.score, rated.highCount, rated.mediumCount, rated.lowCount], ['medium', 0, 1, 2]);
  assert.deepEqual(rated.endpoints.map((e) => e.reasons[0]), ['medium open', 'Nothing found', 'Nothing found']);
  assert.equal(posture([]).score, 'low');
});

it('has a fix for every check and framework, with your own path in it', () => {
  const endpoint = { method: 'DELETE', pathTemplate: '/api/teams/{team}/orders/{id}' };
  for (const check of Object.keys(CHECKS).filter((name) => name !== 'old_version')) {
    const stacks = fixCode({ check, kinds: ['a passwordHash field'] }, endpoint);
    for (const stack of ['express', 'fastify', 'nestjs', 'next']) assert.ok(stacks[stack].code || stacks[stack].text, `${check} ${stack}`);
  }
  const { express, nestjs, next } = fixCode({ check: 'change_without_sign_in' }, endpoint);
  assert.match(express.code, /app\.delete\('\/api\/teams\/:team\/orders\/:id', requireSignIn/);
  assert.match(nestjs.code, /@Controller\('api\/teams'\)[^]*@Delete\(':team\/orders\/:id'\)/);
  assert.match(next.code, /^\/\/ app\/api\/teams\/\[team\]\/orders\/\[id\]\/route\.js/);
  assert.match(fixCode({ check: 'secret_in_answer', kinds: ['a passwordHash field'] }, endpoint).nestjs.code, /@Exclude\(\) passwordHash/);
  assert.equal(howToTry({ check: 'change_without_sign_in' }, endpoint), 'curl -i -X DELETE https://YOUR-SITE/api/teams/0/orders/0');
  assert.equal(howToTry({ check: 'error_details' }, endpoint), null);
});

it('the OpenAPI export knows every kind of sign-in, and calls nothing open that is not', () => {
  const doc = buildOpenApiDocument({
    endpoints: [['none'], ['basic'], ['api_key', 'none'], ['none', 'unsure'], []].map((authModes, i) => ({ method: 'GET', pathTemplate: `/${i}`, authModes })),
  });
  assert.deepEqual(Object.keys(doc.components.securitySchemes), ['basicAuth', 'apiKeyAuth']);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => doc.paths[`/${i}`].get.security), [[], [{ basicAuth: [] }], [{ apiKeyAuth: [] }], undefined, undefined]);
});
