import { it } from 'node:test';
import express from 'express';
import { apiSensor } from '../src/index.js';
import { SENSOR, checkSignIn, send } from '../../shared/test/helpers/wire.js';

async function withApp(setUp, run) {
  const app = express();
  app.use(apiSensor(SENSOR));
  setUp(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  try {
    await run(server.address().port);
  } finally {
    server.close();
  }
}

it('sends the kind of sign-in, never the sign-in', async () => {
  let user;
  await withApp(
    (app) => {
      app.use((req, _res, next) => {
        req.user = user;
        next();
      });
      app.get('/x', (_req, res) => res.json({ ok: true }));
    },
    (port) =>
      checkSignIn((request) => {
        user = request.user ? { id: 1 } : undefined;
        return send(port, request);
      }),
  );
});
