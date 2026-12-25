import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePath } from '../src/pipeline/normalize.js';

test('ids and emails in a path become placeholders, plain words stay', () => {
  for (const [path, want] of [
    ['/users/4211/orders?email=ada@example.com', '/users/{id}/orders'],
    // Connectors already replaced ids, so a short number belongs to the app's route.
    ['/user/two-factor-recovery-codes', '/user/two-factor-recovery-codes'],
    ['/reset/a8f5f167f44f4964e6c998dee-x', '/reset/{token}'],
    ['/3/movie/{id}', '/3/movie/{id}'],
    ['/users/ada@example.com', '/users/{email}'],
    ['/users/ada%40example.com/', '/users/{email}'],
    ['/users/1b4e28ba-2fa1-41d2-883f-0016d3cca427', '/users/{uuid}'],
    ['/invoice/40percent.pdf', '/invoice/40percent.pdf'],
  ]) {
    assert.equal(normalizePath(path), want);
  }
});
