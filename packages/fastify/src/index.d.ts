import type { FastifyPluginAsync } from 'fastify';

export interface ApiSensorOptions {
  /** Service API key (ask_...). Default: API_SENSOR_KEY. Without one nothing is sent. */
  apiKey?: string;
  /** A collector in your own network. Default: API_SENSOR_AGENT_URL, then https://collect.apiglimpse.com */
  agentUrl?: string;
  /** Share of requests to look at, 0 to 1. Default: API_SENSOR_SAMPLE_RATE, then 1. */
  sampleRate?: number;
  /** Name of this app when it calls others. Default: API_SENSOR_SERVICE_NAME. */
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

/** Fastify plugin: await app.register(apiSensor()) before your routes. */
export function apiSensor(options?: ApiSensorOptions): FastifyPluginAsync;
export default apiSensor;
