import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COLLECT_URL, INSTALL_STACKS, installSteps } from './installSnippets.js';

test('customers are asked for a key, never for an address', () => {
  assert.equal(INSTALL_STACKS.length, 4);
  for (const { id } of INSTALL_STACKS) {
    for (const collectUrl of [undefined, DEFAULT_COLLECT_URL]) {
      const { install, env, code } = installSteps(id, { collectUrl, apiKey: 'ask_1' });
      assert.match(install, /^npm install @apiglimpse\/\w+$/);
      assert.equal(env, 'API_SENSOR_KEY=ask_1');
      assert.ok(code.includes(install.split(' ').pop()), `${id}: the code has the import`);
    }
  }
});

test('a copy with its own collector shows its address', () => {
  const { env } = installSteps('express', { collectUrl: 'https://collect.test', apiKey: 'ask_1' });
  assert.equal(env, 'API_SENSOR_KEY=ask_1\nAPI_SENSOR_AGENT_URL=https://collect.test');
});
