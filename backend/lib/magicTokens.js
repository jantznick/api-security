import crypto from 'crypto';

/** Wrong guesses allowed per sign-in code before it is thrown away. */
export const MAGIC_CODE_MAX_ATTEMPTS = Number(process.env.MAGIC_CODE_MAX_ATTEMPTS || 5);

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** 6-digit codes are only meaningful together with the email they were sent to. */
export function hashCode(email, code) {
  return sha256(`code:${String(email).trim().toLowerCase()}:${String(code).trim()}`);
}

export function hashLinkToken(token) {
  return sha256(`link:${String(token).trim()}`);
}

export function isSixDigitCode(value) {
  return /^\d{6}$/.test(String(value || '').trim());
}

export function timingSafeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
