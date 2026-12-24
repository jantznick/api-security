/**
 * Copy of backend/lib/outboundUrl.js (ingest is a separate package). Keep the two in step.
 *
 * Guard for URLs the server itself calls (customer webhooks): blocks loopback, private,
 * link-local and other internal addresses so a customer can't make the server reach
 * internal services (SSRF). ALLOW_PRIVATE_WEBHOOKS=true turns the address check off
 * (private test installs only).
 */
import dns from 'dns/promises';
import net from 'net';

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0;
}

const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0]);

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return BLOCKED_V4.some(([base, mask]) => ((n & mask) >>> 0) === base);
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::' || v === '::1') return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
  }
  return true;
}

export const privateWebhooksAllowed = () => process.env.ALLOW_PRIVATE_WEBHOOKS === 'true';

/** Synchronous shape check used when a webhook URL is saved. Returns an error string or null. */
export function webhookUrlProblem(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return 'webhookUrl must be a valid URL';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'webhookUrl must use http or https';
  }
  if (url.username || url.password) return 'webhookUrl must not contain a username or password';
  if (privateWebhooksAllowed()) return null;
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    return 'webhookUrl must use https';
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!net.isIP(host) && !host.includes('.')) return 'webhookUrl must be a public address';
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    return 'webhookUrl must be a public address';
  }
  if (net.isIP(host) && isPrivateAddress(host)) return 'webhookUrl must be a public address';
  return null;
}

/** Resolve at send time too (DNS can point a public name at an internal address). */
export async function assertPublicDestination(raw) {
  const problem = webhookUrlProblem(raw);
  if (problem) throw new Error(problem);
  if (privateWebhooksAllowed()) return;
  const host = new URL(raw).hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new Error('webhook destination resolves to a private address');
  }
}
