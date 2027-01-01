import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { servicesAPI } from '../api/api';
import Button from './Button';
import Card from './Card';
import FormField, { inputClassName } from './FormField';

/** What we find by ourselves, in the customer's words. The rules are in packages/shared/src/signIn.js. */
const BUILT_IN = [
  ['bearer', 'Bearer token', 'Authorization: Bearer …'],
  ['basic', 'Basic', 'Authorization: Basic …'],
  ['api_key', 'API key', 'Headers X-API-Key, X-Auth-Token, X-Access-Token and the like; api_key or access_token in the address'],
  ['cookie', 'Session cookie', 'Cookies with session, sid, auth, token, jwt and the like in their name'],
];

/** "How your users sign in": what counts as a sign-in, ours and the customer's own. Every change is saved at once. */
export default function SignInSettings({ service, onSaved }) {
  const { hash } = useLocation();
  const [place, setPlace] = useState('header');
  const [name, setName] = useState('');
  const [signIn, setSignIn] = useState(true);
  const [busy, setBusy] = useState(false);
  const rules = service?.signInRules;
  const loaded = Boolean(rules);
  const canManage = Boolean(service?.can?.manage);

  // The link on an endpoint ends in #sign-in; the card is not there yet when the page opens.
  useEffect(() => {
    if (loaded && hash === '#sign-in') document.getElementById('sign-in')?.scrollIntoView();
  }, [loaded, hash]);

  const save = async (next) => {
    setBusy(true);
    try {
      const { service: saved } = await servicesAPI.update(service.id, { signInRules: next });
      onSaved(saved);
      toast.success('Saved. Your app has it within about a minute');
      return true;
    } catch (err) {
      toast.error(err.message || 'Could not save');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const toggle = (kind, on) => save({ ...rules, off: on ? rules.off.filter((one) => one !== kind) : [...rules.off, kind] });
  const add = async (event) => {
    event.preventDefault();
    if (await save({ ...rules, names: [...rules.names, { in: place, name: name.trim(), signIn }] })) setName('');
  };

  if (!loaded) return null;
  return (
    <Card className="mt-8 p-6" id="sign-in">
      <h2 className="font-display text-lg font-semibold text-ink-900">How your users sign in</h2>
      <p className="mt-1 text-sm text-ink-500">
        This is how we tell who was signed in. Your app checks it by name. We only get the kind of sign-in, never what is in the
        header or cookie. It works with our add-ons for Express, Fastify, NestJS and Next.js.
      </p>

      <h3 className="mt-5 text-sm font-semibold text-ink-900">We know these</h3>
      <ul className="mt-2 space-y-1">
        {BUILT_IN.map(([kind, label, what]) => (
          <li key={kind}>
            <label className="flex min-h-9 items-start gap-2 py-1 text-sm text-ink-800">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={!rules.off.includes(kind)}
                disabled={busy || !canManage}
                onChange={(e) => toggle(kind, e.target.checked)}
              />
              <span className="min-w-0 break-words">
                {label} <span className="text-ink-500">{what}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-ink-500">Switched off, we say “unsure” when we see it. “Unsure” is never a finding by itself.</p>

      <h3 className="mt-5 text-sm font-semibold text-ink-900">Your own</h3>
      <p className="mt-1 text-sm text-ink-500">These go before ours.</p>
      {rules.names.length ? (
        <ul className="mt-2 divide-y divide-ink-100 rounded-lg border border-ink-200">
          {rules.names.map((rule) => (
            <li key={`${rule.in} ${rule.name}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <span className="min-w-0 break-words text-ink-800">
                {rule.in === 'cookie' ? 'Cookie' : 'Header'} <code className="break-all font-mono">{rule.name}</code>{' '}
                {rule.signIn ? 'is a sign-in' : 'is not a sign-in'}
              </span>
              {canManage ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  aria-label={`Remove ${rule.name}`}
                  onClick={() => save({ ...rules, names: rules.names.filter((one) => one !== rule) })}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-600">None yet.</p>
      )}
      {canManage ? (
        <form onSubmit={add} className="mt-4 grid items-end gap-3 sm:grid-cols-[auto_1fr_auto_auto]">
          <FormField id="sign-in-place" label="Where">
            <select id="sign-in-place" value={place} onChange={(e) => setPlace(e.target.value)} className={inputClassName}>
              <option value="header">Header</option>
              <option value="cookie">Cookie</option>
            </select>
          </FormField>
          <FormField id="sign-in-name" label="Exact name">
            <input
              id="sign-in-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClassName}
              placeholder={place === 'header' ? 'X-Telegram-Init-Data' : 'visitor_token'}
              maxLength={100}
              autoComplete="off"
              spellCheck={false}
              required
            />
          </FormField>
          <FormField id="sign-in-is" label="This is">
            <select id="sign-in-is" value={signIn ? 'yes' : 'no'} onChange={(e) => setSignIn(e.target.value === 'yes')} className={inputClassName}>
              <option value="yes">a sign-in</option>
              <option value="no">not a sign-in</option>
            </select>
          </FormField>
          <Button type="submit" disabled={busy || !name.trim()}>
            Add
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-ink-500">People who manage this service can change this.</p>
      )}
    </Card>
  );
}
