import { afterEach, beforeEach, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const CONNECTED = 'API Glimpse: connected.';
const REFUSED =
  'API Glimpse: this key was not accepted. Nothing is being sent. Check API_SENSOR_KEY. Your app is not affected.';
const UNREACHABLE = "API Glimpse: can't reach collect.apiglimpse.com. Will keep trying. Your app is not affected.";

let messages;
let lines;
let answer;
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
  lines = [];
  answer = () => 202;
  globalThis.fetch = async (_url, init) => {
    const { samples } = JSON.parse(init.body);
    messages.push(samples);
    const status = answer(samples);
    if (!status) throw new Error('no network');
    return new Response('{}', { status });
  };
  mock.timers.enable({ apis: ['setInterval', 'Date'] });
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
  await Promise.all([first, flush()]);
  assert.deepEqual(messages, [['one'], ['two']]);
});

it('a share of the requests, and all of them when the setting is not a number', async () => {
  assert.equal((await sender({ sampleRate: 0 })).wants(), false);
  assert.equal((await sender({ sampleRate: 'all' })).wants(), true);
});
