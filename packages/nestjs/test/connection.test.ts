/** The shared rule for the address and the key: packages/shared/fixtures/connection.json. */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { apiSensor } from '@apiglimpse/middleware';

async function oneRequest(options: object) {
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200, json() {}, send() {}, end() {}, getHeader() {}, getHeaders: () => ({}),
  });
  let passed = 0;
  apiSensor(options)({ method: 'GET', originalUrl: '/x', headers: {} }, res, () => { passed += 1; });
  assert.equal(passed, 1, 'the request goes on');
  res.emit('finish');
}

const rule = JSON.parse(readFileSync(new URL('../../shared/fixtures/connection.json', import.meta.url), 'utf8'));

it('sends to the right address, or stays quiet without a key', async () => {
  const realFetch = globalThis.fetch;
  const realWarn = console.warn;
  const warnings: any[] = [];
  let sent: any[] = [];
  // Nothing in this test may reach the network.
  globalThis.fetch = (async (url: any, init: any) => {
    if (JSON.parse(init.body).samples.length) sent.push({ url: String(url), key: init.headers['X-API-Key'] });
    return new Response('{}', { status: 202 });
  }) as typeof fetch;
  console.warn = (m: any) => void warnings.push(String(m));
  try {
    for (const c of [...rule.cases, ...rule.privateKeyCases]) {
      for (const [name, value] of [['API_SENSOR_AGENT_URL', c.env.agentUrl], ['API_SENSOR_KEY', c.env.apiKey]]) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      sent = [];
      await oneRequest({ ...c.options, maxBatchSize: 1 });
      await new Promise((r) => setTimeout(r, 20));
      const samples = sent.filter((s) => s.url.endsWith('/v1/samples'));
      assert.deepEqual(samples.map((s) => s.url), c.sendsTo ? [c.sendsTo] : [], c.name);
      if (c.sendsTo) assert.equal(samples[0].key, c.env.apiKey ?? c.options.apiKey, c.name);
      else assert.equal(sent.length, 0, c.name);
    }
    assert.deepEqual(warnings, [rule.noKeyMessage, rule.privateKeyMessage], 'one line each');
  } finally {
    globalThis.fetch = realFetch;
    console.warn = realWarn;
    delete process.env.API_SENSOR_AGENT_URL;
    delete process.env.API_SENSOR_KEY;
  }
});
