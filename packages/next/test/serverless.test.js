/** Hosts that stop the app right after the answer: is everything sent by the time they may stop? */
import { afterEach, beforeEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApiSensor } from '../src/index.js';
import { SENSOR } from '../../shared/test/helpers/wire.js';

const realFetch = globalThis.fetch;
let arrived;

beforeEach(() => {
  arrived = [];
  globalThis.fetch = async (_url, init) => {
    await new Promise((done) => setTimeout(done, 50)); // the way to the collector takes a while
    arrived.push(...JSON.parse(init.body).samples);
    return new Response('{}', { status: 202 });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const request = (n = 1) => new Request(`http://app.test/api/orders/${n}`);
/** No timer may help out: on these hosts nothing runs between requests. */
const sensor = () => createApiSensor({ ...SENSOR, maxBatchSize: 50, flushIntervalMs: 60_000 });

for (const name of ['@next/request-context', '@vercel/request-context']) {
  it(`${name}: the host waits until the sample has arrived`, async () => {
    const waiting = [];
    globalThis[Symbol.for(name)] = { get: () => ({ waitUntil: (task) => void waiting.push(task) }) };
    try {
      const GET = sensor().wrap(async () => Response.json({ ok: true }));
      const FAILS = sensor().wrap(async () => {
        throw new Error('no');
      });
      await Promise.all([1, 2, 3].map((n) => GET(request(n))));
      assert.equal(arrived.length, 0, 'the answer does not wait');
      await assert.rejects(() => FAILS(request()));
      assert.equal(waiting.length, 4);
      await Promise.all(waiting);
      assert.deepEqual(arrived.map((s) => s.statusCode).sort(), [200, 200, 200, 500]);
    } finally {
      delete globalThis[Symbol.for(name)];
    }
  });
}

it('middleware: the event is asked to wait', async () => {
  const waiting = [];
  await sensor().wrapMiddleware(async () => undefined)(request(), { waitUntil: (task) => void waiting.push(task) });
  await Promise.all(waiting);
  assert.equal(arrived.length, 1);
});

it('elsewhere requests go together in one message, not one each', async () => {
  const one = sensor();
  const GET = one.wrap(async () => Response.json({ ok: true }));
  for (let n = 0; n < 3; n += 1) await GET(request(n));
  await new Promise((done) => setTimeout(done, 80));
  assert.equal(arrived.length, 0);
  await one.flush();
  assert.equal(arrived.length, 3);
});

it('redirect() and notFound() are answers, not errors', async () => {
  const one = sensor();
  for (const digest of ['NEXT_REDIRECT;replace;/login;307;', 'NEXT_NOT_FOUND', 'NEXT_HTTP_ERROR_FALLBACK;403', '']) {
    await assert.rejects(() => one.wrap(async () => { throw Object.assign(new Error('x'), { digest }); })(request()));
  }
  await one.flush();
  assert.deepEqual(arrived.map((s) => s.statusCode), [307, 404, 403, 500]);
});

it('does nothing while the site is being built', async () => {
  process.env.NEXT_PHASE = 'phase-production-build';
  try {
    const handler = async () => Response.json({});
    assert.equal(createApiSensor({ ...SENSOR }).wrap(handler), handler);
  } finally {
    delete process.env.NEXT_PHASE;
  }
});
