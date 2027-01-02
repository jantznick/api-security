import { resolveConnection } from './connection.js';
import { createEnvelope } from './envelope.js';
import { observeSignIn } from './signIn.js';
import { readSignInRules } from './signInRules.js';

const DEFAULTS = {
  sampleRate: 1,
  flushIntervalMs: 1000,
  maxBatchSize: 50,
  maxBufferSize: 500,
  requestTimeoutMs: 2000,
  circuitFailureThreshold: 3,
  circuitOpenMs: 15000,
};

/** The collector takes 2 MB. A few very big answers can fill that before there are 50. */
const MAX_MESSAGE_BYTES = 1_000_000;
/** With several copies of an app under one key each sends less often, but never less than this much. */
const SLOWEST = 8;
const FASTER_AFTER_MS = 5 * 60_000;

/** A refused key is tried again this often, so a mistake on our side doesn't need a restart of the app. */
const REFUSED_PAUSE_MS = 5 * 60_000;

/** A request is not judged by rules older than this: a quiet app asks for them first. */
const RULES_FRESH_MS = 15_000;

/**
 * What every Node connector can be told: options first, then the environment, then the default.
 * @param {object} options
 * @param {{ agentUrl?: string, apiKey?: string, sampleRate?: string, callers?: string }} env read by
 *   the caller, so bundlers can see the names
 */
export function resolveSettings(options = {}, env = {}) {
  const given = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
  const cfg = {
    ...DEFAULTS,
    ...(env.sampleRate ? { sampleRate: env.sampleRate } : {}),
    ...(env.callers ? { callers: env.callers } : {}),
    ...given,
    ...resolveConnection(options, env),
  };
  const rate = Number(cfg.sampleRate);
  return { ...cfg, sampleRate: Number.isFinite(rate) ? rate : 1 };
}

const said = new Set();

/** One line in the app's log, once per process. */
function say(text, log = console.warn) {
  if (said.has(text)) return;
  said.add(text);
  log(text);
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Sends samples in the background: at most one message a second, with up to 50 requests in each. Never
 * throws, never makes the app wait. What doesn't fit is counted, and the count goes along as `lost`.
 * The first message can be empty: a hello, so the dashboard can say "connected" before any request.
 *
 * Every answer brings what the customer says about sign-ins (signInRules.js). The last rules stay when we
 * can't be reached. Before the first ones are there nobody is called signed in or not: that is "unsure".
 * An app that heard nothing for a while asks again when a request comes, before it is judged. Not on a timer:
 * some hosts stop those between requests.
 *
 * @param {ReturnType<typeof resolveSettings>} cfg
 */
export function createSender(cfg) {
  const buffer = [];
  let lost = 0;
  let greeted = false;
  let refused = false;
  let stopping = false;
  let failures = 0;
  let pausedUntil = 0;
  /** Time between two messages. Doubles when the collector says it is too much. */
  const shortest = Math.min(cfg.flushIntervalMs, 1000);
  let gap = shortest;
  let nextAt = 0;
  let tooManyAt = 0;
  let interval = null;
  let timer = null;
  let wake = null;
  /** Someone waits for flush(): only then may a timer keep the app running. */
  let awaited = false;
  /** @type {ReturnType<typeof readSignInRules> | null} */
  let rules = null;
  let rulesAt = 0;
  let waiting = 0;
  /** @type {Promise<void> | null} */
  let running = null;

  const stale = () => !rules || Date.now() - rulesAt > RULES_FRESH_MS;
  const paused = () => Date.now() < pausedUntil;
  const pause = (ms) => {
    pausedUntil = Date.now() + ms;
  };

  function failed(count) {
    lost += count;
    failures += 1;
    if (failures === 2) say(`API Glimpse: can't reach ${hostOf(cfg.agentUrl)}. Will keep trying. Your app is not affected.`);
    if (failures % cfg.circuitFailureThreshold === 0) pause(cfg.circuitOpenMs);
  }

  /** Not taken in, so nothing is counted twice when it is sent again. */
  function putBack(batch) {
    buffer.unshift(...batch);
    lost += buffer.splice(0, Math.max(0, buffer.length - cfg.maxBufferSize)).length;
  }

  function tooMany(retryAfter) {
    tooManyAt = Date.now();
    gap = Math.min(gap * 2, shortest * SLOWEST);
    const seconds = Number(retryAfter);
    pause(seconds > 0 ? Math.min(seconds, 60) * 1000 : cfg.circuitOpenMs);
  }

  /** The oldest requests that fit in one message. */
  function takeBatch() {
    let bytes = 0;
    let count = 0;
    while (count < buffer.length && count < cfg.maxBatchSize) {
      bytes += JSON.stringify(buffer[count]).length;
      if (count && bytes > MAX_MESSAGE_BYTES) break;
      count += 1;
    }
    return buffer.splice(0, count);
  }

  /** A collector that says nothing about rules has none. A broken answer changes nothing. */
  function learn(text) {
    try {
      rules = readSignInRules(JSON.parse(text).signInRules);
      rulesAt = Date.now();
    } catch {
      /* the next answer has them too */
    }
  }

  async function send(batch) {
    const lostBefore = lost;
    let status;
    let retryAfter;
    let text = '';
    try {
      const envelope = createEnvelope({ apiKey: cfg.apiKey, samples: batch, lost });
      const res = await fetch(`${cfg.agentUrl}/v1/samples`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': cfg.apiKey },
        body: JSON.stringify(envelope),
        signal: AbortSignal.timeout(cfg.requestTimeoutMs),
      });
      status = res.status;
      retryAfter = res.headers.get('retry-after');
      text = await res.text(); // also frees the connection
    } catch {
      if (!status) return failed(batch.length);
    }
    if (status === 429 || status === 503) {
      putBack(batch);
      if (status === 429) return tooMany(retryAfter);
      failed(0);
      return pause(cfg.circuitOpenMs);
    }
    if (status >= 500) return failed(batch.length);

    failures = 0;
    refused = status === 401;
    greeted = !refused;
    if (refused) {
      buffer.length = 0;
      pause(REFUSED_PAUSE_MS);
      say('API Glimpse: this key was not accepted. Nothing is being sent. Check API_SENSOR_KEY. Your app is not affected.');
    } else if (status < 300) {
      lost -= lostBefore;
      say('API Glimpse: connected.', console.log);
      learn(text);
    } else {
      lost += batch.length;
    }
  }

  const wait = (ms) =>
    new Promise((done) => {
      wake = done;
      timer = setTimeout(done, ms);
      if (!awaited) timer.unref?.();
    });

  async function sendAll() {
    do {
      const early = nextAt - Date.now();
      if (early > 0 && !stopping) await wait(early);
      if (gap > shortest && Date.now() - tooManyAt > FASTER_AFTER_MS) {
        gap /= 2;
        tooManyAt = Date.now();
      }
      nextAt = Date.now() + gap;
      const asked = stale();
      await send(takeBatch());
      // What waited for the rules doesn't wait another second.
      if (asked && !stale() && (waiting || awaited)) nextAt = 0;
    } while (buffer.length && !paused());
    running = null;
    awaited = false;
  }

  function sendSoon() {
    if (running) return running;
    if (!cfg.enabled || paused() || (greeted && !buffer.length && !lost && !(waiting && stale()))) return Promise.resolve();
    running = sendAll();
    return running;
  }

  function sendNow() {
    const done = sendSoon();
    awaited = Boolean(running);
    timer?.ref?.();
    return done;
  }

  /** Resolves when all that waited was sent, or can't be sent now. Also what waited for the rules. */
  const flush = () => (rules && !waiting ? sendNow() : sendNow().then(sendNow));

  function put(sample) {
    if (refused) return;
    if (buffer.length >= cfg.maxBufferSize) {
      buffer.shift();
      lost += 1;
    }
    buffer.push(sample);
    if (buffer.length >= cfg.maxBatchSize) sendSoon();
  }

  const placed = (sample, request) => ({ ...sample, authObserved: rules ? observeSignIn(request, rules) : 'unsure' });

  return {
    buffer,
    flush,

    /** Is this one of the requests to look at? */
    wants: () => cfg.enabled && !refused && (cfg.sampleRate >= 1 || Math.random() < cfg.sampleRate),

    /**
     * @param {object} sample
     * @param {{ headers?: object, url?: string, user?: unknown }} [request] to see how the caller signed in.
     *   Only looked at here, never sent
     * @returns {Promise<void> | undefined} only when the rules have to come first
     */
    add(sample, request) {
      if (!request) return put(sample);
      if (stale() && !refused && !paused() && waiting < cfg.maxBufferSize) {
        waiting += 1;
        return sendSoon().then(() => {
          waiting -= 1;
          put(placed(sample, request));
        });
      }
      return put(placed(sample, request));
    },

    start() {
      if (interval || !cfg.enabled) return;
      try {
        interval = setInterval(sendSoon, cfg.flushIntervalMs);
        interval.unref?.(); // never keeps the app running
      } catch {
        /* some edge hosts have no timers here */
      }
    },

    /** The app is closing: send what waits without a pause. */
    stop() {
      clearInterval(interval);
      interval = null;
      stopping = true;
      wake?.();
      return flush();
    },
  };
}
