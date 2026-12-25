import { it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createApiSensor } from '../src/index.js';
import { SENSOR, checkCleanPaths, checkSignIn, sampleOf } from '../../shared/test/helpers/wire.js';

it('sends the kind of sign-in, never the sign-in', async () => {
  const GET = createApiSensor(SENSOR).wrap(async () => Response.json({ ok: true }));
  await checkSignIn(({ path, headers }) => GET(new Request(`http://app.test${path}`, { headers })), { knowsUser: false });
});

const handlerAt = async (file) => {
  const folder = await mkdtemp(join(tmpdir(), 'next-'));
  const at = join(folder, '.next/server/app', file, 'route.js');
  await mkdir(dirname(at), { recursive: true });
  // How Next.js loads a Route Handler: from a file of its own, in the folder that is its route.
  await writeFile(at, 'module.exports = (wrap) => wrap(async () => Response.json({ ok: true }));');
  return createRequire(at)(at)(createApiSensor(SENSOR).wrap);
};
const ask = (handler, path, params) =>
  sampleOf(() => handler(new Request(`http://app.test${path}`), { params: params && Promise.resolve(params) }));

it('sends the folder the handler is in, even when the address was rewritten', async () => {
  for (const [file, path, sent] of [
    ['api/gizmos/[id]', '/api/gizmos/jane', '/api/gizmos/{id}'],
    ['(shop)/api/shops/[shop]/files/[...rest]', '/api/shops/janes-bakery/files/a/b', '/api/shops/{shop}/files/{rest}'],
    ['api/opt/[[...rest]]', '/api/opt', '/api/opt/{rest}'],
    ['api/profile', '/u/jane', '/api/profile'],
  ]) {
    assert.equal((await ask(await handlerAt(file), path)).path, sent);
  }
});

it('sends a cleaned path when the folder is unknown, with the names Next.js gives', async () => {
  const GET = createApiSensor(SENSOR).wrap(async () => Response.json({ ok: true }));
  await checkCleanPaths(({ path }) => GET(new Request(`http://app.test${path}`)));
  assert.equal((await ask(GET, '/api/shops/janes-bakery', { shop: 'janes-bakery' })).path, '/api/shops/{shop}');
  assert.equal((await ask(GET, '/api/shops/jane%20b/files/a/b', { shop: 'jane b', rest: ['a', 'b'] })).path, '/api/shops/{shop}/files/{rest}');
  assert.equal((await ask(GET, '/u/jane', { shop: 'other' })).path, '/{value}/{value}');
});
