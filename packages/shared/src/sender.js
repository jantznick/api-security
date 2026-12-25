import { resolveConnection } from './connection.js';
import { createEnvelope } from './envelope.js';

const DEFAULTS = {
  sampleRate: 1,
  serviceName: '',
  flushIntervalMs: 1000,
  maxBatchSize: 50,
  maxBufferSize: 500,
  requestTimeoutMs: 2000,
  circuitFailureThreshold: 3,
  circuitOpenMs: 15000,
};

/** A refused key is tried again this often, so a mistake on our side doesn't need a restart of the app. */
const REFUSED_PAUSE_MS = 5 * 60_000;

/**
 * What every Node connector can be told: options first, then the environment, then the default.
 * @param {object} options
 * @param {{ agentUrl?: string, apiKey?: string, sampleRate?: string, serviceName?: string }} env read by
 *   the caller, so bundlers can see the names
 */
export function resolveSettings(options = {}, env = {}) {
  const given = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
  const cfg = {
    ...DEFAULTS,
    ...(env.sampleRate ? { sampleRate: env.sampleRate } : {}),
    ...(env.serviceName ? { serviceName: env.serviceName } : {}),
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
 * Sends samples in batches, in the background. Never throws, never makes the app wait. The first message
 * can be empty: a hello, so the dashboard can say "connected" before any request.
 *
 * @param {ReturnType<typeof resolveSettings>} cfg
 */
export function createSender(cfg) {
  const buffer = [];
  let greeted = false;
  let refused = false;
  let failures = 0;
  let pausedUntil = 0;
  let interval = null;
  /** @type {Promise<void> | null} */
  let running = null;

  const paused = () => Date.now() < pausedUntil;

  function failed() {
    failures += 1;
    if (failures === 2) say(`API Glimpse: can't reach ${hostOf(cfg.agentUrl)}. Will keep trying. Your app is not affected.`);
    if (failures % cfg.circuitFailureThreshold === 0) pausedUntil = Date.now() + cfg.circuitOpenMs;
  }

  /** Not taken in, so nothing is counted twice when it is sent again. */
  function putBack(batch) {
    buffer.unshift(...batch);
    buffer.splice(0, buffer.length - cfg.maxBufferSize);
    pausedUntil = Date.now() + cfg.circuitOpenMs;
  }

  async function send(batch) {
    let status;
    try {
      const res = await fetch(`${cfg.agentUrl}/v1/samples`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': cfg.apiKey },
        body: JSON.stringify(createEnvelope({ apiKey: cfg.apiKey, samples: batch })),
        signal: AbortSignal.timeout(cfg.requestTimeoutMs),
      });
      status = res.status;
      await res.arrayBuffer(); // frees the connection
    } catch {
      if (!status) return failed();
    }
    if (status === 503) failed();
    if (status === 429 || status === 503) return putBack(batch);
    if (status >= 500) return failed();

    failures = 0;
    refused = status === 401;
    greeted = !refused;
    if (refused) {
      buffer.length = 0;
      pausedUntil = Date.now() + REFUSED_PAUSE_MS;
      say('API Glimpse: this key was not accepted. Nothing is being sent. Check API_SENSOR_KEY. Your app is not affected.');
    } else if (status < 300) {
      say('API Glimpse: connected.', console.log);
    }
  }

  async function sendAll() {
    do await send(buffer.splice(0, cfg.maxBatchSize));
    while (buffer.length && !paused());
    running = null;
  }

  /** Resolves when all that waited was sent, or can't be sent now. */
  function flush() {
    if (running) return running;
    if (!cfg.enabled || paused() || (greeted && !buffer.length)) return Promise.resolve();
    running = sendAll();
    return running;
  }

  return {
    buffer,
    flush,

    /** Is this one of the requests to look at? */
    wants: () => cfg.enabled && !refused && (cfg.sampleRate >= 1 || Math.random() < cfg.sampleRate),

    add(sample) {
      if (refused) return;
      if (buffer.length >= cfg.maxBufferSize) buffer.shift();
      buffer.push(sample);
      if (buffer.length >= cfg.maxBatchSize) flush();
    },

    start() {
      if (interval || !cfg.enabled) return;
      try {
        interval = setInterval(flush, cfg.flushIntervalMs);
        interval.unref?.(); // never keeps the app running
      } catch {
        /* some edge hosts have no timers here */
      }
    },

    stop() {
      clearInterval(interval);
      interval = null;
      return flush();
    },
  };
}
