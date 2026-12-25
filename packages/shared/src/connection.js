/** Where samples go unless the app says otherwise. */
export const DEFAULT_AGENT_URL = 'https://collect.apiglimpse.com';

export const NO_KEY_MESSAGE = 'API Glimpse is off: API_SENSOR_KEY is not set. Your app is not affected.';

export const PRIVATE_KEY_MESSAGE =
  'API Glimpse: this key is for a private collector. Set API_SENSOR_AGENT_URL. Nothing is being sent. Your app is not affected.';

const said = new Set();
const text = (v) => String(v ?? '').trim();

/**
 * One rule for every Node connector: options first, then the environment, then the default.
 * Empty values count as not set. Without a key nothing is sent, and that is said once per process. A key
 * that starts with askp_ belongs to a collector in the customer's own network, so it never goes to ours.
 *
 * @param {{ agentUrl?: string, apiKey?: string }} options
 * @param {{ agentUrl?: string, apiKey?: string }} env read by the caller, so bundlers can see the names
 * @returns {{ agentUrl: string, apiKey: string, enabled: boolean }}
 */
export function resolveConnection(options = {}, env = {}) {
  const ownUrl = text(options.agentUrl) || text(env.agentUrl);
  const apiKey = text(options.apiKey) || text(env.apiKey);
  const problem = !apiKey ? NO_KEY_MESSAGE : apiKey.startsWith('askp_') && !ownUrl ? PRIVATE_KEY_MESSAGE : '';
  if (problem && !said.has(problem)) {
    said.add(problem);
    console.warn(problem);
  }
  return { agentUrl: (ownUrl || DEFAULT_AGENT_URL).replace(/\/+$/, ''), apiKey, enabled: !problem };
}
