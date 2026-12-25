import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePath } from '../src/pipeline/normalize.js';

test('ids and emails in a path become placeholders, plain words stay', () => {
  for (const [path, want] of [
    ['/users/42/orders?email=ada@example.com', '/users/{id}/orders'],
    ['/users/ada@example.com', '/users/{email}'],
    ['/users/ada%40example.com/', '/users/{email}'],
    ['/users/1b4e28ba-2fa1-41d2-883f-0016d3cca427', '/users/{uuid}'],
    ['/invoice/40percent.pdf', '/invoice/40percent.pdf'],
  ]) {
    assert.equal(normalizePath(path), want);
  }
});
