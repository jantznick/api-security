import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInstallSnippet, DEFAULT_COLLECT_URL, INSTALL_STACKS, UNPUBLISHED_STACKS } from './installSnippets.js';

const stacks = [...INSTALL_STACKS, ...UNPUBLISHED_STACKS].map((s) => s.id);

test('customers are asked for a key, never for an address', () => {
  for (const id of stacks) {
    for (const collectUrl of [undefined, DEFAULT_COLLECT_URL]) {
      const text = buildInstallSnippet(id, { collectUrl, apiKey: 'ask_1' });
      assert.match(text, /ask_1/, id);
      assert.doesNotMatch(text, /agent_?url|collect\.apiglimpse/i, id);
    }
  }
});

test('a copy with its own collector shows its address', () => {
  for (const id of stacks) {
    const text = buildInstallSnippet(id, { collectUrl: 'https://collect.test', apiKey: 'ask_1' });
    assert.match(text, /agent_?url=https:\/\/collect\.test/i, id);
  }
});
