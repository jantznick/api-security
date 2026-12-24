/**
 * CSRF protection for the cookie session (in addition to SameSite cookies and the CORS list).
 *
 * - Every state-changing request (not GET/HEAD/OPTIONS) that carries an Origin header must come
 *   from an allowed frontend origin. Browsers send Origin on cross-site requests, so a form or
 *   fetch from another site is refused even before a session is involved (login CSRF too).
 * - Signed-in requests must also send the session's token in X-CSRF-Token. The dashboard gets it
 *   from GET /api/auth/csrf. A custom header can't be set cross-site without passing CORS.
 * Requests with no Origin and no signed-in session (curl, server-to-server) are not affected.
 */
import crypto from 'crypto';

export const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The session's token, created on first use. */
export function issueCsrfToken(session) {
  if (!session.csrfToken) {
    session.csrfToken = crypto.randomBytes(32).toString('base64url');
  }
  return session.csrfToken;
}

function sameToken(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Returns null when the request may go ahead, else { status, code, error }. */
export function csrfProblem({ method, origin, session, token }, allowedOrigins) {
  if (SAFE_METHODS.has(String(method || '').toUpperCase())) return null;
  if (origin && !allowedOrigins.includes(origin)) {
    return { status: 403, code: 'CSRF_ORIGIN', error: 'Request origin not allowed' };
  }
  if (!session?.userId) return null;
  if (!sameToken(token, session.csrfToken)) {
    return {
      status: 403,
      code: 'CSRF_INVALID',
      error: 'Security token missing or expired. Reload the page and try again.',
    };
  }
  return null;
}

export function csrfProtection(allowedOrigins) {
  return (req, res, next) => {
    if (process.env.CSRF_PROTECTION === 'off') return next();
    const problem = csrfProblem(
      {
        method: req.method,
        origin: req.get('origin'),
        session: req.session,
        token: req.get(CSRF_HEADER),
      },
      allowedOrigins,
    );
    if (!problem) return next();
    console.warn(`[csrf] ${problem.code} ${req.method} ${req.path}`);
    res.status(problem.status).json({ error: problem.error, code: problem.code });
  };
}
