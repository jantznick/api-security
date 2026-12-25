/**
 * Options for API Glimpse Nest integration.
 * Passed through to `@apiglimpse/middleware` (Express) or `@apiglimpse/fastify`.
 */
export interface ApiGlimpseOptions {
  /** Collector base URL only for testing (default: API_SENSOR_AGENT_URL, then the hosted collector). */
  agentUrl?: string;
  /** Service API key (default: API_SENSOR_KEY). Without one nothing is sent. */
  apiKey?: string;
  /** 0–1 sample rate (default: API_SENSOR_SAMPLE_RATE or 1). */
  sampleRate?: number;
  /** Explicit caller / service name for topology (SF3). */
  serviceName?: string;
  flushIntervalMs?: number;
  maxBatchSize?: number;
  maxBufferSize?: number;
  requestTimeoutMs?: number;
  circuitFailureThreshold?: number;
  circuitOpenMs?: number;
  policyRefreshMs?: number;
  /** Optional static protect override (tests). */
  protect?: {
    enabled?: boolean;
    mode?: string;
    rule?: string | null;
    version?: number;
    rules?: object[];
  };
}

export const API_GLIMPSE_OPTIONS = 'API_GLIMPSE_OPTIONS';

export function resolveOptions(options: ApiGlimpseOptions = {}): ApiGlimpseOptions {
  const {
    sampleRate = process.env.API_SENSOR_SAMPLE_RATE != null
      ? Number(process.env.API_SENSOR_SAMPLE_RATE)
      : 1,
    serviceName = process.env.API_SENSOR_SERVICE_NAME || '',
    ...rest
  } = options;

  return {
    ...rest,
    sampleRate,
    serviceName,
  };
}
