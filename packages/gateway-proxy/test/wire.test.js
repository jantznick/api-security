import { it } from 'node:test';
import http from 'node:http';
import { createGatewayProxy } from '../src/index.js';
import { SENSOR, checkSignIn, send } from '../../shared/test/helpers/wire.js';

it('sends the kind of sign-in, never the sign-in', async () => {
  const upstream = http.createServer((_req, res) => res.end('{}')).listen(0, '127.0.0.1');
  await new Promise((done) => upstream.once('listening', done));
  const proxy = createGatewayProxy({ ...SENSOR, upstream: `http://127.0.0.1:${upstream.address().port}`, listenPort: 0, listenHost: '127.0.0.1' });
  const { port } = await proxy.listen();
  try {
    await checkSignIn((request) => send(port, request), { knowsUser: false });
  } finally {
    await proxy.close();
    upstream.close();
  }
});
