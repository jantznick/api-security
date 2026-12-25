export {
  ENVELOPE_VERSION,
  SENSITIVE_HEADER_NAMES,
  redactHeaders,
  detectFormat,
  shapeBody,
} from './redaction.js';

export {
  classifyUserAgent,
  resolveCallerHints,
  callerEdgeKey,
  callerDisplayName,
} from './caller.js';

export { DEFAULT_AGENT_URL, NO_KEY_MESSAGE, resolveConnection } from './connection.js';

export { createSample, createEnvelope, validateEnvelope } from './envelope.js';

export {
  TOPOLOGY_BASELINE_VERSION,
  TOPOLOGY_DRIFT_VERSION,
  validateTopologyBaseline,
  normalizeTopologyBaseline,
  buildObservedGraph,
  compareTopology,
  driftSeverity,
  driftEventsFromCompare,
} from './topology.js';
