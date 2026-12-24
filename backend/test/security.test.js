/**
 * Unit tests for auth/security helpers (no DB).
 * Run: cd backend && npm test
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { hashCode, hashLinkToken, isSixDigitCode, timingSafeEqualHex } from '../lib/magicTokens.js';
import { isPrivateAddress, webhookUrlProblem } from '../lib/outboundUrl.js';
import { createLimiter } from '../lib/rateLimit.js';
import { isAdminUser } from '../lib/admin.js';
import { needsCurrentPassword, EMAIL_SIGNIN_RESET_WINDOW_MS } from '../lib/passwordPolicy.js';
import { csrfProblem, issueCsrfToken } from '../lib/csrf.js';

describe('magic token hashing', () => {
  it('binds codes to the email (case-insensitive) and never stores the raw code', () => {
    const a = hashCode('Ann@Example.com', '123456');
    assert.equal(a, hashCode('ann@example.com', '123456'));
    assert.notEqual(a, hashCode('bob@example.com', '123456'));
    assert.ok(!a.includes('123456'));
    assert.notEqual(hashLinkToken('123456'), hashCode('ann@example.com', '123456'));
  });
  it('recognises 6-digit codes only', () => {
    assert.ok(isSixDigitCode('012345'));
    assert.ok(!isSixDigitCode('12345'));
    assert.ok(!isSixDigitCode('2b1c1b8e-5f1e-4c69-9d5e-2a3b4c5d6e7f'));
  });
  it('compares hex hashes safely', () => {
    const h = hashLinkToken('x');
    assert.ok(timingSafeEqualHex(h, h));
    assert.ok(!timingSafeEqualHex(h, hashLinkToken('y')));
    assert.ok(!timingSafeEqualHex(h, 'ab'));
  });
});

describe('outbound URL guard', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    delete process.env.ALLOW_PRIVATE_WEBHOOKS;
    process.env.NODE_ENV = 'production';
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it('flags private, loopback and link-local addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.50', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', '::ffff:10.0.0.1']) {
      assert.ok(isPrivateAddress(ip), ip);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) {
      assert.ok(!isPrivateAddress(ip), ip);
    }
  });
  it('rejects internal webhook URLs and plain http in production', () => {
    assert.ok(webhookUrlProblem('http://example.com/hook'));
    assert.ok(webhookUrlProblem('https://localhost/hook'));
    assert.ok(webhookUrlProblem('https://169.254.169.254/latest'));
    assert.ok(webhookUrlProblem('https://user:pw@example.com/'));
    assert.ok(webhookUrlProblem('ftp://example.com/'));
    assert.equal(webhookUrlProblem('https://hooks.slack.com/services/x'), null);
  });
  it('can be relaxed for private test installs', () => {
    process.env.ALLOW_PRIVATE_WEBHOOKS = 'true';
    assert.equal(webhookUrlProblem('http://192.168.1.10/hook'), null);
  });
});

describe('rate limiter', () => {
  it('blocks after max hits in the window', () => {
    const l = createLimiter({ windowMs: 60_000, max: 3 });
    assert.ok(l.hit('k').ok);
    assert.ok(l.hit('k').ok);
    assert.ok(l.hit('k').ok);
    const r = l.hit('k');
    assert.ok(!r.ok);
    assert.ok(r.retryAfterSec > 0);
    assert.ok(l.hit('other').ok);
  });
});

describe('admin check', () => {
  it('needs ADMIN_EMAIL and a verified email', () => {
    process.env.ADMIN_EMAIL = 'owner@example.com';
    assert.ok(!isAdminUser({ email: 'owner@example.com', emailVerifiedAt: null }));
    assert.ok(isAdminUser({ email: 'Owner@example.com', emailVerifiedAt: new Date() }));
    assert.ok(!isAdminUser({ email: 'x@example.com', emailVerifiedAt: new Date() }));
  });
});

describe('password change rules', () => {
  const now = 1_000_000_000;
  it('needs no current password when none is set', () => {
    assert.equal(needsCurrentPassword(false, {}), false);
  });
  it('needs the current password after a password sign-in', () => {
    assert.equal(needsCurrentPassword(true, { authMethod: 'password', authAt: now }, now), true);
    assert.equal(needsCurrentPassword(true, {}, now), true);
  });
  it('lets a fresh emailed sign-in replace a forgotten password, for a short time only', () => {
    assert.equal(needsCurrentPassword(true, { authMethod: 'email', authAt: now - 60_000 }, now), false);
    assert.equal(
      needsCurrentPassword(true, { authMethod: 'email', authAt: now - EMAIL_SIGNIN_RESET_WINDOW_MS }, now),
      true,
    );
  });
  it('does not treat an invite link as proof of email', () => {
    assert.equal(needsCurrentPassword(true, { authMethod: 'invite', authAt: now }, now), true);
  });
});

describe('CSRF check', () => {
  const allowed = ['https://app.example.com', 'https://example.com'];
  const session = { userId: 'u1', csrfToken: 'tok-123' };
  it('lets reads through', () => {
    assert.equal(csrfProblem({ method: 'GET', origin: 'https://evil.test', session }, allowed), null);
  });
  it('refuses writes from other origins, signed in or not', () => {
    assert.equal(csrfProblem({ method: 'POST', origin: 'https://evil.test' }, allowed).code, 'CSRF_ORIGIN');
    assert.equal(csrfProblem({ method: 'POST', origin: 'null', session, token: 'tok-123' }, allowed).code, 'CSRF_ORIGIN');
  });
  it('needs the session token for signed-in writes', () => {
    assert.equal(csrfProblem({ method: 'DELETE', origin: allowed[0], session }, allowed).code, 'CSRF_INVALID');
    assert.equal(csrfProblem({ method: 'POST', origin: allowed[0], session, token: 'tok-12' }, allowed).code, 'CSRF_INVALID');
    assert.equal(csrfProblem({ method: 'POST', session: { userId: 'u1' }, token: '' }, allowed).code, 'CSRF_INVALID');
    assert.equal(csrfProblem({ method: 'POST', origin: allowed[0], session, token: 'tok-123' }, allowed), null);
  });
  it('leaves signed-out requests without an Origin alone (curl, servers)', () => {
    assert.equal(csrfProblem({ method: 'POST' }, allowed), null);
  });
  it('creates one token per session', () => {
    const s = {};
    const t = issueCsrfToken(s);
    assert.ok(t.length >= 40);
    assert.equal(issueCsrfToken(s), t);
  });
});
