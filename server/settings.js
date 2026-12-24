/** Settings a public deployment must have. Returns plain-language problems (never values). */
export function settingsProblems(env) {
  const p = [];
  if (!env.DATABASE_URL) p.push('DATABASE_URL is missing');
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    p.push('SESSION_SECRET must be a random value of 32 characters or more');
  }
  if (env.PRIVATE_INSTALL === 'true') return p; // home or laptop copy, not reachable by strangers

  const admin = (env.ADMIN_EMAIL || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin) || /@(example\.|test\.|localhost)|placeholder|changeme/i.test(admin)) {
    p.push('ADMIN_EMAIL must be a real address');
  }
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) {
    p.push('RESEND_API_KEY and RESEND_FROM_EMAIL are needed for sign-in codes and team invites');
  }
  for (const [name, bad] of [
    ['AUTH_LOG_CODES', 'true'],
    ['AUTH_RATE_LIMIT', 'off'],
    ['CSRF_PROTECTION', 'off'],
    ['AGENT_DEBUG_BUFFER', 'true'],
  ]) {
    if (env[name] === bad) p.push(`${name}=${bad} is for private copies only`);
  }
  return p;
}
