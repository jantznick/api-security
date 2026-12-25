import { it } from 'node:test';
import Fastify from 'fastify';
import { apiSensor } from '../src/index.js';
import { SENSOR, checkSignIn, send } from '../../shared/test/helpers/wire.js';

async function withApp(setUp, run) {
  const app = Fastify();
  await app.register(apiSensor(SENSOR));
  setUp(app);
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    await run(app.server.address().port);
  } finally {
    await app.close();
  }
}

it('sends the kind of sign-in, never the sign-in', async () => {
  let user;
  await withApp(
    (app) => {
      app.decorateRequest('user', null);
      app.addHook('preHandler', async (request) => {
        request.user = user;
      });
      app.get('/x', async () => ({ ok: true }));
    },
    (port) =>
      checkSignIn((request) => {
        user = request.user ? { id: 1 } : null;
        return send(port, request);
      }),
  );
});
