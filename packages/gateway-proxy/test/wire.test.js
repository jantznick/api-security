import { it } from 'node:test';
import http from 'node:http';
import { createGatewayProxy } from '../src/index.js';
import { SENSOR, checkCleanPaths, checkSignIn, send } from '../../shared/test/helpers/wire.js';

it('sends the kind of sign-in and a cleaned path, never the sign-in or the path', async () => {
  const upstream = http.createServer((_req, res) => res.end('{}')).listen(0, '127.0.0.1');
  await new Promise((done) => upstream.once('listening', done));
  const proxy = createGatewayProxy({ ...SENSOR, upstream: `http://127.0.0.1:${upstream.address().port}`, listenPort: 0, listenHost: '127.0.0.1' });
  const { port } = await proxy.listen();
  try {
    await checkSignIn((request) => send(port, request), { knowsUser: false });
    await checkCleanPaths((request) => send(port, request));
  } finally {
    await proxy.close();
    upstream.close();
  }
});

