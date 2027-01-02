import { afterEach, beforeEach, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const CONNECTED = 'API Glimpse: connected.';
const REFUSED =
  'API Glimpse: this key was not accepted. Nothing is being sent. Check API_SENSOR_KEY. Your app is not affected.';
const UNREACHABLE = "API Glimpse: can't reach collect.apiglimpse.com. Will keep trying. Your app is not affected.";

let messages;
let lost;
let retryAfter;
let lines;
let answer;
/** What the collector says in its answer. undefined: nothing that can be read */
let reply;
const realFetch = globalThis.fetch;

/** A fresh copy each time: the lines are said once per process. */
let copies = 0;
async function sender(options) {
  const { createSender, resolveSettings } = await import(`../src/sender.js?copy=${(copies += 1)}`);
  const one = createSender(resolveSettings({ apiKey: 'ask_test', ...options }));
  one.start();
  return one;
}

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const seconds = async (n) => {
  for (let i = 0; i < n; i += 1) {
    mock.timers.tick(1000);
    await settle();
  }
};

beforeEach(() => {
  messages = [];
  lost = [];
  retryAfter = undefined;
  lines = [];
  answer = () => 202;
  reply = {};
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const { samples } = body;
    messages.push(samples);
    lost.push(body.lost ?? 0);
    const status = answer(samples);
    if (!status) throw new Error('no network');
    return new Response(reply ? JSON.stringify(reply) : '<html>', { status, headers: retryAfter ? { 'retry-after': retryAfter } : {} });
  };
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  for (const kind of ['log', 'warn']) mock.method(console, kind, (line) => void lines.push(line));
});

afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
  globalThis.fetch = realFetch;
});

it('says hello once, before any request', async () => {
  await sender();
  await seconds(30);
  assert.deepEqual(messages, [[]]);
  assert.deepEqual(lines, [CONNECTED]);
});

it('a wrong key: one line within 10 seconds, nothing sent, and it works again once the key does', async () => {
  answer = () => 401;
  const { add, buffer, wants } = await sender();
  await seconds(10);
  assert.deepEqual(lines, [REFUSED]);
  assert.equal(wants(), false);
  add('one');
  assert.deepEqual(buffer, []);
  await seconds(60);
  assert.deepEqual(messages, [[]]);

  answer = () => 202;
  await seconds(300);
  assert.deepEqual(lines, [REFUSED, CONNECTED]);
  assert.equal(wants(), true);
});

it("can't be reached: one line within 10 seconds, and it keeps trying", async () => {
  answer = () => 0;
  await sender();
  await seconds(10);
  assert.deepEqual(lines, [UNREACHABLE]);
  await seconds(60);
  assert.ok(messages.length > 5 && messages.length < 20, `${messages.length} tries`);
  assert.equal(lines.length, 1);
  answer = () => 202;
  await seconds(16);
  assert.deepEqual(lines, [UNREACHABLE, CONNECTED]);
});

it('one missed answer is no reason to say anything', async () => {
  answer = () => (messages.length === 1 ? 0 : 202);
  await sender();
  await seconds(5);
  assert.deepEqual(lines, [CONNECTED]);
});

it('names the address it was given', async () => {
  answer = () => 0;
  await sender({ agentUrl: 'http://apiglimpse:8080' });
  await seconds(5);
  assert.match(lines[0], /can't reach apiglimpse:8080\./);
});

for (const status of [429, 503]) {
  it(`${status}: waits and sends the same again, in order`, async () => {
    const { add } = await sender();
    await seconds(1);
    answer = () => status;
    add('one');
    await seconds(1);
    add('two');
    await seconds(3);
    assert.deepEqual(messages, [[], ['one']]);
    answer = () => 202;
    await seconds(20);
    assert.deepEqual(messages, [[], ['one'], ['one', 'two']]);
  });
}

it('never keeps more than the buffer holds, and never sends more than a batch', async () => {
  answer = () => 503;
  const { add, buffer } = await sender({ maxBufferSize: 5, maxBatchSize: 2 });
  for (let i = 0; i < 20; i += 1) {
    add(i);
    await settle();
  }
  assert.deepEqual(buffer, [15, 16, 17, 18, 19]);
  answer = () => 202;
  messages = [];
  await seconds(30);
  assert.deepEqual(messages, [[15, 16], [17, 18], [19]]);
});

it('flush resolves when what came in meanwhile is sent too', async () => {
  const { add, flush } = await sender();
  add('one');
  const first = flush();
  add('two');
  await seconds(1);
  await Promise.all([first, flush()]);
  assert.deepEqual(messages, [['one'], ['two']]);
});

it('at most one message a second, and nothing lost up to 50 requests a second', async () => {
  const { add } = await sender();
  for (let s = 0; s < 60; s += 1) {
    for (let i = 0; i < 40; i += 1) {
      add(i);
      if (i % 8 === 0) await settle(); // the answers come back in between
    }
    await seconds(1);
  }
  await seconds(5);
  assert.equal(messages.flat().length, 60 * 40);
  assert.ok(messages.length <= 62, `${messages.length} messages`);
  assert.deepEqual([...new Set(lost)], [0]);
});

it('says how many it lost when there are more than that', async () => {
  const { add } = await sender({ maxBufferSize: 100 });
  await seconds(1);
  for (let i = 0; i < 1000; i += 1) add(i);
  await seconds(5);
  const arrived = messages.flat().length;
  assert.equal(lost.reduce((a, b) => a + b, 0) + arrived, 1000);
  assert.equal(arrived, 100);
});

it('counts what was in a message that never arrived', async () => {
  const { add } = await sender();
  await seconds(1);
  answer = () => 0;
  add('one');
  add('two');
  await seconds(1);
  answer = () => 202;
  add('three');
  await seconds(1);
  assert.deepEqual(messages, [[], ['one', 'two'], ['three']]);
  assert.deepEqual(lost, [0, 0, 2]);
});

it('comes back when it is told to, and then sends less often', async () => {
  const { add } = await sender();
  await seconds(1);
  retryAfter = '3';
  answer = () => 429;
  add('one');
  await seconds(1);
  answer = () => 202;
  await seconds(2);
  assert.equal(messages.length, 2);
  for (let i = 0; i < 8; i += 1) {
    add(i);
    await seconds(1);
  }
  assert.equal(messages.length, 6, 'every 2 seconds now');
});

it('an app that closes sends what waits at once', async () => {
  const { add, stop } = await sender({ maxBatchSize: 2 });
  await seconds(1);
  for (let i = 0; i < 6; i += 1) add(i);
  await stop();
  assert.equal(messages.flat().length, 6);
});

it('a share of the requests, and all of them when the setting is not a number', async () => {
  assert.equal((await sender({ sampleRate: 0 })).wants(), false);
  assert.equal((await sender({ sampleRate: 'all' })).wants(), true);
});

const STAFF = { off: [], names: [{ in: 'header', name: 'X-Staff', signIn: true }] };
const jo = { headers: { 'x-staff': 'jo' } };
const words = () => messages.flat().map((sample) => sample.authObserved);

it('the first request waits for the rules, and for nothing else', async () => {
  reply = { signInRules: STAFF };
  const { add } = await sender({ maxBatchSize: 1 });
  add({}, jo);
  await seconds(0);
  await settle();
  assert.deepEqual([messages.length, words()], [2, ['custom']], 'a hello, and right after it the request');
});

it('a change of the rules is there with the next answer', async () => {
  const { add } = await sender();
  await seconds(1);
  add({}, jo);
  await seconds(1);
  reply = { signInRules: STAFF };
  add({}, jo);
  await seconds(1);
  add({}, jo);
  await seconds(1);
  assert.deepEqual(words(), ['none', 'none', 'custom']);
});

it('a quiet app asks for the rules before it judges a request, and is silent until then', async () => {
  const { add, flush } = await sender();
  await seconds(120);
  assert.equal(messages.length, 1);
  reply = { signInRules: STAFF };
  add({}, jo);
  add({}, jo);
  await flush();
  assert.deepEqual([messages.map((m) => m.length), words()], [[0, 0, 2], ['custom', 'custom']]);
  add({}, jo);
  await seconds(1);
  assert.equal(messages.length, 4, 'fresh rules are not asked for again');
});

it('a quiet app that cannot reach us judges by the last rules, and loses no request', async () => {
  reply = { signInRules: STAFF };
  const { add } = await sender();
  await seconds(60);
  answer = () => 0;
  add({}, jo);
  await seconds(0);
  answer = () => 202;
  await seconds(3);
  assert.deepEqual(words(), ['custom']);
});

it('keeps the last rules while we cannot be reached, and after an answer that makes no sense', async () => {
  reply = { signInRules: STAFF };
  const { add } = await sender();
  await seconds(1);
  answer = () => 0;
  add({}, jo);
  await seconds(60);
  answer = () => 202;
  reply = undefined;
  add({}, jo);
  await seconds(20);
  add({}, jo);
  await seconds(2);
  assert.deepEqual([...new Set(words())], ['custom']);
});

it('without any rules yet nobody is called signed in or not', async () => {
  answer = () => 0;
  const { add, flush } = await sender();
  const added = add({}, jo);
  await seconds(1);
  await added;
  answer = () => 202;
  reply = { signInRules: STAFF };
  await seconds(20);
  add({}, jo);
  await seconds(2);
  await flush();
  assert.deepEqual(words().slice(-2), ['unsure', 'custom']);
});
