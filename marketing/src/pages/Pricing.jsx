import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { billingAPI, hasConfiguredApiUrl } from '../api/api';
import { useAuthModal } from '../context/AuthModalContext';
import { ContactModal } from '../components/ContactForm';

/** Shown only if the plan list can't be loaded, so no prices here: those come from the API. */
const FALLBACK_PLANS = [
  { id: 'free', name: 'Free', description: 'See what your API serves, at no cost.' },
  { id: 'pro', name: 'Pro', description: 'Higher endpoint limits for growing APIs.' },
  {
    id: 'enterprise',
    slug: 'enterprise',
    name: 'Enterprise',
    contactSales: true,
    description: 'For larger teams. Limits, terms and rollout help agreed with you.',
  },
];

/** What each plan is for, when the catalog has no description of its own. */
const BLURBS = {
  free: 'See what your API serves, at no cost.',
  pro: 'Higher limits for growing APIs and bigger teams.',
};

function limits(plan) {
  if (plan.contactSales) return ['Endpoint and seat limits set for you', 'Help with rollout', 'Terms agreed with sales'];
  const out = [];
  if (plan.endpointLimit) out.push(`${plan.endpointLimit} endpoints per service`);
  else if (plan.endpointLimit === null && plan.priceCentsMonthly !== null) out.push('Unlimited endpoints');
  if (plan.seatLimit) out.push(`Up to ${plan.seatLimit} team members`);
  else if (plan.seatLimit === null && plan.priceCentsMonthly !== null) out.push('Unlimited team members');
  out.push('Sensitive-field flags', 'OpenAPI export');
  return out;
}

function formatPrice(plan) {
  if (plan.contactSales) return 'Custom';
  if (typeof plan.priceCentsMonthly !== 'number') return null;
  if (plan.priceCentsMonthly === 0) return '$0';
  const dollars = plan.priceCentsMonthly / 100;
  return `$${dollars % 1 === 0 ? dollars.toFixed(0) : dollars.toFixed(2)}`;
}

function normalizePlans(data) {
  const list = Array.isArray(data?.plans) ? data.plans : Array.isArray(data) ? data : [];
  return list.map((p) => ({
    id: p.slug || p.id || p.name,
    slug: p.slug || p.id,
    name: p.name || p.slug || 'Plan',
    endpointLimit: p.endpointLimit ?? p.limit ?? null,
    description: p.description || null,
    priceCentsMonthly:
      typeof p.priceCentsMonthly === 'number' ? p.priceCentsMonthly : null,
    seatLimit: p.seatLimit ?? null,
    hasStripePrice: Boolean(p.hasStripePrice),
    contactSales: Boolean(p.contactSales),
  }));
}

export default function Pricing() {
  const { openAuth } = useAuthModal();
  const [plans, setPlans] = useState(FALLBACK_PLANS);
  const [loading, setLoading] = useState(hasConfiguredApiUrl());
  const [contactPlan, setContactPlan] = useState(null);

  useEffect(() => {
    if (!hasConfiguredApiUrl()) {
      setPlans(FALLBACK_PLANS);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    billingAPI
      .plans()
      .then((data) => {
        if (cancelled) return;
        const next = normalizePlans(data);
        if (next.length > 0) {
          setPlans(next);
        } else {
          setPlans(FALLBACK_PLANS);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setPlans(FALLBACK_PLANS);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page-shell py-16 sm:py-24">
      <p className="section-eyebrow anim-rise">Pricing</p>
      <h1 className="anim-rise-delay-1 section-title mt-3 max-w-2xl text-4xl sm:text-5xl">
        Start free. Pay when your API grows.
      </h1>
      <p className="anim-rise-delay-2 mt-5 max-w-2xl text-lg leading-relaxed text-muted">
        Plans are sized by how many endpoints we find in each service. No card
        needed to start.
      </p>

      {loading ? (
        <p className="mt-16 text-muted">Loading plans…</p>
      ) : (
        <ul className="anim-rise-delay-3 mt-14 grid gap-6 lg:grid-cols-3">
          {plans.map((plan) => {
            const price = formatPrice(plan);
            const paid = plan.priceCentsMonthly > 0;
            return (
              <li key={plan.id} className="flex flex-col border border-line bg-surface p-7">
                <h2 className="font-display text-2xl font-bold tracking-tight text-ink">
                  {plan.name}
                </h2>
                {price ? (
                  <p className="mt-3 font-display text-3xl font-bold tracking-tight text-ink">
                    {price}
                    {paid ? (
                      <span className="ml-1 font-sans text-base font-normal text-muted">
                        a month
                      </span>
                    ) : null}
                  </p>
                ) : null}
                <p className="mt-3 text-[0.975rem] leading-relaxed text-muted">
                  {plan.description || BLURBS[plan.slug]}
                </p>
                <ul className="mt-6 space-y-2.5 text-[0.95rem] text-ink-soft">
                  {limits(plan).map((l) => (
                    <li key={l} className="border-l-2 border-signal/40 pl-3">
                      {l}
                    </li>
                  ))}
                </ul>
                <div className="mt-8 flex flex-1 flex-col justify-end">
                  {plan.contactSales ? (
                    <button
                      type="button"
                      className="btn btn-primary w-full"
                      onClick={() => setContactPlan(plan)}
                    >
                      Contact sales
                    </button>
                  ) : (
                    <>
                      {paid ? (
                        <p className="mb-3 text-sm text-muted">
                          {plan.hasStripePrice
                            ? 'Sign up free, then upgrade from Billing.'
                            : 'Upgrades open soon. Start on Free today.'}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-secondary w-full"
                        onClick={() => openAuth('register')}
                      >
                        Start free
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-10 max-w-2xl text-sm leading-relaxed text-muted">
        If we change a plan later, your team keeps the limits it signed up with.
        Questions first? <Link to="/contact" className="text-link">Talk to us</Link>.
      </p>

      <ContactModal plan={contactPlan} onClose={() => setContactPlan(null)} />
    </div>
  );
}
