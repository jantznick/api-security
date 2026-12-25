import { webhookUrlProblem } from './outboundUrl.js';

/** Allow public http(s) URLs only (https in production); empty clears. */
export function normalizeWebhookUrl(raw) {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const problem = webhookUrlProblem(trimmed);
  if (problem) return { error: problem };
  return { value: trimmed };
}
