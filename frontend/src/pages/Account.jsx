import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { authAPI } from '../api/api';
import useAuthStore from '../store/authStore';
import AppLayout from '../components/AppLayout';
import PageHeader from '../components/PageHeader';
import Card from '../components/Card';
import Button from '../components/Button';
import CreateOrgForm from '../components/CreateOrgForm';
import FormField, { inputClassName } from '../components/FormField';
import { DOCS_URL, loginUrl } from '../lib/urls';
import { useActiveOrg } from '../hooks/useActiveOrg';

const SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'security', label: 'Security' },
  { id: 'organizations', label: 'Organizations' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'shortcuts', label: 'Shortcuts' },
];

function formatDate(value) {
  if (!value) return null;
  try {
    return new Date(value).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return null;
  }
}

function planLabel(slug) {
  if (!slug) return 'Free';
  const s = String(slug);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function roleLabel(orgOrRole) {
  if (orgOrRole && typeof orgOrRole === 'object') {
    if (orgOrRole.roleName) return orgOrRole.roleName;
    const role = orgOrRole.role;
    if (!role) return null;
    return String(role).charAt(0).toUpperCase() + String(role).slice(1);
  }
  if (!orgOrRole) return null;
  return String(orgOrRole).charAt(0).toUpperCase() + String(orgOrRole).slice(1);
}

function sectionNavClass(active) {
  return `block w-full rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
    active
      ? 'bg-signal-50 text-signal-800'
      : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'
  }`;
}

function ProfileSection({ user, onSaved }) {
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [saving, setSaving] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    setDisplayName(user?.displayName || '');
  }, [user?.displayName, user?.id]);

  const copyEmail = async () => {
    if (!user?.email) return;
    try {
      await navigator.clipboard.writeText(user.email);
      toast.success('Email copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await authAPI.updateMe({ displayName });
      onSaved(data.user);
      toast.success('Profile saved');
    } catch (err) {
      toast.error(err?.message || 'Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  const created = formatDate(user?.createdAt);
  const dirty = (displayName || '') !== (user?.displayName || '');

  return (
    <Card className="p-6">
      <h2 className="font-display text-lg font-bold text-ink-900">Profile</h2>
      <p className="mt-1 text-sm text-ink-500">
        How you appear in API Glimpse. Email changes are not available yet.
      </p>

      <dl className="mt-6 space-y-4 text-sm">
        <div>
          <dt className="font-medium text-ink-500">Email</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-3 text-ink-900">
            <span>{user?.email || '—'}</span>
            {user?.email ? (
              <button
                type="button"
                onClick={copyEmail}
                className="cursor-pointer text-sm font-medium text-signal-600 hover:text-signal-800"
              >
                Copy
              </button>
            ) : null}
          </dd>
        </div>
        {created ? (
          <div>
            <dt className="font-medium text-ink-500">Member since</dt>
            <dd className="mt-1 text-ink-900">{created}</dd>
          </div>
        ) : null}
      </dl>

      <form onSubmit={handleSave} className="mt-6 space-y-4 border-t border-ink-100 pt-6">
        <FormField
          id="display-name"
          label="Display name"
          hint="Optional. Up to 80 characters."
        >
          <input
            id="display-name"
            type="text"
            maxLength={80}
            autoComplete="nickname"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={inputClassName}
            placeholder="Your name"
          />
        </FormField>
        <Button type="submit" disabled={saving || !dirty}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </form>

      <div className="mt-8 border-t border-ink-100 pt-4">
        <button
          type="button"
          onClick={() => setAdvancedOpen((o) => !o)}
          className="cursor-pointer text-sm font-medium text-ink-600 hover:text-ink-900"
          aria-expanded={advancedOpen}
        >
          {advancedOpen ? 'Hide advanced' : 'Advanced'}
        </button>
        {advancedOpen && user?.id ? (
          <div className="mt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-500">User ID</p>
            <p className="mt-1 break-all font-mono text-sm text-ink-700">{user.id}</p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function SecuritySection({ onLogout }) {
  return (
    <Card className="p-6">
      <h2 className="font-display text-lg font-bold text-ink-900">Security</h2>
      <p className="mt-1 text-sm text-ink-500">
        Sign out of this browser. You can sign back in with your password or an emailed code.
      </p>
      <div className="mt-6">
        <Button variant="secondary" onClick={onLogout}>
          Sign out
        </Button>
      </div>
    </Card>
  );
}

const PASSWORD_MIN = 8;

function PasswordSection({ user, onChanged }) {
  const hasPassword = Boolean(user?.hasPassword);
  const needsCurrent = hasPassword && user?.currentPasswordRequired !== false;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mismatch = confirm.length > 0 && next !== confirm;
  const canSubmit =
    !busy && next.length >= PASSWORD_MIN && next === confirm && (!needsCurrent || current.length > 0);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      await authAPI.setPassword(next, needsCurrent ? current : undefined);
      toast.success(hasPassword ? 'Password changed' : 'Password set');
      setCurrent('');
      setNext('');
      setConfirm('');
      onChanged();
    } catch (err) {
      setError(err?.message || 'Could not save password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-6">
      <h2 className="font-display text-lg font-bold text-ink-900">
        {hasPassword ? 'Change password' : 'Set a password'}
      </h2>
      <p className="mt-1 text-sm text-ink-500">
        {hasPassword
          ? needsCurrent
            ? 'Enter your current password, then the new one. Other browsers signed in to this account are signed out.'
            : 'You signed in with an emailed code, so you can choose a new password without the old one for the next few minutes.'
          : 'Your account signs in with emailed codes. Add a password to sign in with it as well.'}
      </p>
      <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3 sm:max-w-md">
        {needsCurrent ? (
          <FormField label="Current password" id="current-password">
            <input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={inputClassName}
            />
          </FormField>
        ) : null}
        <FormField
          label="New password"
          id="new-password"
          hint={`At least ${PASSWORD_MIN} characters.`}
        >
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            maxLength={200}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className={inputClassName}
          />
        </FormField>
        <FormField
          label="Confirm new password"
          id="confirm-password"
          hint={mismatch ? 'The passwords do not match.' : undefined}
        >
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            maxLength={200}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputClassName}
          />
        </FormField>
        {error ? <p className="text-sm text-danger-700">{error}</p> : null}
        <div>
          <Button type="submit" disabled={!canSubmit}>
            {busy ? 'Saving…' : hasPassword ? 'Change password' : 'Set password'}
          </Button>
        </div>
        {needsCurrent ? (
          <p className="text-xs text-ink-500">
            Forgot it? Sign out, sign in with an emailed code, then come back here.
          </p>
        ) : null}
      </form>
    </Card>
  );
}

function DeleteAccountSection({ user, onDeleted }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matches = confirm.trim().toLowerCase() === String(user?.email || '').toLowerCase();

  const onDelete = async (e) => {
    e.preventDefault();
    if (!matches) return;
    setBusy(true);
    setError('');
    try {
      await authAPI.deleteMe(confirm.trim());
      toast.success('Account deleted');
      onDeleted();
    } catch (err) {
      setError(err?.message || 'Could not delete account');
      setBusy(false);
    }
  };

  return (
    <Card className="p-6">
      <h2 className="font-display text-lg font-bold text-ink-900">Delete account</h2>
      <p className="mt-1 text-sm text-ink-500">
        Permanently deletes your account, your personal workspace and everything in it
        (services, keys, inventory). Teams you belong to keep their data. This can&apos;t be undone.
      </p>
      <form onSubmit={onDelete} className="mt-4 flex flex-col gap-3 sm:max-w-md">
        <FormField label={`Type ${user?.email || "your email"} to confirm`} id="delete-confirm">
          <input
            id="delete-confirm"
            type="email"
            autoComplete="off"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputClassName}
          />
        </FormField>
        {error ? <p className="text-sm text-danger-700">{error}</p> : null}
        <div>
          <Button type="submit" variant="danger" disabled={!matches || busy}>
            {busy ? 'Deleting…' : 'Delete my account'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function OrganizationsSection({ user }) {
  const orgs = Array.isArray(user?.orgs) ? user.orgs : [];
  const { setActiveOrgId } = useActiveOrg();
  const accountPlan = planLabel(user?.planSlug);
  const [showCreate, setShowCreate] = useState(false);

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-ink-900">Organizations</h2>
          <p className="mt-1 text-sm text-ink-500">
            Your personal workspace and team orgs. Invite teammates and manage roles from Team —
            Free plans include up to 3 seats (you count as one).
          </p>
        </div>
        {!showCreate ? (
          <Button type="button" variant="secondary" onClick={() => setShowCreate(true)}>
            Add organization
          </Button>
        ) : null}
      </div>

      {showCreate ? (
        <div className="mt-6 rounded-lg border border-ink-200 bg-ink-50/50 p-4">
          <p className="mb-3 text-sm font-medium text-ink-800">New team organization</p>
          <CreateOrgForm
            onCancel={() => setShowCreate(false)}
            onCreated={() => setShowCreate(false)}
          />
        </div>
      ) : null}

      {orgs.length > 0 ? (
        <ul className="mt-6 divide-y divide-ink-100 border-t border-ink-100">
          {orgs.map((org) => {
            const orgPlan = planLabel(org.planSlug || user?.planSlug);
            const role = roleLabel(org);
            const seats = org.seats;
            const seatText =
              seats?.limit != null
                ? `${seats.used ?? 0} / ${seats.limit} seats`
                : seats?.used != null
                  ? `${seats.used} seats`
                  : null;
            return (
              <li
                key={org.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-ink-900">
                      {org.name || 'Organization'}
                    </p>
                    {org.isPersonal ? (
                      <span className="inline-flex items-center rounded-md border border-ink-200 bg-ink-50 px-2 py-0.5 text-xs font-medium text-ink-700">
                        Personal
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-sm text-ink-500">
                    {[role, orgPlan ? `${orgPlan} plan` : null, seatText]
                      .filter(Boolean)
                      .join(' · ') || 'Member'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/orgs/${org.id}/settings`}
                    onClick={() => setActiveOrgId(org.id)}
                    className="inline-flex min-h-9 items-center rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm font-medium text-ink-800 hover:bg-ink-50"
                  >
                    Settings
                  </Link>
                  <Link
                    to={`/orgs/${org.id}/members`}
                    onClick={() => setActiveOrgId(org.id)}
                    className="inline-flex min-h-9 items-center rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm font-medium text-ink-800 hover:bg-ink-50"
                  >
                    Team
                  </Link>
                  <Link
                    to={`/orgs/${org.id}/members#roles`}
                    onClick={() => setActiveOrgId(org.id)}
                    className="inline-flex min-h-9 items-center rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm font-medium text-ink-800 hover:bg-ink-50"
                  >
                    Roles
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-6 border-t border-ink-100 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-ink-900">Personal workspace</p>
              <p className="mt-0.5 text-sm text-ink-500">
                Created automatically for your account
              </p>
            </div>
            <span className="inline-flex items-center rounded-md border border-ink-200 bg-ink-50 px-2.5 py-1 text-xs font-medium text-ink-700">
              {accountPlan}
            </span>
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/projects">
          <Button type="button" variant="secondary">
            Projects
          </Button>
        </Link>
        <Link to="/usage">
          <Button type="button" variant="secondary">
            Usage & seats
          </Button>
        </Link>
        <Link to="/billing">
          <Button type="button" variant="secondary">
            Billing
          </Button>
        </Link>
      </div>
    </Card>
  );
}

function PreferencesSection() {
  return (
    <Card className="p-6">
      <h2 className="font-display text-lg font-bold text-ink-900">Preferences</h2>
      <p className="mt-1 text-sm text-ink-500">
        Timezone and notification preferences will land here. Nothing to configure yet.
      </p>
      <div className="mt-6 rounded-lg border border-dashed border-ink-200 bg-ink-50/60 px-4 py-6 text-sm text-ink-500">
        Timezone — coming soon
      </div>
    </Card>
  );
}

function ShortcutsSection() {
  const links = [
    { to: '/usage', label: 'Usage', external: false, hint: 'Plan limits and consumption' },
    { to: '/billing', label: 'Billing', external: false, hint: 'Plan and payment settings' },
    { to: DOCS_URL, label: 'Docs', external: true, hint: 'Integration guides and reference' },
  ];

  return (
    <Card className="p-6">
      <h2 className="font-display text-lg font-bold text-ink-900">Shortcuts</h2>
      <p className="mt-1 text-sm text-ink-500">Jump to related areas of the product.</p>
      <ul className="mt-6 divide-y divide-ink-100 border-t border-ink-100">
        {links.map((item) => (
          <li key={item.label} className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="text-sm font-medium text-ink-900">{item.label}</p>
              <p className="text-sm text-ink-500">{item.hint}</p>
            </div>
            {item.external ? (
              <a
                href={item.to}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-medium text-signal-600 hover:text-signal-800"
              >
                Open
              </a>
            ) : (
              <Link
                to={item.to}
                className="text-sm font-medium text-signal-600 hover:text-signal-800"
              >
                Open
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Account() {
  const { user, setUser, logout } = useAuthStore();
  const [section, setSection] = useState('profile');

  const handleLogout = async () => {
    try {
      await authAPI.logout();
    } catch {
      /* ignore */
    }
    logout();
    window.location.assign(loginUrl());
  };

  return (
    <AppLayout>
      <PageHeader
        title="Account"
        description="Profile, security, and workspace settings."
      />

      <div className="mt-8 flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          className="flex shrink-0 gap-1 overflow-x-auto md:w-48 md:flex-col md:overflow-visible"
          aria-label="Account sections"
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`cursor-pointer whitespace-nowrap ${sectionNavClass(section === s.id)}`}
              aria-current={section === s.id ? 'page' : undefined}
            >
              {s.label}
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1">
          {section === 'profile' ? (
            <ProfileSection
              user={user}
              onSaved={(saved) => setUser({ ...user, displayName: saved?.displayName ?? null })}
            />
          ) : null}
          {section === 'security' ? (
            <div className="flex flex-col gap-6">
              <SecuritySection onLogout={handleLogout} />
              <PasswordSection
                user={user}
                onChanged={() =>
                  authAPI
                    .me()
                    .then((d) => setUser(d.user))
                    .catch(() => {})
                }
              />
              <DeleteAccountSection
                user={user}
                onDeleted={() => {
                  logout();
                  window.location.assign(loginUrl());
                }}
              />
            </div>
          ) : null}
          {section === 'organizations' ? (
            <OrganizationsSection user={user} />
          ) : null}
          {section === 'preferences' ? <PreferencesSection /> : null}
          {section === 'shortcuts' ? <ShortcutsSection /> : null}
        </div>
      </div>
    </AppLayout>
  );
}
