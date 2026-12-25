/** Messages to a customer's Slack channel, through the "incoming webhook" address they made there. */

/** Only Slack itself, so nobody can use the server to call something else. */
const ADDRESS = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]{8,}$/;
const TIMEOUT_MS = 5000;

/** @returns {{ address: string } | { error: string }} */
export function parseSlackAddress(value) {
  const address = String(value ?? '').trim();
  if (address.length <= 300 && ADDRESS.test(address)) return { address };
  return {
    error: address.startsWith('https://hooks.slack.com/')
      ? 'That isn’t the whole address of an incoming webhook. It looks like https://hooks.slack.com/services/T…/B…/…'
      : 'That isn’t a Slack webhook address. It starts with https://hooks.slack.com/',
  };
}

/** What others typed can't become a link or a mention of the whole channel. */
export const slackText = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** In bold, so without a star of its own. */
export const slackName = (value) => `*${slackText(value).replace(/\*/g, ' ').trim() || 'Your API'}*`;

/** @returns {Promise<string|null>} null when Slack took it, else a status like "404", "timeout" or "unreachable" */
export async function sendToSlack(address, text) {
  try {
    const res = await fetch(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'manual',
    });
    await res.body?.cancel();
    return res.ok ? null : String(res.status || 'unreachable');
  } catch (error) {
    // Never the message of the error: it can hold the address.
    return error.name === 'TimeoutError' ? 'timeout' : 'unreachable';
  }
}

export function slackProblem(code) {
  if (['timeout', 'unreachable'].includes(code) || /^5|^429/.test(code)) return 'We couldn’t reach Slack. Try again in a few minutes.';
  if (code === 'address') return 'We can’t read the saved address any more. Paste it again.';
  return `Slack said no (${code}). The address may have been removed. Make a new one in Slack.`;
}
