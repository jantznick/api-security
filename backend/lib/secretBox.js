/**
 * Keeps a customer's secret (a Slack address) unreadable in the database and its backups, and signs
 * links that work without signing in. Both keys come from SESSION_SECRET: with a new one, Slack
 * addresses have to be pasted again and links in old emails stop working.
 */
import crypto from 'node:crypto';

const keyFor = (purpose) =>
  Buffer.from(
    crypto.hkdfSync('sha256', process.env.SESSION_SECRET || 'dev-secret-change-me', '', `api-glimpse ${purpose}`, 32),
  );

export function seal(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFor('secret box'), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** The text, or null when it was sealed with another key or changed. */
export function unseal(sealed) {
  try {
    const all = Buffer.from(sealed, 'base64');
    const open = crypto.createDecipheriv('aes-256-gcm', keyFor('secret box'), all.subarray(0, 12));
    open.setAuthTag(all.subarray(12, 28));
    return Buffer.concat([open.update(all.subarray(28)), open.final()]).toString('utf8');
  } catch {
    return null;
  }
}

const mac = (purpose, id) => crypto.createHmac('sha256', keyFor(purpose)).update(id).digest();

/** "ID.signature" for a link that is only good for this one thing. */
export const signId = (purpose, id) => `${id}.${mac(purpose, id).toString('base64url')}`;

/** The ID, or null when we didn't sign it. */
export function signedId(purpose, token) {
  const [id, signature] = String(token || '').split('.');
  const got = Buffer.from(signature || '', 'base64url');
  const want = mac(purpose, id);
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? id : null;
}
