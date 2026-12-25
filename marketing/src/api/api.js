/**
 * Local dev: empty VITE_API_URL → Vite proxy `/api` → core.
 * Production: set VITE_API_URL to the public core origin
 * (e.g. https://api.apiglimpse.com). Appends `/api` unless already present.
 */
function resolveApiBase() {
  const raw = (import.meta.env.VITE_API_URL || '').trim();
  if (!raw) return '/api';
  const base = raw.replace(/\/$/, '');
  return base.endsWith('/api') ? base : `${base}/api`;
}

const API_BASE = resolveApiBase();

export function hasConfiguredApiUrl() {
  return Boolean((import.meta.env.VITE_API_URL || '').trim());
}

// CSRF: signed-in writes send the session's token (GET /auth/csrf). Cleared when the
// session changes (sign-in, sign-out), and fetched again once if the server says it is stale.
let csrfToken = null;

async function loadCsrfToken() {
  try {
    const r = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
    csrfToken = r.ok ? (await r.json()).csrfToken || null : null;
  } catch {
    csrfToken = null;
  }
  return csrfToken;
}

async function request(endpoint, options = {}, retried = false) {
  const method = String(options.method || 'GET').toUpperCase();
  const isWrite = method !== 'GET' && method !== 'HEAD';
  const token = isWrite ? csrfToken || (await loadCsrfToken()) : null;
  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-CSRF-Token': token } : {}),
      ...options.headers,
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed' }));
    if (response.status === 403 && error.code === 'CSRF_INVALID' && isWrite && !retried) {
      csrfToken = null;
      return request(endpoint, options, true);
    }
    const err = new Error(error.error || 'Request failed');
    err.status = response.status;
    err.code = error.code;
    throw err;
  }
  if (isWrite && endpoint.startsWith('/auth/')) csrfToken = null;
  if (response.status === 204) return null;
  return response.json();
}

export const authAPI = {
  register: (email, password) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify({ email, password }) }),
  login: (email, password) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  requestMagicToken: (email, intent = 'login') =>
    request('/auth/magic-token/request', {
      method: 'POST',
      body: JSON.stringify({ email, intent }),
    }),
  /** 6-digit codes need the email they were sent to; long link tokens work alone. */
  loginWithMagicToken: (token, email) =>
    request('/auth/magic-token/login', {
      method: 'POST',
      body: JSON.stringify(email ? { token, email } : { token }),
    }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
};

/** Public plan catalog — W3/W4 contract. */
export const billingAPI = {
  plans: () => request('/billing/plans'),
  contactSales: (body = {}) =>
    request('/billing/contact-sales', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

/** Adds one to a daily total (see lib/track.js). Never throws; nothing waits for it. */
export function sendFunnel(body) {
  fetch(`${API_BASE}/funnel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => {});
}
