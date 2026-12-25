/**
 * How much of a busy app's traffic arrives? A real Express app with our connector, the real collector
 * with its real limit, 60 ms apart as over the internet.
 *
 *   node test/results/busy.mjs [requests a second, for all copies together] [seconds] [copies of the app]
 */
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const read = async (req) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
};

if (process.argv[2] === 'app') {
  const express = createRequire(new URL('../../packages/middleware/package.json', import.meta.url))('express');
  const { apiSensor } = await import('../../packages/middleware/src/index.js');
  const app = express();
  app.use(apiSensor({ apiKey: 'ask_test', agentUrl: process.argv[3] }));
  app.get('/api/products/:id', (_req, res) => res.json({ id: 1, name: 'Lamp', price: 9 }));
  process.send(await listen(http.createServer(app)));
  process.on('disconnect', () => process.exit());
} else {
  const [rate = 30, seconds = 30, copies = 1] = process.argv.slice(2).map(Number);
  const total = { arrived: 0, lost: 0, messages: 0, refused: 0 };
  // Stands in for the database side: every key is good, and it adds up what it gets.
  const ingest = http.createServer(async (req, res) => {
    const body = await read(req);
    if (req.url.includes('upsert')) {
      const { endpoints = [], unmatched = [] } = JSON.parse(body);
      for (const one of endpoints) total.arrived += one.hitCount;
      for (const one of unmatched) if (one.status === 'lost') total.lost += one.count;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, serviceId: 's', service: { id: 's' } }));
  });
  process.env.INGEST_URL = `http://127.0.0.1:${await listen(ingest)}`;
  console.log = () => {};
  const { default: collector } = await import('../../agent/src/server.js');
  const collectorPort = await listen(http.createServer(collector));
  const far = http.createServer(async (req, res) => {
    const body = await read(req);
    await wait(60);
    const answer = await fetch(`http://127.0.0.1:${collectorPort}${req.url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'ask_test' }, body });
    total.messages += 1;
    if (answer.status === 429) total.refused += 1;
    const wait429 = answer.headers.get('retry-after');
    res.writeHead(answer.status, wait429 ? { 'retry-after': wait429 } : {}).end(await answer.text());
  });
  const address = `http://127.0.0.1:${await listen(far)}`;
  const apps = Array.from({ length: copies }, () => fork(fileURLToPath(import.meta.url), ['app', address]));
  const ports = await Promise.all(apps.map((app) => new Promise((done) => app.once('message', done))));

  const calls = [];
  const started = Date.now();
  while (Date.now() - started < seconds * 1000) {
    while (calls.length < ((Date.now() - started) / 1000) * rate) {
      calls.push(fetch(`http://127.0.0.1:${ports[calls.length % copies]}/api/products/${calls.length}`).then((res) => res.arrayBuffer()));
    }
    await wait(5);
  }
  await Promise.all(calls);
  for (let quiet = 0, before = -1; quiet < 20; quiet = before === total.arrived + total.lost ? quiet + 1 : 0) {
    before = total.arrived + total.lost;
    await wait(1000);
  }
  for (const app of apps) app.disconnect();
  process.stdout.write(`${rate} a second for ${seconds} s from ${copies}: sent ${calls.length}, arrived ${total.arrived}, counted as lost ${total.lost}, unaccounted ${calls.length - total.arrived - total.lost}; ${total.messages} messages, ${total.refused} refused\n`);
  // Up to here nothing may be lost, and what is lost must be counted.
  const ok = calls.length === total.arrived + total.lost && (rate > 45 * copies || !total.lost);
  process.exit(ok ? 0 : 1);
}
