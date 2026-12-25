import { FieldMemory } from './fieldNames.js';
import { contentTypeToSend, headerNamesToSend, methodToSend } from './labels.js';
import { pathToSend } from './paths.js';
import { ENVELOPE_VERSION, redactHeaders, shapeBody, valuesIn } from './redaction.js';

/** One for the whole process, whatever number of sensors it has. */
const fields = new FieldMemory();

const contentType = (headers) => contentTypeToSend(headers['content-type'] || headers['Content-Type']);

/**
 * Build one traffic sample for the agent.
 * Bodies are shape-only; sensitive headers are redacted.
 *
 * @param {object} input
 * @param {string | null} [input.route] The app's own route, see pathToSend. The path itself is never sent.
 * @param {boolean} [input.responseBodyPartly] Only the beginning of the answer was read, see readJson
 * @param {boolean} [input.responseBodyCaptured] When set, recorded on the sample
 *   so inventory can tell whether a response schema came from a captured body.
 *   Omitted from the payload when not provided (backward-compatible fixtures).
 */
export function createSample({
  method,
  route,
  path,
  statusCode,
  latencyMs,
  requestHeaders = {},
  responseHeaders = {},
  requestBody,
  responseBody,
  responseBodyCaptured,
  responseBodyPartly = false,
  caller,
  authObserved = 'unsure',
  timestamp = new Date().toISOString(),
}) {
  const verb = methodToSend(method);
  const sentPath = pathToSend({ route, path, statusCode });
  // Errors look different from good answers, so they are learned apart.
  const shape = (side, body, sent) => (body === undefined ? null : shapeBody(body, fields.look(`${verb} ${sentPath} ${side}`), sent));
  const sent = requestBody && responseBody ? valuesIn(requestBody) : undefined;

  const sample = {
    method: verb,
    path: sentPath,
    statusCode: Number(statusCode) || 0,
    latencyMs: Number(latencyMs) || 0,
    authObserved,
    timestamp,
    request: {
      contentType: contentType(requestHeaders),
      headerNames: headerNamesToSend(Object.keys(requestHeaders)),
      headers: redactHeaders(requestHeaders),
      bodyShape: shape('request', requestBody),
    },
    response: {
      contentType: contentType(responseHeaders),
      headerNames: headerNamesToSend(Object.keys(responseHeaders)),
      headers: redactHeaders(responseHeaders),
      bodyShape: shape(Number(statusCode) >= 400 ? 'error' : 'response', responseBody, sent),
    },
  };

  if (responseBodyPartly && sample.response.bodyShape) sample.response.bodyShape.partly = true;
  if (typeof responseBodyCaptured === 'boolean') {
    sample.responseBodyCaptured = responseBodyCaptured;
  }
  if (caller && typeof caller === 'object') {
    sample.caller = caller;
  }

  return sample;
}

/** @param {number} [input.lost] requests the connector could not send since the last message that arrived */
export function createEnvelope({ apiKey, samples, lost = 0 }) {
  return {
    version: ENVELOPE_VERSION,
    apiKey,
    samples: Array.isArray(samples) ? samples : [],
    ...(lost > 0 ? { lost } : {}),
    sentAt: new Date().toISOString(),
  };
}

export function validateEnvelope(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Body must be an object' };
  }
  if (body.version !== ENVELOPE_VERSION) {
    return { ok: false, error: `Unsupported envelope version: ${body.version}` };
  }
  if (!Array.isArray(body.samples)) {
    return { ok: false, error: 'samples must be an array' };
  }
  return { ok: true };
}
