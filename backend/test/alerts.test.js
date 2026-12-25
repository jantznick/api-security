import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dueFindings } from '../lib/alerts.js';
import { seal, signId, signedId, unseal } from '../lib/secretBox.js';
import { parseSlackAddress, slackText } from '../lib/slack.js';

const MIN = 60_000;
const NOW = new Date('2026-12-25T12:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * MIN);
/** From parts, so nothing that looks for leaked secrets mistakes it for a real one. */
const address = (end = 'x'.repeat(20) + 'wxyz') => ['https://hooks.slack.com', 'services', 'T0TEST', 'B0TEST', end].join('/');

const finding = (id, over = {}) => ({
  id, endpointId: id, check: 'data_without_sign_in', status: 'open', severity: 'high', kinds: ['email'],
  openedAt: ago(20), ...over,
});
const due = (findings, over = {}) =>
  dueFindings({ since: ago(600), firstRequestAt: ago(300), findings, told: [], sent: [], ...over }, NOW).map((f) => f.id);

describe('what goes out', () => {
  it('is high, or medium with a social security or card number, and open', () => {
    assert.deepEqual(due([
      finding('high'),
      finding('ssn', { severity: 'medium', kinds: ['social security number'] }),
      finding('medium', { severity: 'medium' }),
      finding('low', { severity: 'low' }),
      finding('fixed', { status: 'fixed' }),
      finding('accepted', { status: 'accepted' }),
      finding('checking', { status: 'checking' }),
    ]), ['high', 'ssn']);
  });
  it('leaves out what another finding of the same endpoint already says, and what is from before it was switched on', () => {
    assert.deepEqual(due([finding('a'), finding('b', { endpointId: 'a', check: 'sign_in_sometimes_missing' })]), ['a']);
    assert.deepEqual(due([finding('old', { openedAt: ago(700) })]), []);
  });
  it('waits an hour after the first request, then tells what is still open', () => {
    assert.deepEqual(due([finding('a')], { firstRequestAt: ago(59) }), []);
    assert.deepEqual(due([finding('a')], { firstRequestAt: ago(60) }), ['a']);
    assert.deepEqual(due([finding('a')], { firstRequestAt: null }), []);
  });
  it('waits 10 minutes for more, counted from the first one', () => {
    assert.deepEqual(due([finding('a', { openedAt: ago(9) })]), []);
    assert.deepEqual(due([finding('a', { openedAt: ago(10) }), finding('b', { openedAt: ago(1) })]), ['b', 'a']);
  });
  it('sends at most once an hour and three times a day', () => {
    assert.deepEqual(due([finding('a')], { sent: [ago(59)] }), []);
    assert.deepEqual(due([finding('a')], { sent: [ago(61), ago(200)] }), ['a']);
    assert.deepEqual(due([finding('a')], { sent: [ago(61), ago(200), ago(1400)] }), []);
    assert.deepEqual(due([finding('a')], { sent: [ago(61), ago(200), ago(1441)] }), ['a']);
  });
  it('tells the same one again only when it came back, and twice a day at most', () => {
    const told = (at, before = null) => ({ told: [{ findingId: 'a', at, before }] });
    assert.deepEqual(due([finding('a', { openedAt: ago(100) })], told(ago(90))), []);
    assert.deepEqual(due([finding('a')], told(ago(90))), ['a']);
    assert.deepEqual(due([finding('a')], told(ago(90), ago(300))), []);
    assert.deepEqual(due([finding('a')], told(ago(90), ago(1500))), ['a']);
  });
  it('a finding that comes and goes all day makes two messages', () => {
    let row = null;
    const sent = [];
    for (let minute = 0; minute < 1440; minute += 1) {
      const now = new Date(Number(NOW) + minute * MIN);
      const openedAt = new Date(Number(NOW) + Math.floor(minute / 30) * 30 * MIN); // back every half hour
      const out = dueFindings({
        since: ago(600), firstRequestAt: ago(300), findings: [finding('a', { openedAt })], told: row ? [row] : [], sent,
      }, now);
      if (out.length) {
        row = { findingId: 'a', at: now, before: row?.at ?? null };
        sent.push(now);
      }
    }
    assert.equal(sent.length, 2);
  });
});

describe('Slack addresses', () => {
  it('only an incoming webhook of Slack itself', () => {
    assert.deepEqual(parseSlackAddress(` ${address()} `), { address: address() });
    for (const bad of [
      '', null, {}, 'hello', address().replace('https', 'http'), address().replace('hooks.slack.com', 'hooks.slack.com.example.com'),
      address().replace('hooks.', 'user@hooks.'), address().replace('.com/', '.com:8443/'), address().replace('https://', 'https://hooks.slack.com@example.com/'),
      `${address()}?x=1`, `${address()}#x`, `${address()}/../../x`, address('short'), 'https://hooks.slack.com/workflows/T0TEST/A0TEST/1/abc',
      'https://example.com/?https://hooks.slack.com/services/T0TEST/B0TEST/abcdefghij', `${address()}\nHost: x`,
    ]) assert.ok(parseSlackAddress(bad).error, String(bad));
  });
  it('typed text can’t mention everyone or make a link', () => {
    assert.equal(slackText('<!channel> & <https://x|y>'), '&lt;!channel&gt; &amp; &lt;https://x|y&gt;');
  });
});

describe('secrets and links', () => {
  it('opens what it sealed, nothing else, and not with another key', () => {
    const sealed = seal(address());
    assert.ok(!sealed.includes('slack') && sealed !== seal(address()));
    assert.equal(unseal(sealed), address());
    assert.equal(unseal(`${sealed.slice(0, -6)}AAAA==`), null);
    assert.equal(unseal('x'), null);
    const before = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = 'another one';
    assert.equal(unseal(sealed), null);
    if (before === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = before;
  });
  it('a link is good for one thing only', () => {
    const token = signId('alerts off', 'one');
    assert.equal(signedId('alerts off', token), 'one');
    for (const bad of [token.replace('one', 'two'), 'one', 'one.', '', null, `${token}x`]) assert.equal(signedId('alerts off', bad), null);
    assert.equal(signedId('something else', token), null);
  });
});
