/** Where samples go unless the app says otherwise. */
export const DEFAULT_AGENT_URL = 'https://collect.apiglimpse.com';

export const NO_KEY_MESSAGE = 'API Glimpse is off: API_SENSOR_KEY is not set. Your app is not affected.';

let said = false;
const text = (v) => String(v ?? '').trim();

/**
 * One rule for every Node connector: options first, then the environment, then the default.
 * Empty values count as not set. Without a key nothing is sent, and that is said once per process.
 *
 * @param {{ agentUrl?: string, apiKey?: string }} options
 * @param {{ agentUrl?: string, apiKey?: string }} env read by the caller, so bundlers can see the names
 * @returns {{ agentUrl: string, apiKey: string, enabled: boolean }}
 */
export function resolveConnection(options = {}, env = {}) {
  const agentUrl = (text(options.agentUrl) || text(env.agentUrl) || DEFAULT_AGENT_URL).replace(/\/+$/, '');
  const apiKey = text(options.apiKey) || text(env.apiKey);
  if (!apiKey && !said) {
    said = true;
    console.warn(NO_KEY_MESSAGE);
  }
  return { agentUrl, apiKey, enabled: Boolean(apiKey) };
}
