/** The collector against a stand-in for ingest that fails, refuses and comes back. */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { splitDelta } from '../src/lib/ingestClient.js';
import { InventoryAggregator } from '../src/pipeline/aggregate.js';

let answer;
let received = [];
let signInRules;
const ingest = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const reply = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (!req.url.endsWith('/upsert')) return reply(200, { ok: true, serviceId: 's1', projectId: 's1', signInRules });
    const body = Buffer.concat(chunks);
    received.push({ bytes: body.length, ...JSON.parse(body) });
    reply(answer, {});
  });
});

let collector;
let flushToIngest;
before(async () => {
  await new Promise((done) => ingest.listen(0, '127.0.0.1', done));
  process.env.INGEST_URL = `http://127.0.0.1:${ingest.address().port}`;
  process.env.AGENT_FLUSH_MS = '20';
  const agent = await import('../src/server.js');
  flushToIngest = agent.flushToIngest;
  await new Promise((done) => {
    collector = agent.default.listen(0, '127.0.0.1', done);
  });
});
after(() => {
  collector.close();
  ingest.close();
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function call(...paths) {
  const samples = paths.map((path) => ({ method: 'GET', path, statusCode: 200, authObserved: 'bearer' }));
  const res = await fetch(`http://127.0.0.1:${collector.address().port}/v1/samples`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': 'ask_test' },
    body: JSON.stringify({ version: 1, samples }),
  });
  assert.equal(res.status, 202);
}

test('a refusal is final: the same message is not sent again and again', async () => {
  for (answer of [402, 413, 401]) {
    received = [];
    await call('/api/orders');
    await wait(300);
    assert.equal(received.length, 1, `status ${answer}`);
  }
});

test('a connector that says hello is passed on, and not forgotten while ingest is down', async () => {
  received = [];
  answer = 500;
  await call();
  await wait(100);
  answer = 200;
  received = [];
  await flushToIngest({ final: true });
  assert.deepEqual(received.map(({ bytes, ...body }) => body), [{ hello: true }]);
});

test('while ingest is down it asks less and less often, and loses nothing', async () => {
  received = [];
  answer = 500;
  await call('/api/orders');
  await call('/api/orders');
  await wait(400);
  assert.ok(received.length >= 2 && received.length <= 6, `${received.length} tries in 400 ms`);
  answer = 200;
  received = [];
  await flushToIngest({ final: true });
  assert.equal(received.length, 1);
  assert.equal(received[0].endpoints[0].hitCount, 2);
});

test('after a long outage it goes out in several messages that ingest accepts', async () => {
  const aggregator = new InventoryAggregator();
  const field = { type: 'string', format: 'email' };
  const properties = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`email${i}`, field]));
  for (let i = 0; i < 2500; i += 1) {
    aggregator.ingestSample({
      method: 'GET', path: `/api/kind-${i}`, statusCode: 200, authObserved: 'bearer', caller: { serviceName: 'web' },
      response: { bodyShape: { type: 'object', properties } },
    });
  }
  assert.equal(aggregator.dropped, 500, 'the memory has a limit');
  const parts = splitDelta(aggregator.drain());
  for (const part of parts) assert.ok(JSON.stringify(part).length < 1_000_000);
  assert.ok(parts.every((part) => (part.endpoints?.length ?? 0) <= 200));
  assert.equal(parts.flatMap((part) => part.endpoints || []).length, 2000);
  assert.equal(parts.at(-1).edges.length, 1000);
});

test('the answer brings what the customer says about sign-ins', async () => {
  const ask = async (key) => {
    const res = await fetch(`http://127.0.0.1:${collector.address().port}/v1/samples`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ version: 1, samples: [] }),
    });
    return res.json();
  };
  assert.deepEqual(await ask('ask_none'), { accepted: 0 });
  signInRules = { off: ['basic'], names: [] };
  assert.deepEqual(await ask('ask_rules'), { accepted: 0, signInRules });
});
