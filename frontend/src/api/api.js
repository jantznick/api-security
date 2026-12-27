/**
 * Local dev: empty VITE_API_URL → Vite proxy `/api` → core.
 * Production (Render): set VITE_API_URL to the public core origin
 * (e.g. https://core-xxx.up.railway.app). We append `/api` unless
 * the value already ends with it.
 */
function resolveApiBase() {
  const raw = (import.meta.env.VITE_API_URL || '').trim();
  if (!raw) return '/api';
  const base = raw.replace(/\/$/, '');
  return base.endsWith('/api') ? base : `${base}/api`;
}

const API_BASE = resolveApiBase();

/** API failure with HTTP status (billing uses 404 / 503). */
export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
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
    throw new ApiError(error.error || 'Request failed', response.status, error.code);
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
  /** Signed in already: this address is mine. */
  verifyEmail: (code) => request('/auth/verify-email', { method: 'POST', body: JSON.stringify({ code }) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  updateMe: (body) =>
    request('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
  /** Set a first password, or change it (currentPassword when the account needs it). */
  setPassword: (newPassword, currentPassword) =>
    request('/auth/password', {
      method: 'PUT',
      body: JSON.stringify(currentPassword ? { newPassword, currentPassword } : { newPassword }),
    }),
  deleteMe: (confirmEmail) =>
    request('/auth/me', { method: 'DELETE', body: JSON.stringify({ confirmEmail }) }),
};

/** Alerts of a service. Each change answers with the settings as they are then. */
export const alertsAPI = {
  get: (serviceId) => request(`/services/${serviceId}/alerts`),
  setEmail: (serviceId, userId, on) =>
    request(`/services/${serviceId}/alerts/email`, { method: 'PUT', body: JSON.stringify({ userId, on }) }),
  /** { address } or { on } */
  setSlack: (serviceId, body) =>
    request(`/services/${serviceId}/alerts/slack`, { method: 'PUT', body: JSON.stringify(body) }),
  removeSlack: (serviceId) => request(`/services/${serviceId}/alerts/slack`, { method: 'DELETE' }),
  testSlack: (serviceId) => request(`/services/${serviceId}/alerts/slack/test`, { method: 'POST' }),
  /** The link in an email, no sign-in needed */
  byLink: (token, on) => request('/alerts/off', { method: 'POST', body: JSON.stringify({ token, on }) }),
};

export const projectsAPI = {
  list: () => request('/projects'),
  /**
   * Create a Service (asService: true, default) or grouping Project.
   * Pass organizationId to target the active org (else personal org).
   * Pass projectId when adding a service under a specific project.
   */
  create: (name, { asService = true, organizationId, projectId } = {}) =>
    request('/projects', {
      method: 'POST',
      body: JSON.stringify({
        name,
        asService,
        ...(organizationId ? { organizationId } : {}),
        ...(projectId ? { projectId } : {}),
      }),
    }),
  /** Where to go after signing in. Someone without a service gets one, with its key. */
  start: (organizationId) => request('/projects/start', { method: 'POST', body: JSON.stringify({ organizationId }) }),
  countLanguage: (language) => request('/projects/uses', { method: 'POST', body: JSON.stringify({ language }) }),
  get: (projectId) => request(`/projects/${projectId}`),
  update: (projectId, body) =>
    request(`/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  delete: (projectId) => request(`/projects/${projectId}`, { method: 'DELETE' }),
  listServices: (projectId) => request(`/projects/${projectId}/services`),
  createService: (projectId, name) =>
    request(`/projects/${projectId}/services`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  getService: (projectId, serviceId) =>
    request(`/projects/${projectId}/services/${serviceId}`),
  updateService: (projectId, serviceId, body) =>
    request(`/projects/${projectId}/services/${serviceId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteService: (projectId, serviceId) =>
    request(`/projects/${projectId}/services/${serviceId}`, { method: 'DELETE' }),
  createApiKey: (projectId, serviceId, name) =>
    request(`/projects/${projectId}/services/${serviceId}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revokeApiKey: (projectId, serviceId, keyId) =>
    request(`/projects/${projectId}/services/${serviceId}/api-keys/${keyId}/revoke`, {
      method: 'POST',
    }),
  getTopologyBaseline: (projectId) => request(`/projects/${projectId}/topology/baseline`),
  putTopologyBaseline: (projectId, baseline) =>
    request(`/projects/${projectId}/topology/baseline`, {
      method: 'PUT',
      body: JSON.stringify({ baseline }),
    }),
  getTopologyObserved: (projectId) => request(`/projects/${projectId}/topology/observed`),
  getTopologyCompare: (projectId, { recordDrift = false } = {}) => {
    const qs = recordDrift ? '?recordDrift=1' : '';
    return request(`/projects/${projectId}/topology/compare${qs}`);
  },
  getTopologyEvents: (projectId, params = {}) => {
    const qs = new URLSearchParams();
    if (params.unread) qs.set('unread', '1');
    if (params.limit != null) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs}` : '';
    return request(`/projects/${projectId}/topology/events${suffix}`);
  },
  markTopologyEventsRead: (projectId, ids) =>
    request(`/projects/${projectId}/topology/events/read`, {
      method: 'POST',
      body: JSON.stringify(ids ? { ids } : {}),
    }),
};

/** Flat service routes (legacy service UUID = old project UUID). */
export const servicesAPI = {
  get: (serviceId) => request(`/services/${serviceId}`),
  update: (serviceId, body) =>
    request(`/services/${serviceId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  delete: (serviceId) => request(`/services/${serviceId}`, { method: 'DELETE' }),
  createApiKey: (serviceId, name) =>
    request(`/services/${serviceId}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revokeApiKey: (serviceId, keyId) =>
    request(`/services/${serviceId}/api-keys/${keyId}/revoke`, {
      method: 'POST',
    }),
};

export const inventoryAPI = {
  getStatus: (serviceId) => request(`/inventory/${serviceId}/status`),
  listEndpoints: (serviceId) => request(`/inventory/${serviceId}/endpoints`),
  getEndpoint: (serviceId, endpointId) =>
    request(`/inventory/${serviceId}/endpoints/${endpointId}`),
  listFindings: (serviceId) => request(`/inventory/${serviceId}/findings`),
  getFinding: (serviceId, findingId) => request(`/inventory/${serviceId}/findings/${findingId}`),
  /** body: { status: 'checking' | 'accepted' | 'open', reason?, note?, until? } */
  setFindingStatus: (serviceId, findingId, body) =>
    request(`/inventory/${serviceId}/findings/${findingId}/status`, { method: 'POST', body: JSON.stringify(body) }),
  setPublic: (serviceId, endpointId, isPublic) =>
    request(`/inventory/${serviceId}/endpoints/${endpointId}/public`, { method: 'PUT', body: JSON.stringify({ public: isPublic }) }),
  listEvents: (serviceId, params = {}) => {
    const qs = new URLSearchParams();
    if (params.unread) qs.set('unread', '1');
    if (params.limit != null) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs}` : '';
    return request(`/inventory/${serviceId}/events${suffix}`);
  },
  markEventsRead: (serviceId, ids) =>
    request(`/inventory/${serviceId}/events/read`, {
      method: 'POST',
      body: JSON.stringify(ids ? { ids } : {}),
    }),
  getTopology: (serviceId) => request(`/inventory/${serviceId}/topology`),
  /** OpenAPI 3.0 JSON document for the service inventory */
  exportOpenApi: (serviceId) => request(`/inventory/${serviceId}/openapi`),
  exportEvidence: (serviceId) => request(`/inventory/${serviceId}/evidence`),
};

/**
 * Billing contract (W3/W4) — resilient if routes are not mounted yet.
 * GET  /billing/me       → plan, usage, checkout/portal availability
 * GET  /billing/plans    → public catalog (Plan rows)
 * POST /billing/checkout → { url } (503 if Stripe not configured)
 * POST /billing/portal   → { url } (503 if Stripe not configured)
 */
export const billingAPI = {
  me: () => request('/billing/me'),
  plans: () => request('/billing/plans'),
  checkout: (body = {}) =>
    request('/billing/checkout', { method: 'POST', body: JSON.stringify(body) }),
  portal: (body = {}) =>
    request('/billing/portal', { method: 'POST', body: JSON.stringify(body) }),
  contactSales: (body = {}) =>
    request('/billing/contact-sales', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

/**
 * Usage & license (S1) — entitlement vs consumption.
 * GET /usage/me → plan, per-service endpoint quota, seats, totals
 */
export const usageAPI = {
  me: () => request('/usage/me'),
};

/**
 * Organizations — create team orgs; members, invites & custom roles.
 * POST /orgs
 * GET/PATCH/DELETE /orgs/:orgId/members[/:userId]
 * GET/POST/DELETE /orgs/:orgId/invites[/:inviteId]
 * GET/POST/PATCH/DELETE /orgs/:orgId/roles[/:roleId]
 * GET /invites/:token · POST /invites/:token/redeem
 */
export const orgsAPI = {
  create: (body) =>
    request('/orgs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  get: (orgId) => request(`/orgs/${orgId}`),
  update: (orgId, body) =>
    request(`/orgs/${orgId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  delete: (orgId, body = {}) =>
    request(`/orgs/${orgId}`, {
      method: 'DELETE',
      body: JSON.stringify(body),
    }),
  listMembers: (orgId) => request(`/orgs/${orgId}/members`),
  updateMember: (orgId, userId, body) =>
    request(`/orgs/${orgId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  /** Active API keys of all services, and who made them. Needs the key permission. */
  listKeys: (orgId) => request(`/orgs/${orgId}/keys`),
  removeMember: (orgId, userId) =>
    request(`/orgs/${orgId}/members/${userId}`, { method: 'DELETE' }),
  listInvites: (orgId) => request(`/orgs/${orgId}/invites`),
  createInvite: (orgId, body) =>
    request(`/orgs/${orgId}/invites`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revokeInvite: (orgId, inviteId) =>
    request(`/orgs/${orgId}/invites/${inviteId}`, { method: 'DELETE' }),
  listRoles: (orgId) => request(`/orgs/${orgId}/roles`),
  createRole: (orgId, body) =>
    request(`/orgs/${orgId}/roles`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateRole: (orgId, roleId, body) =>
    request(`/orgs/${orgId}/roles/${roleId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteRole: (orgId, roleId) =>
    request(`/orgs/${orgId}/roles/${roleId}`, { method: 'DELETE' }),
};

export const invitesAPI = {
  get: (token) => request(`/invites/${token}`),
  /** Sole invite acceptance path (magic-link style create/login + join). */
  redeem: (token) => request(`/invites/${token}/redeem`, { method: 'POST' }),
};

/** A plain download link: the browser sends the session cookie itself. */
export const leadsCsvUrl = () => `${API_BASE}/admin/leads.csv`;

export const adminAPI = {
  overview: () => request('/admin/overview'),
  listUsers: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.plan) qs.set('plan', params.plan);
    if (params.limit != null) qs.set('limit', String(params.limit));
    if (params.offset != null) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs}` : '';
    return request(`/admin/users${suffix}`);
  },
  assignUserPlan: (userId, planSlug) =>
    request(`/admin/users/${userId}/plan`, {
      method: 'PUT',
      body: JSON.stringify({ planSlug }),
    }),
  getUser: (userId) => request(`/admin/users/${userId}`),
  updateUserMembership: (userId, orgId, body) =>
    request(`/admin/users/${userId}/memberships/${orgId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  removeUserMembership: (userId, orgId) =>
    request(`/admin/users/${userId}/memberships/${orgId}`, { method: 'DELETE' }),
  deleteUser: (userId) => request(`/admin/users/${userId}`, { method: 'DELETE' }),
  listLeads: ({ status, today }) => request(`/admin/leads?${new URLSearchParams({ status, today })}`),
  getLead: (id) => request(`/admin/leads/${encodeURIComponent(id)}`),
  updateLead: (id, body) => request(`/admin/leads/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteLead: (id) => request(`/admin/leads/${id}`, { method: 'DELETE' }),
  addLeadNote: (id, text) => request(`/admin/leads/${id}/notes`, { method: 'POST', body: JSON.stringify({ text }) }),
  deleteLeadNote: (id, noteId) => request(`/admin/leads/${id}/notes/${noteId}`, { method: 'DELETE' }),
  listPlans: () => request('/admin/plans'),
  updatePlans: (plans) =>
    request('/admin/plans', { method: 'PUT', body: JSON.stringify({ plans }) }),
};
