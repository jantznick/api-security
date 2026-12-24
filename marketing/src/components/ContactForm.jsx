import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { billingAPI } from '../api/api';
import { trackContact } from '../lib/track';

const input = 'w-full border border-line bg-canvas px-3 py-2.5 text-ink';

/**
 * Contact sales. Saves a lead in the app (Admin > Leads). `source` says where it was filled in:
 * marketing (pricing), contact, or landing.
 */
export default function ContactForm({ planSlug, source, onDone, children }) {
  const id = useId();
  const openedAt = useRef(Date.now());
  const [form, setForm] = useState({ name: '', email: '', company: '', message: '', website: '' });
  const [state, setState] = useState('idle'); // idle | sending | done
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setState('sending');
    setError('');
    try {
      await billingAPI.contactSales({
        ...form,
        planSlug,
        source,
        elapsedMs: Date.now() - openedAt.current,
      });
      setState('done');
      trackContact();
    } catch (err) {
      setError(err.message || 'Could not send your message. Please try again.');
      setState('idle');
    }
  };

  if (state === 'done') {
    return (
      <div role="status">
        <p className="font-display text-xl font-bold text-ink">Thanks, we have it.</p>
        <p className="mt-2 text-[0.975rem] text-muted">We’ll reply to {form.email}.</p>
        {onDone ? (
          <button type="button" className="btn btn-primary mt-6 w-full" onClick={onDone}>
            Close
          </button>
        ) : null}
      </div>
    );
  }

  const field = (key, label, props = {}) => (
    <label className="block text-sm" htmlFor={`${id}-${key}`}>
      <span className="mb-1 block font-medium text-ink">{label}</span>
      <input id={`${id}-${key}`} name={key} className={input} value={form[key]} onChange={set(key)} {...props} />
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      {field('name', 'Name', { required: true, maxLength: 200, autoComplete: 'name' })}
      {field('email', 'Work email', { required: true, type: 'email', maxLength: 320, autoComplete: 'email' })}
      {field('company', 'Company', { maxLength: 200, autoComplete: 'organization' })}
      <label className="block text-sm" htmlFor={`${id}-message`}>
        <span className="mb-1 block font-medium text-ink">What are you looking for?</span>
        <textarea
          id={`${id}-message`}
          name="message"
          rows={4}
          maxLength={5000}
          className={input}
          value={form.message}
          onChange={set('message')}
          placeholder="How many services, which stack, when you need it"
        />
      </label>
      {/* For bots: people never see or reach this field. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-website`}>Leave this empty</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[#b91c1c]">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="submit" className="btn btn-primary flex-1" disabled={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : 'Send'}
        </button>
        {children}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        We use this only to answer you. See <Link to="/privacy" className="text-link">Privacy</Link>.
      </p>
    </form>
  );
}

export function ContactModal({ plan, onClose }) {
  const titleId = useId();
  const panel = useRef(null);

  useEffect(() => {
    if (!plan) return undefined;
    const before = document.activeElement;
    panel.current?.querySelector('input')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const nodes = [...panel.current.querySelectorAll('a,button,input,textarea')].filter((n) => n.tabIndex >= 0);
      const edge = e.shiftKey ? nodes[0] : nodes[nodes.length - 1];
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? nodes[nodes.length - 1] : nodes[0]).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [plan, onClose]);

  if (!plan) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-ink/40 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panel} className="w-full max-w-md border border-line bg-canvas p-5 sm:p-6">
        <h2 id={titleId} className="mb-5 font-display text-xl font-bold text-ink">
          Contact sales
        </h2>
        <ContactForm planSlug={plan.slug || plan.id} source="marketing" onDone={onClose}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </ContactForm>
      </div>
    </div>
  );
}
