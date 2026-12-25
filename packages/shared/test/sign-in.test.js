import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGN_IN_WORDS, createSample, observeSignIn } from '../src/index.js';

const rule = JSON.parse(readFileSync(new URL('../fixtures/sign-in.json', import.meta.url), 'utf8'));

it('names the kind of sign-in and sends nothing else about it', () => {
  for (const c of rule.cases) {
    const request = { headers: c.headers, url: `/x?${c.query ?? ''}`, user: c.user };
    const word = observeSignIn(request);
    assert.equal(word, c.word, JSON.stringify(c));
    assert.ok(SIGN_IN_WORDS.includes(word));
    const sent = JSON.stringify(createSample({ method: 'GET', path: '/x', requestHeaders: c.headers, authObserved: word }));
    for (const value of rule.neverSent) assert.ok(!sent.includes(value), `${value} sent for ${JSON.stringify(c)}`);
  }
  assert.equal(observeSignIn({ headers: null }), 'none');
  assert.equal(createSample({ path: '/x' }).authObserved, 'unsure', 'a connector that says nothing does not say "none"');
});
