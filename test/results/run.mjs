/**
 * Real requests to a real Express app with our connector, through the collector's code to the checks:
 * what would the customer be told? No database, nothing leaves this computer.
 *
 *   node test/results/run.mjs     the numbers and every wrong answer
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { InventoryAggregator } from '../../agent/src/pipeline/aggregate.js';
import { checkEndpoint } from '../../packages/shared/src/index.js';
import { apiSensor } from '../../packages/middleware/src/index.js';
import * as firstCheck from './first-check.mjs';
import * as newCases from './new-cases.mjs';

const require = createRequire(new URL('../../packages/middleware/package.json', import.meta.url));
const express = require('express');
const session = require('express-session');

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

/** @returns {Promise<Map<string, { severity: string, title: string }[]>>} per path what was found */
export async function resultsOf({ routes, calls }) {
  const collector = new InventoryAggregator();
  const inbox = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    for (const sample of JSON.parse(body).samples) collector.ingestSample(sample);
    res.writeHead(202).end('{}');
  });
  const app = express();
  app.use(express.json());
  const sensor = apiSensor({ apiKey: 'ask_test', agentUrl: `http://127.0.0.1:${await listen(inbox)}`, maxBufferSize: 100_000, flushIntervalMs: 50 });
  app.use(sensor);
  routes(app, { express, session });
  const server = http.createServer(app);
  try {
    await calls(`http://127.0.0.1:${await listen(server)}`);
    await new Promise((done) => setTimeout(done, 1500));
  } finally {
    for (const one of [server, inbox]) {
      one.closeAllConnections();
      one.close();
    }
  }
  const now = new Date();
  const day = new Date(now.toISOString().slice(0, 10));
  const found = new Map();
  for (const { answers, fields, ...endpoint } of collector.drain().endpoints) {
    const list = checkEndpoint({
      ...endpoint,
      answers: answers.map((row) => ({ ...row, day, firstOkAt: row.ok ? now : null, lastOkAt: row.ok ? now : null, lastRefusedAt: row.refused ? now : null })),
      fields: fields.map((row) => ({ ...row, day, lastAt: now })),
    });
    found.set(endpoint.pathTemplate, [...(found.get(endpoint.pathTemplate) || []), ...list.map(({ severity, title }) => ({ severity, title }))]);
  }
  return found;
}

export function score(found, { harmless, leaks }) {
  const of = (path) => {
    if (!found.has(path)) throw new Error(`${path} was never seen`);
    return found.get(path);
  };
  return {
    harmless: harmless.length,
    warned: harmless.filter((path) => of(path).length),
    wrongHigh: harmless.filter((path) => of(path).some((f) => f.severity === 'high')),
    leaks: leaks.length,
    missed: leaks.filter((path) => !of(path).length),
    notHigh: leaks.filter((path) => of(path).length && !of(path).some((f) => f.severity === 'high')),
  };
}

export const SETS = { 'first check': firstCheck, 'new cases': newCases };

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [name, set] of Object.entries(SETS)) {
    const found = await resultsOf(set);
    const s = score(found, set);
    console.log(`${name}: ${s.harmless} harmless, ${s.warned.length} with a warning, ${s.wrongHigh.length} of them high. ${s.leaks} leaks, ${s.missed.length} missed, ${s.notHigh.length} below high.`);
    for (const path of s.warned) console.log('  harmless', path, found.get(path).map((f) => `[${f.severity}] ${f.title}`).join(' | '));
    for (const path of s.missed) console.log('  MISSED  ', path);
    for (const path of s.notHigh) console.log('  lower   ', path, found.get(path).map((f) => `[${f.severity}] ${f.title}`).join(' | '));
  }
  process.exit();
}
