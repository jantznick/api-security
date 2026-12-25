/**
 * Shared session + find-or-create user helpers for magic login and invite redeem.
 */

import prisma from './prisma.js';
import { withAdminFlag } from './admin.js';
import { ensurePersonalOrg } from './orgs.js';
import { needsCurrentPassword } from './passwordPolicy.js';
import { resolveOrgSeatLimit } from './plans.js';
import { countTotal } from './totals.js';

export { needsCurrentPassword, EMAIL_SIGNIN_RESET_WINDOW_MS } from './passwordPolicy.js';

export const userSelect = {
  id: true,
  email: true,
  displayName: true,
  planSlug: true,
  emailVerifiedAt: true,
  createdAt: true,
};

export function publicUser(user) {
  return withAdminFlag({
    ...user,
    orgs: Array.isArray(user?.orgs) ? user.orgs : [],
  });
}

/**
 * The signed-in user with their organizations. The dashboard decides from this what may be done,
 * so signing in, signing up and GET /me all answer with the same thing.
 */
export async function loadAccount(userId, session) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });
  if (!user) return null;
  await ensurePersonalOrg(user);

  const memberships = await prisma.membership.findMany({
    where: { userId: user.id },
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          slug: true,
          isPersonal: true,
          planSlug: true,
          seatLimit: true,
          endpointLimit: true,
          planAssignedAt: true,
          _count: { select: { memberships: true } },
        },
      },
      customRole: { select: { id: true, key: true, name: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const inUse = await prisma.project.findMany({
    where: { organizationId: { in: memberships.map((m) => m.organizationId) }, services: { some: {} } },
    distinct: ['organizationId'],
    select: { organizationId: true },
  });
  const orgs = await Promise.all(
    memberships.map(async (m) => {
      const planSlug = m.organization.planSlug || 'free';
      const seatLimit = await resolveOrgSeatLimit(m.organization);
      return {
        id: m.organization.id,
        name: m.organization.name,
        slug: m.organization.slug,
        isPersonal: m.organization.isPersonal,
        hasServices: inUse.some((p) => p.organizationId === m.organizationId),
        planSlug,
        endpointLimit: m.organization.endpointLimit ?? null,
        seatLimit,
        role: m.customRoleId ? null : m.role,
        customRoleId: m.customRoleId || null,
        roleName: m.customRole?.name || m.role,
        roleRef: m.customRoleId ? `custom:${m.customRoleId}` : m.role,
        seats: {
          used: m.organization._count.memberships,
          limit: seatLimit,
        },
      };
    }),
  );

  const withPassword = await prisma.user.findUnique({
    where: { id: user.id },
    select: { password: true },
  });
  const hasPassword = Boolean(withPassword?.password);
  return publicUser({
    ...user,
    orgs,
    hasPassword,
    currentPasswordRequired: needsCurrentPassword(hasPassword, session),
  });
}

export function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

export async function regenerateSession(req) {
  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

/**
 * Persist session after setting userId/email. Does not write the HTTP response.
 */
export async function saveSessionAsync(req) {
  await new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

/**
 * Regenerate the session cookie and attach the user (same as magic-link login).
 * method: 'password', or 'email' when the user just proved they own the address
 * (code or link), or 'invite'. Only 'email' allows a forgotten password to be replaced.
 */
export async function establishUserSession(req, user, method = 'password') {
  await regenerateSession(req);
  req.session.userId = user.id;
  req.session.email = user.email;
  req.session.authMethod = method;
  req.session.authAt = Date.now();
  await saveSessionAsync(req);
}

/**
 * Find user by email or create one, then ensure personal org exists.
 */
export async function findOrCreateUser(email) {
  const normalizedEmail = normalizeEmail(email);

  let user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user) {
    user = await prisma.user.create({
      data: { email: normalizedEmail },
    });
    await countTotal('sign_up');
  }

  await ensurePersonalOrg(user);
  return user;
}

/**
 * The user proved they own the email (emailed code or link; an invite link is no proof).
 * keepPassword: they signed in with it just now, so it is theirs.
 */
export async function markEmailVerified(userId, { keepPassword = false } = {}) {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { ...userSelect, password: true },
  });
  if (!current) return null;
  const { password, ...rest } = current;
  if (current.emailVerifiedAt) return rest;
  // First proof of ownership. Whoever used this account before may not own the address (a
  // sign-up with someone else's email, a forwarded invite link): end every session and drop
  // the password. The owner can set a new one later.
  await prisma.$executeRaw`DELETE FROM "session" WHERE (sess::jsonb ->> 'userId') = ${userId}`;
  return prisma.user.update({
    where: { id: userId },
    data: { emailVerifiedAt: new Date(), ...(password && !keepPassword ? { password: null } : {}) },
    select: userSelect,
  });
}

/**
 * Magic-login completion: find/create user, establish session, respond with { user }.
 */
export async function completeMagicLogin(req, res, email) {
  const created = await findOrCreateUser(email);
  const user = await markEmailVerified(created.id);
  try {
    await establishUserSession(req, user, 'email');
  } catch (err) {
    console.error('Session save error:', err);
    res.status(500).json({ error: 'Failed to save session' });
    return;
  }
  res.json({ user: await loadAccount(user.id, req.session) });
}
