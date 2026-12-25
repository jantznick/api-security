import { it } from 'node:test';
import assert from 'node:assert/strict';
import express4 from 'express';
import express5 from 'express5';
import { apiSensor } from '../src/index.js';
import { SENSOR, checkRoutes, checkSignIn, sampleOf, send } from '../../shared/test/helpers/wire.js';

async function withApp(express, setUp, run) {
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

const ok = (_req, res) => res.json({ ok: true });
const refuse = (_req, res) => res.status(401).json({ error: 'sign in' });

for (const [name, express, all] of [
  ['Express 4', express4, '*'],
  ['Express 5', express5, '*all'],
]) {
  it(`${name}: sends the kind of sign-in, never the sign-in`, async () => {
    let user;
    await withApp(
      express,
      (app) => {
        app.use((req, _res, next) => {
          req.user = user;
          next();
        });
        app.get('/x', ok);
      },
      (port) =>
        checkSignIn((request) => {
          user = request.user ? { id: 1 } : undefined;
          return send(port, request);
        }),
    );
  });

  for (const check of [null, (app) => app.use(refuse), (app) => app.all(`/${all}`, refuse)]) {
    it(`${name}: sends the route, never the path${check ? ', also when refused before it' : ''}`, async () => {
      await withApp(
        express,
        (app) => {
          check?.(app);
          app.get('/users/:id', ok);
          app.get('/reset/:email/:code', ok);
          app.get(['/health', '/healthz'], ok);
          const shop = express.Router({ mergeParams: true });
          shop.get('/orders/:order', ok);
          app.use('/shops/:shop', shop);
        },
        (port) => checkRoutes((request) => send(port, request)),
      );
    });
  }

  it(`${name}: finds the route in every way to write one`, async () => {
    const inner = express();
    inner.get('/people/:person', ok);
    inner.get('/closed/:person', refuse);
    const nested = express.Router();
    nested.route('/:a/:b').get(ok).post(refuse);
    await withApp(
      express,
      (app) => {
        app.use('/sub', inner);
        app.use('/deep', express.Router().use('/er', nested));
        app.use(/^\/shop-\w+/, express.Router().get('/orders', ok));
        app.get(/^\/r\/\w+$/, ok);
        app.get(`/files/${all}`, ok);
        app.all(`/api/${all}`, (req, res, next) => (req.query.ok ? next() : refuse(req, res)));
        app.get('/api/orders/:order', ok);
        app.use('/graphql', (req, res) => (req.query.ok ? ok : refuse)(req, res));
        app.use('/gone', express.Router());
        app.use('/up', (_req, res) => res.status(502).end());
      },
      async (port) => {
        for (const [method, path, sent] of [
          ['GET', '/sub/people/jane', '/sub/people/{person}'],
          ['GET', '/sub/closed/jane', '/sub/closed/{person}'],
          ['GET', '/sub/jane', 'unmatched'],
          ['GET', '/deep/er/jane/jane', '/deep/er/{a}/{b}'],
          ['POST', '/deep/er/x/jane', '/deep/er/{a}/{b}'],
          ['HEAD', '/deep/er/x/jane', '/deep/er/{a}/{b}'],
          ['DELETE', '/deep/er/x/jane', 'unmatched'],
          ['GET', '/shop-jane/orders', '/{rest}/orders'],
          ['GET', '/r/jane', '/r/{rest}'],
          ['GET', '/files/jane/2/x.pdf', '/files/{rest}'],
          ['GET', '/api/orders/jane', '/api/orders/{order}'],
          ['GET', '/api/orders/jane?ok=1', '/api/orders/{order}'],
          ['GET', '/graphql?ok=1', '/graphql'],
          ['GET', '/graphql', '/graphql'],
          ['GET', '/gone/jane', 'unmatched'],
          ['GET', '/up/jane', '/{value}/{value}'],
          ['GET', '/deep/er/%E0%A4%A/jane', 'unmatched'],
        ]) {
          const sample = await sampleOf(() => send(port, { method, path }));
          assert.equal(sample.path, sent, `${method} ${path}`);
        }
      },
    );
  });
}
