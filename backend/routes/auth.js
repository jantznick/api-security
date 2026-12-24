import express from 'express';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import prisma from '../lib/prisma.js';
import { ensurePersonalOrg } from '../lib/orgs.js';
import { resolveOrgSeatLimit } from '../lib/plans.js';
import {
  completeMagicLogin,
  establishUserSession,
  needsCurrentPassword,
  normalizeEmail,
  publicUser,
  userSelect,
} from '../lib/sessionAuth.js';
import { isResendConfigured, sendMagicLinkEmail } from '../services/email/resend.js';
import { rateLimit } from '../lib/rateLimit.js';
import { issueCsrfToken } from '../lib/csrf.js';
import { deleteUserAccount } from '../lib/adminUsers.js';
import {
  MAGIC_CODE_MAX_ATTEMPTS,
  hashCode,
  hashLinkToken,
  isSixDigitCode,
  timingSafeEqualHex,
} from '../lib/magicTokens.js';

const router = express.Router();

const TOKEN_TTL_MS = 15 * 60 * 1000;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISPLAY_NAME_MAX = 80;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;

const MIN = 60 * 1000;
// Per client IP, and per email where the body has one.
const limitPasswordAuth = rateLimit({ name: 'password', windowMs: 15 * MIN, max: 20, byEmail: true });
const limitRegister = rateLimit({ name: 'register', windowMs: 60 * MIN, max: 10 });
const limitMagicRequest = rateLimit({ name: 'magic-request', windowMs: 15 * MIN, max: 5, byEmail: true });
const limitMagicLogin = rateLimit({ name: 'magic-login', windowMs: 15 * MIN, max: 20, byEmail: true });
const limitPasswordChange = rateLimit({ name: 'password-change', windowMs: 15 * MIN, max: 10 });

/**
 * Write sign-in codes to the server log instead of email. Always on outside production;
 * in production only with AUTH_LOG_CODES=true (private test installs with no email
 * provider, e.g. the home LAN copy). Never set it on a public deployment.
 */
function shouldLogCodes() {
  return process.env.NODE_ENV !== 'production' || process.env.AUTH_LOG_CODES === 'true';
}

function normalizeDisplayName(value) {
  if (value === null || value === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.length > DISPLAY_NAME_MAX) {
    return {
      ok: false,
      error: `Display name must be ${DISPLAY_NAME_MAX} characters or fewer`,
    };
  }
  return { ok: true, value: trimmed };
}

function normalizeToken(token) {
  if (Array.isArray(token)) {
    return token.join('');
  }
  return String(token).trim();
}

function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateLinkToken() {
  return crypto.randomUUID();
}

async function cleanupExpiredTokens() {
  try {
    await prisma.magicToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
  } catch (error) {
    console.error('Error cleaning up expired magic tokens:', error);
  }
}

const magicTokenCleanup = setInterval(cleanupExpiredTokens, 5 * 60 * 1000);
if (typeof magicTokenCleanup.unref === 'function') magicTokenCleanup.unref();

async function saveSession(req, res, user) {
  try {
    await establishUserSession(req, user);
  } catch (err) {
    console.error('Session save error:', err);
    res.status(500).json({ error: 'Failed to save session' });
    return;
  }
  res.json({ user: publicUser(user) });
}

async function issueMagicTokens(email) {
  const normalizedEmail = normalizeEmail(email);
  const sixDigitCode = generateSixDigitCode();
  const linkToken = generateLinkToken();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

  await prisma.magicToken.deleteMany({
    where: { email: normalizedEmail },
  });

  // Only hashes are stored. The code hash includes the email, so the same 6 digits
  // issued to two people never collide and a code alone can't sign anyone in.
  await prisma.magicToken.createMany({
    data: [
      { token: hashCode(normalizedEmail, sixDigitCode), kind: 'code', email: normalizedEmail, expiresAt },
      { token: hashLinkToken(linkToken), kind: 'link', email: normalizedEmail, expiresAt },
    ],
  });

  return { sixDigitCode, linkToken, expiresAt };
}

/**
 * Find the sign-in token for a login attempt. Codes need the email they were sent to and
 * are deleted after MAGIC_CODE_MAX_ATTEMPTS wrong guesses. Returns the row or null.
 */
async function findMagicToken(rawToken, rawEmail) {
  if (isSixDigitCode(rawToken)) {
    const email = normalizeEmail(rawEmail);
    if (!email) return { error: 'Enter the email the code was sent to', status: 400 };
    const row = await prisma.magicToken.findFirst({ where: { email, kind: 'code' } });
    if (!row) return null;
    if (timingSafeEqualHex(row.token, hashCode(email, rawToken))) return row;
    const attempts = row.attempts + 1;
    if (attempts >= MAGIC_CODE_MAX_ATTEMPTS) {
      await prisma.magicToken.deleteMany({ where: { id: row.id } });
    } else {
      await prisma.magicToken.update({ where: { id: row.id }, data: { attempts } });
    }
    return null;
  }
  return prisma.magicToken.findUnique({ where: { token: hashLinkToken(rawToken) } });
}

router.post('/register', limitRegister, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    if (typeof password !== 'string' || password.length < PASSWORD_MIN) {
      return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN} characters` });
    }
    if (password.length > PASSWORD_MAX) {
      return res.status(400).json({ error: `Password must be ${PASSWORD_MAX} characters or fewer` });
    }

    const normalizedEmail = normalizeEmail(email);

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashedPassword,
      },
      select: userSelect,
    });

    await ensurePersonalOrg(user);

    await saveSession(req, res, user);
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Failed to register user' });
  }
});

router.post('/login', limitPasswordAuth, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password || typeof password !== 'string' || password.length > PASSWORD_MAX) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const normalizedEmail = normalizeEmail(email);

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || !user.password) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    await ensurePersonalOrg(user);

    await saveSession(req, res, {
      id: user.id,
      email: user.email,
      displayName: user.displayName ?? null,
      planSlug: user.planSlug || 'free',
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      createdAt: user.createdAt,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Failed to login' });
  }
});

router.post('/magic-token/request', limitMagicRequest, async (req, res) => {
  try {
    const { email, intent = 'login' } = req.body;

    if (!email || !emailRegex.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    if (!isResendConfigured() && !shouldLogCodes()) {
      return res.status(503).json({ error: 'Email sign-in is not configured' });
    }

    const normalizedEmail = normalizeEmail(email);
    const { sixDigitCode, linkToken, expiresAt } = await issueMagicTokens(normalizedEmail);

    const marketingUrl = (
      process.env.MARKETING_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5174'
    ).replace(/\/$/, '');
    const loginPath = intent === 'register' ? '/register' : '/login';
    const loginUrl = `${marketingUrl}${loginPath}?token=${linkToken}`;

    try {
      await sendMagicLinkEmail({
        to: normalizedEmail,
        loginUrl,
        code: sixDigitCode,
        expiresMinutes: Math.round(TOKEN_TTL_MS / 60000),
      });
    } catch (emailError) {
      console.error('Failed to send magic link email:', emailError);
      if (!shouldLogCodes()) {
        throw emailError;
      }
    }

    if (shouldLogCodes()) {
      console.log('\n=== MAGIC TOKEN ===');
      console.log(`Email: ${normalizedEmail}`);
      console.log(`6-Digit Code: ${sixDigitCode}`);
      console.log(`Login Link: ${loginUrl}`);
      console.log(`Link Token: ${linkToken}`);
      console.log(`Expires at: ${expiresAt.toISOString()}`);
      console.log('===================\n');
    }

    res.json({
      message: 'If that email is valid, we sent a sign-in link and code.',
    });
  } catch (error) {
    console.error('Magic token request error:', error);
    res.status(500).json({ error: 'Failed to send sign-in email' });
  }
});

router.post('/magic-token/login', limitMagicLogin, async (req, res) => {
  try {
    const token = normalizeToken(req.body.token);

    if (!token) {
      return res.status(400).json({ error: 'Token is required' });
    }

    const magicToken = await findMagicToken(token, req.body.email);
    if (magicToken?.error) {
      return res.status(magicToken.status).json({ error: magicToken.error });
    }

    if (!magicToken) {
      return res.status(401).json({ error: 'Invalid or expired sign-in link' });
    }

    if (magicToken.expiresAt < new Date()) {
      await prisma.magicToken.deleteMany({ where: { id: magicToken.id } });
      return res.status(401).json({ error: 'Sign-in link has expired' });
    }

    // One use: the code and the link from the same email are both spent.
    await prisma.magicToken.deleteMany({ where: { email: magicToken.email } });

    await completeMagicLogin(req, res, magicToken.email);
  } catch (error) {
    console.error('Magic token login error:', error);
    res.status(500).json({ error: 'Failed to sign in' });
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to logout' });
    }
    res.clearCookie('connect.sid', { domain: process.env.COOKIE_DOMAIN || undefined, path: '/' });
    res.json({ message: 'Logged out successfully' });
  });
});

/** GET /api/auth/csrf — the token the dashboard sends in X-CSRF-Token (null when signed out). */
router.get('/csrf', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session?.userId) return res.json({ csrfToken: null });
  res.json({ csrfToken: issueCsrfToken(req.session) });
});

router.get('/me', async (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: req.session.userId },
      select: userSelect,
    });

    if (!user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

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

    const orgs = await Promise.all(
      memberships.map(async (m) => {
        const planSlug = m.organization.planSlug || 'free';
        const seatLimit = await resolveOrgSeatLimit(m.organization);
        return {
          id: m.organization.id,
          name: m.organization.name,
          slug: m.organization.slug,
          isPersonal: m.organization.isPersonal,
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

    res.json({
      user: publicUser({
        ...user,
        orgs,
        hasPassword,
        currentPasswordRequired: needsCurrentPassword(hasPassword, req.session),
      }),
      orgs,
    });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Failed to get user' });
  }
});

router.patch('/me', async (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    if (!req.body || !Object.prototype.hasOwnProperty.call(req.body, 'displayName')) {
      return res.status(400).json({ error: 'displayName is required' });
    }

    // Email and other fields are intentionally not updatable here.
    const normalized = normalizeDisplayName(req.body.displayName);
    if (!normalized.ok) {
      return res.status(400).json({ error: normalized.error });
    }

    const user = await prisma.user.update({
      where: { id: req.session.userId },
      data: { displayName: normalized.value },
      select: userSelect,
    });

    res.json({ user: publicUser(user) });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

/**
 * PUT /api/auth/password — set a password, or change it.
 * Body: { newPassword, currentPassword? }. The current password is needed when one exists,
 * except within 15 minutes of signing in with an emailed code or link (forgotten password).
 * Other sessions of this user are signed out; this one stays.
 */
router.put('/password', limitPasswordChange, async (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  try {
    const { newPassword, currentPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < PASSWORD_MIN) {
      return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN} characters` });
    }
    if (newPassword.length > PASSWORD_MAX) {
      return res.status(400).json({ error: `Password must be ${PASSWORD_MAX} characters or fewer` });
    }

    const user = await prisma.user.findUnique({
      where: { id: req.session.userId },
      select: { id: true, password: true },
    });
    if (!user) return res.status(401).json({ error: 'Not authenticated' });

    if (needsCurrentPassword(Boolean(user.password), req.session)) {
      const ok =
        typeof currentPassword === 'string' &&
        currentPassword.length <= PASSWORD_MAX &&
        (await bcrypt.compare(currentPassword, user.password));
      if (!ok) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });
    await prisma.$executeRaw`DELETE FROM "session" WHERE (sess::jsonb ->> 'userId') = ${user.id} AND sid <> ${req.sessionID}`;

    // The emailed sign-in has been used for its one reset; the next change needs this password.
    req.session.authMethod = 'password';
    req.session.save(() => {
      res.json({ ok: true, hasPassword: true, currentPasswordRequired: true });
    });
  } catch (error) {
    console.error('Set password error:', error);
    res.status(500).json({ error: 'Failed to set password' });
  }
});

/**
 * DELETE /api/auth/me — delete your own account and personal workspace.
 * Body: { confirmEmail } must match the account email.
 */
router.delete('/me', limitPasswordAuth, async (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.session.userId },
      select: { id: true, email: true },
    });
    if (!user) return res.status(401).json({ error: 'Not authenticated' });
    if (normalizeEmail(req.body?.confirmEmail) !== user.email) {
      return res.status(400).json({ error: 'Type your email address to confirm' });
    }
    await deleteUserAccount(user.id);
    req.session.destroy(() => {
      res.clearCookie('connect.sid', { domain: process.env.COOKIE_DOMAIN || undefined, path: '/' });
      res.json({ ok: true });
    });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : 'Failed to delete account',
      blockingOrgs: error.blockingOrgs || undefined,
    });
  }
});

export default router;
