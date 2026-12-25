import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupEvents, describeGroup } from './groupEvents.js';

const ev = (id, endpointId, type, payload = {}, readAt = null) => ({
  id, endpointId, type, readAt, createdAt: `2026-12-24T17:00:0${id}Z`,
  payload: { method: 'POST', pathTemplate: `/p/${endpointId}`, ...payload },
});

describe('groupEvents', () => {
  it('folds consecutive events for one endpoint into one row', () => {
    const groups = groupEvents([
      ev(5, 'b', 'signal.appeared', { category: 'token', severity: 'medium' }),
      ev(4, 'a', 'signal.appeared', { category: 'password', severity: 'high' }, 'x'),
      ev(3, 'a', 'signal.appeared', { category: 'email', severity: 'medium' }, 'x'),
      ev(2, 'a', 'signal.appeared', { category: 'email', severity: 'medium' }, 'x'),
      ev(1, 'a', 'endpoint.discovered', {}, 'x'),
    ]);
    assert.equal(groups.length, 2);
    const a = groups[1];
    assert.equal(a.signalCount, 3);
    assert.deepEqual(a.categories, ['password', 'email']);
    assert.equal(a.severity, 'high');
    assert.equal(a.unread, false);
    assert.equal(describeGroup(a), 'New endpoint · 3 sensitive fields: password, email');
    assert.equal(groups[0].unread, true);
    assert.equal(describeGroup(groups[0]), '1 sensitive field: token');
  });
  it('keeps later changes to the same endpoint as their own row', () => {
    const groups = groupEvents([ev(3, 'a', 'auth.regressed'), ev(2, 'b', 'endpoint.discovered'), ev(1, 'a', 'endpoint.discovered')]);
    assert.equal(groups.length, 3);
    assert.equal(describeGroup(groups[0]), 'Started to answer without sign-in');
    assert.equal(groups[0].severity, 'high');
  });
  it('handles empty input', () => {
    assert.deepEqual(groupEvents(undefined), []);
  });
});
