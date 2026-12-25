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
  /** Look at JSON request bodies. Default: true. */
  captureRequestBody?: boolean;
  /** Look at JSON answers. Default: true. */
  captureResponseBody?: boolean;
}

type AnyFunction = (...args: any[]) => any;

export interface ApiSensor {
  /** Wrap a Route Handler (GET, POST, ...). */
  wrap<H extends AnyFunction>(handler: H): H;
  /** Wrap Next.js middleware. It can't see what the route answers. */
  wrapMiddleware<H extends AnyFunction>(handler: H): H;
  record(request: Request, response: Response, meta?: Record<string, unknown>): Promise<void>;
  flush(): Promise<void>;
}

export function createApiSensor(options?: ApiSensorOptions): ApiSensor;
export function withApiSensor<H extends AnyFunction>(handler: H, options?: ApiSensorOptions): H;
export function withApiSensorMiddleware<H extends AnyFunction>(handler: H, options?: ApiSensorOptions): H;
export default createApiSensor;
