export function getAdminEmail() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return email || null;
}

export function isAdminEmail(email) {
  const adminEmail = getAdminEmail();
  if (!adminEmail || !email) {
    return false;
  }
  return email.trim().toLowerCase() === adminEmail;
}

/**
 * Admin = ADMIN_EMAIL *and* a verified email. Without the second check anyone could
 * sign up with a password under the admin address before the owner does.
 */
export function isAdminUser(user) {
  return Boolean(user && user.emailVerifiedAt && isAdminEmail(user.email));
}

export function withAdminFlag(user) {
  if (!user) {
    return null;
  }

  const { emailVerifiedAt, ...rest } = user;
  return {
    ...rest,
    emailVerified: Boolean(emailVerifiedAt),
    isAdmin: isAdminUser(user),
  };
}
