import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGN_IN_WORDS, checkSignInRules, createSample, observeSignIn } from '../src/index.js';
import { readSignInRules } from '../src/signInRules.js';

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

const withRules = (rules) => (headers, more) => observeSignIn({ headers, ...more }, readSignInRules(rules));
const names = (...list) => ({ names: list.map(([place, name, signIn]) => ({ in: place, name, signIn })) });

it('a header or cookie that the customer named is a sign-in, whatever we think of it', () => {
  const word = withRules(names(['header', 'X-Telegram-Init-Data', true], ['header', 'X-Staff', true], ['cookie', 'Shop_Member', true]));
  const telegram = { 'x-telegram-init-data': 'query_id=s3cr3t&hash=s3cr3t' };
  assert.equal(observeSignIn({ headers: telegram }), 'unsure');
  assert.equal(word(telegram), 'custom');
  assert.equal(observeSignIn({ headers: { 'x-staff': 'jo' } }), 'none');
  assert.equal(word({ 'X-STAFF': 'jo' }), 'custom');
  assert.equal(word({ cookie: 'theme=dark; shop_member=s3cr3t' }), 'custom');
  assert.equal(word({ cookie: 'connect.sid=s3cr3t; shop_member=s3cr3t' }), 'custom', 'their rule goes before ours');
  for (const empty of ['', 'null', 'undefined']) assert.equal(word({ 'x-staff': empty, cookie: `shop_member=${empty}` }), 'none');
  assert.equal(word({ 'x-staff-id': 'jo' }), 'none', 'the exact name only');
  assert.equal(word({ cookie: 'x-staff=jo' }), observeSignIn({ headers: { cookie: 'x-staff=jo' } }), 'a header rule is not for cookies');
});

it('what the customer says is not a sign-in counts as nothing, and the rest still counts', () => {
  const word = withRules(names(['cookie', 'visit_token', false], ['header', 'X-Api-Key', false], ['header', 'Authorization', false]));
  assert.equal(observeSignIn({ headers: { cookie: 'visit_token=s3cr3t' } }), 'cookie');
  assert.equal(word({ cookie: 'visit_token=s3cr3t' }), 'none');
  assert.equal(word({ 'x-api-key': 's3cr3t' }), 'none');
  assert.equal(word({ authorization: 'Bearer s3cr3t' }), 'none');
  assert.equal(word({ cookie: 'visit_token=s3cr3t; connect.sid=s3cr3t' }), 'cookie');
  assert.equal(word({ cookie: 'visit_token=s3cr3t' }, { user: { id: 1 } }), 'user');
});

it('a kind that is switched off becomes "unsure", never "not signed in"', () => {
  const requests = {
    bearer: [{ authorization: 'Bearer s3cr3t' }], basic: [{ authorization: 'Basic czNjcjN0' }], cookie: [{ cookie: 'connect.sid=s3cr3t' }],
    api_key: [{ 'x-api-key': 's3cr3t' }],
  };
  requests.api_key.push({ authorization: 'ApiKey s3cr3t' });
  for (const [kind, all] of Object.entries(requests)) {
    for (const headers of all) {
      assert.equal(withRules({})(headers), kind);
      assert.equal(withRules({ off: [kind] })(headers), 'unsure', kind);
    }
  }
  assert.equal(withRules({ off: ['api_key'] })({}, { url: '/x?api_key=s3cr3t' }), 'unsure');
});

it('says what is wrong with a rule, and never fails on one it cannot read', () => {
  const error = (...list) => checkSignInRules(names(...list)).error;
  assert.match(error(['header', 'Authorization: Bearer abc', true]), /not the value/);
  assert.match(error(['cookie', 'sid=abc', true]), /not the value/);
  assert.match(error(['header', ' ', true]), /Type the name/);
  assert.match(error(['header', 'Cookie', true]), /Choose "Cookie"/);
  assert.match(error(['header', 'X-A', true], ['header', 'x-a', false]), /already in the list/);
  assert.match(error(...Array.from({ length: 51 }, (_, i) => ['header', `x-${i}`, true])), /At most 50/);
  assert.ok(error(['query', 'key', true]) && error(['header', 'x', 'yes']) && checkSignInRules({ off: ['user'] }).error);
  assert.deepEqual(checkSignInRules(names(['header', ' X-A ', true])).rules, { off: [], names: [{ in: 'header', name: 'X-A', signIn: true }] });
  for (const broken of [null, 'x', { off: 'all' }, { names: [null] }]) assert.equal(observeSignIn({ headers: { authorization: 'Bearer x' } }, readSignInRules(broken)), 'bearer');
});
