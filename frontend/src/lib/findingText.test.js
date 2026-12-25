import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { notCalledText, parts, seenText, stillText } from './findingText.js';
import { agoWords, dayTimeWords, dayWords } from './when.js';

const now = new Date(2026, 11, 25, 16, 30);
const at = (day, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);

describe('findings in words', () => {
  it('bold and times', () => {
    assert.deepEqual(parts(`**9 calls** since {date:${at(14).toISOString()}}, at {time:${at(14, 15, 20).toISOString()}}, {day:${at(25).toISOString()}}.`, now), [
      { text: '9 calls', bold: true },
      { text: ' since 14 December, at 14 December, 3:20 PM, today.', bold: false },
    ]);
  });
  it('how often and when', () => {
    assert.equal(seenText({ times: 214, lastSeenAt: at(25, 16, 25) }, now), '214 times, last 5 minutes ago');
    assert.equal(seenText({ times: 1, lastSeenAt: at(25, 16, 30) }, now), 'Seen once, just now');
    assert.equal(seenText({ times: 2, lastSeenAt: at(24, 10) }, now), 'Seen twice, last yesterday');
    assert.equal(stillText(3), 'Still happening: 3 times since you marked it.');
    assert.equal(agoWords(at(25, 15, 29), now), 'an hour ago');
  });
  it('days follow the calendar', () => {
    assert.equal(dayWords(at(24, 23, 59), now), 'yesterday');
    assert.equal(dayTimeWords(at(24, 16, 10), now), 'yesterday, 4:10 PM');
    assert.equal(dayWords(new Date(2025, 11, 25), now), '25 December 2025');
  });
  it('says when there is no traffic to tell from', () => {
    const finding = (status, lastSeenAt, markedAt) => ({ status, markedAt, endpoint: { lastSeenAt } });
    assert.equal(notCalledText(finding('open', at(12)), now), 'Not called since 12 December, so we can’t tell.');
    assert.equal(notCalledText(finding('open', at(25)), now), '');
    assert.match(notCalledText(finding('checking', at(25, 15), at(25, 16)), now), /^Not called since 25 December, 3:00 PM/);
    assert.equal(notCalledText(finding('checking', at(25, 16, 10), at(25, 16)), now), '');
    assert.equal(notCalledText(finding('fixed', at(1)), now), '');
  });
});
