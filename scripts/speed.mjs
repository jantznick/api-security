#!/usr/bin/env node
/**
 * How much the Express connector adds to a request. The same app twice, with and without it, in turns.
 *
 *   cd packages/middleware && npm ci && node ../../scripts/speed.mjs
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import { join } from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROUNDS = 7;
const REQUESTS = 4000;
const PARALLEL = 10;

if (process.argv[2] === 'app') {
  const express = createRequire(join(process.cwd(), 'package.json'))('express');
  const app = express();
  app.use(express.json());
  if (process.argv[3] === 'with') {
    const { apiSensor } = await import('../packages/middleware/src/index.js');
    app.use(apiSensor({ apiKey: 'ask_test', agentUrl: process.argv[4] }));
  }
  for (let i = 0; i < 100; i += 1) app.get(`/items${i}/:id`, (_req, res) => res.json({ ok: true }));
  const orders = Array.from({ length: 10 }, (_, id) => ({ id, email: 'jane@example.com', status: 'paid', total: 12.5, city: 'Turin' }));
  app.get('/orders/:id', (_req, res) => res.json({ orders, page: 1, count: 10 }));
  const server = app.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
  process.on('disconnect', () => process.exit());
  process.on('message', () => process.send({ cpu: process.cpuUsage(), memory: process.memoryUsage().rss }));
} else {
  const collector = http.createServer((req, res) => req.resume().on('end', () => res.writeHead(202).end('{}')));
  await new Promise((done) => collector.listen(0, '127.0.0.1', done));
  const agent = new http.Agent({ keepAlive: true, maxSockets: PARALLEL });

  const next = (child) => new Promise((done) => child.once('message', done));
  const start = async (kind) => {
    const child = fork(fileURLToPath(import.meta.url), ['app', kind, `http://127.0.0.1:${collector.address().port}`]);
    return { child, port: (await next(child)).port, times: [], cpu: 0 };
  };
  const usage = ({ child }) => {
    const answer = next(child);
    child.send('usage');
    return answer;
  };
  const once = (port) =>
    new Promise((done, failed) => {
      const from = process.hrtime.bigint();
      http
        .get({ host: '127.0.0.1', port, path: '/orders/7', agent }, (res) => {
          res.resume().on('end', () => done(Number(process.hrtime.bigint() - from) / 1000));
        })
        .on('error', failed);
    });
  const round = async (app, keep) => {
    const before = await usage(app);
    const times = [];
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let i = 0; i < REQUESTS / PARALLEL; i += 1) times.push(await once(app.port));
      }),
    );
    const after = await usage(app);
    if (!keep) return;
    app.times.push(...times);
    app.cpu += after.cpu.user + after.cpu.system - before.cpu.user - before.cpu.system;
    app.memory = after.memory;
  };

  const apps = { without: await start('without'), with: await start('with') };
  for (let i = 0; i < ROUNDS + 1; i += 1) for (const app of Object.values(apps)) await round(app, i > 0);

  for (const [kind, { times, cpu, memory }] of Object.entries(apps)) {
    times.sort((a, b) => a - b);
    const at = (share) => Math.round(times[Math.floor(times.length * share)]);
    console.log(
      `${kind.padEnd(8)} half of the answers within ${at(0.5)} µs, 99% within ${at(0.99)} µs, ` +
        `${Math.round(cpu / times.length)} µs of processor time each, ${Math.round(memory / 1e6)} MB`,
    );
  }
  for (const { child } of Object.values(apps)) child.disconnect();
  collector.close();
  collector.closeAllConnections();
  agent.destroy();
}
