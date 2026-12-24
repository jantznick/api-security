/** Rules for setting or changing a password (no DB; unit-tested). */

/** How long after an emailed-code or link sign-in a password can be set without the old one. */
export const EMAIL_SIGNIN_RESET_WINDOW_MS = 15 * 60 * 1000;

/**
 * Whether changing the password must include the current one. Not needed when there is no
 * password yet, or right after an emailed sign-in (that is the "forgot password" path).
 */
export function needsCurrentPassword(hasPassword, session, now = Date.now()) {
  if (!hasPassword) return false;
  const recentEmailSignIn =
    session?.authMethod === 'email' &&
    Number.isFinite(session?.authAt) &&
    now - session.authAt >= 0 &&
    now - session.authAt < EMAIL_SIGNIN_RESET_WINDOW_MS;
  return !recentEmailSignIn;
}
