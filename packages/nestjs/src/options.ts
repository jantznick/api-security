/**
 * Options for API Glimpse Nest integration.
 * Passed through to `@apiglimpse/middleware` (Express) or `@apiglimpse/fastify`.
 */
export interface ApiGlimpseOptions {
  /** A collector in your own network (default: API_SENSOR_AGENT_URL, then ours). */
  agentUrl?: string;
  /** Service API key (default: API_SENSOR_KEY). Without one nothing is sent. */
  apiKey?: string;
  /** 0–1 sample rate (default: API_SENSOR_SAMPLE_RATE or 1). */
  sampleRate?: number;
  /** Explicit caller / service name for topology (SF3). */
  serviceName?: string;
  /** Names your other services send in X-Service-Name. Others are not sent. Default: API_SENSOR_CALLERS, "web,billing-api". */
  callers?: string | string[];
  flushIntervalMs?: number;
  maxBatchSize?: number;
  maxBufferSize?: number;
  requestTimeoutMs?: number;
  circuitFailureThreshold?: number;
  circuitOpenMs?: number;
}

export const API_GLIMPSE_OPTIONS = 'API_GLIMPSE_OPTIONS';
