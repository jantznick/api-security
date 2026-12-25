/** For every Node connector: what really goes out for a request, tested against the shared fixtures. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));

export const SENSOR = { apiKey: 'ask_test', agentUrl: 'http://collector.test', maxBatchSize: 1, flushIntervalMs: 1 };

/** Run one request and return the sample it sends. Nothing for the collector reaches the network. */
export async function sampleOf(request) {
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/v1/samples')) sent.push(...JSON.parse(init.body).samples);
    return new Response('{}', { status: 202 });
  };
  try {
    await request();
    for (let i = 0; i < 200 && !sent.length; i += 1) await new Promise((done) => setTimeout(done, 5));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sent.length, 1, 'one sample per request');
  return sent[0];
}

/** A plain request, so that nothing cleans up the path or the headers on the way. */
export const send = (port, { method = 'GET', path = '/', headers = {} }) =>
  new Promise((resolve, reject) => {
    http
      .request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      })
      .on('error', reject)
      .end();
  });

/** What a caller can write freely: none of it may arrive at the collector. */
const PERSONAL = { 'x-service-name': 'jane@example.com', 'x-client-name': 'janesmith', 'content-type': 'application/vnd.janesmith+json', 'x-janesmith': '1' };

/** @param {(request: { path: string, headers: object, user: boolean }) => Promise<unknown>} request */
export async function checkSignIn(request, { knowsUser = true } = {}) {
  const { cases, neverSent } = fixture('sign-in.json');
  for (const c of cases) {
    if (c.user && !knowsUser) continue;
    const sample = await sampleOf(() => request({ path: `/x${c.query ? `?${c.query}` : ''}`, headers: { ...PERSONAL, ...c.headers }, user: Boolean(c.user) }));
    assert.equal(sample.authObserved, c.word, JSON.stringify(c));
    for (const value of [...neverSent, 'jane', '5550104477']) assert.ok(!JSON.stringify(sample).includes(value), `${value} was sent`);
  }
}

const checkPath = async (request, { path, sent }) => {
  const sample = await sampleOf(() => request({ path }));
  assert.equal(sample.path, sent, path);
  for (const value of fixture('paths.json').neverSent) {
    assert.ok(!JSON.stringify(sample).includes(value), `${value} was sent for ${path}`);
  }
};

/** For an app with the fixture's routes. Run it with and without a sign-in check that refuses everything. */
export async function checkRoutes(request) {
  for (const c of fixture('paths.json').routed) await checkPath(request, c);
}

/** For a connector that can't see the app's routes. */
export async function checkCleanPaths(request) {
  for (const c of fixture('paths.json').clean) if (c.path) await checkPath(request, c);
}
