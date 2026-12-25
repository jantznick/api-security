# Stripe + admin plans setup

Billing is **user-level** (one subscription per account). When a plan is **assigned** (Stripe webhook or Admin → Users), the catalog `Plan` limits are **snapshotted onto the user's personal Organization** (`planSlug`, `endpointLimit`, `seatLimit`, `planAssignedAt`) and copied onto each service’s `endpointLimit`. Editing a Plan in Admin updates the **catalog only** — existing orgs keep their snapshotted limits until you re-assign.

Plan **names, prices, endpoint/seat caps, Stripe Price IDs, and contact-sales flags** are editable in the **Admin** dashboard (`/admin`) for the user whose email is `ADMIN_EMAIL`.

Defaults (migration seed): **Free** (25 endpoints, 3 seats, $0) and **Pro** (500 endpoints, unlimited seats, $29.00 display placeholder until Nick sets real cents / `stripePriceId`). Add **Enterprise** (or any other plan) from Admin → **Add plan** / **Add Enterprise**.

Helpers: `backend/lib/plans.js` (`applyPlanToUser`, `applyPlanToOrganization`, org limit resolvers). Design: [ORG_PLAN_LIMITS.md](./old/ORG_PLAN_LIMITS.md).

---

## 1. Settings

`ADMIN_EMAIL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_PRO`: which and where is in
[deploy/railway/README.md](../deploy/railway/README.md#variables). `/admin` opens for the account with exactly
`ADMIN_EMAIL`, once that address is confirmed with an emailed code. `STRIPE_PRICE_PRO` is only used when the Pro plan
has no Price ID in Admin → Plans. `CONTACT_SALES_URL` or `CONTACT_SALES_EMAIL` replace our own contact form; leave
them out, or the Leads tab stays empty.

Without `STRIPE_SECRET_KEY`, `POST /api/billing/checkout` and `/portal` answer **503**; plans and limits work.

---

## 2. Stripe Dashboard

1. Create a [Stripe](https://dashboard.stripe.com) account (start in **Test mode**).
2. **Products** → create **Pro** (Free is app-default, usually no Stripe product).
3. Add a **recurring monthly Price**; copy `price_…`.
4. Paste that ID into Admin → Plans → Pro → `stripePriceId` (or set `STRIPE_PRICE_PRO`).
5. **Developers → Webhooks → Add endpoint**:
   - URL: `https://api.apiglimpse.com/api/billing/webhook`
   - Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
6. Copy the webhook **Signing secret** → `STRIPE_WEBHOOK_SECRET`.

---

## 3. Admin UI — add & edit plans

1. Set `ADMIN_EMAIL` to your user email.
2. Sign in at `https://app.apiglimpse.com`.
3. Open **Admin** in the nav (only visible when `user.isAdmin`).
4. Open the **Plans** tab.
5. Edit Free/Pro **endpoint limits** and **monthly price (cents)**; set Pro **Stripe Price ID**.
6. To add another self-serve plan: **Add plan** → set slug/name/limits/price/`stripePriceId` → **Save plans**.
7. To add Enterprise (contact sales): **Add Enterprise** (or Add plan + check **Contact sales**) → optional Contact URL → **Save plans**.

### Contact-sales / Enterprise flow

1. Plan has **Contact sales** checked → Checkout is disabled for that slug.
2. Billing + marketing pricing show **Contact sales**, which opens a short form (name, email, company, message).
3. Each one lands in Admin → **Leads** and in the admin's mailbox ([Leads](../deploy/railway/README.md#leads)).
4. After you close a deal, open Admin → **Users** → **Assign plan** → `enterprise` (syncs their service endpoint limits).

Optional: set plan **Contact URL** only if you want an external override; the in-app form is the default CTA.

---

## 4. API surface

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/billing/plans` | Public | Active plans only (includes `contactSales` / `contactUrl`) |
| GET | `/api/billing/me` | Session | Plan, usage, limits, checkout/portal flags |
| POST | `/api/billing/contact-sales` | Public | Submit Enterprise / contact-sales lead form |
| POST | `/api/billing/checkout` | Session | Checkout Session URL (400 if contact-sales; 503 if no secret) |
| POST | `/api/billing/portal` | Session | Customer Portal URL |
| POST | `/api/billing/webhook` | Stripe sig | Raw body; mounted before JSON parser in `server.js` |
| GET | `/api/admin/overview` | Admin | SaaS KPIs: users, MRR estimate, usage, signup trend |
| GET | `/api/admin/users` | Admin | Paginated user directory (`?q=&plan=&limit=&offset=`) |
| GET | `/api/admin/leads` | Admin | People who wrote to us; one with messages and notes at `/api/admin/leads/:id` |
| PUT | `/api/admin/users/:id/plan` | Admin | Manually assign plan (Enterprise after sales) |
| GET/PUT | `/api/admin/plans` | Admin | Create/edit limits / prices / `stripePriceId` / contact-sales |

Dashboard: **`/admin`** (owner overview + plans) and **`/billing`** (user billing UI).

---

## 5. After deploy checklist

- [ ] `ADMIN_EMAIL` set; `/admin` visible  
- [ ] Plans seeded / edited; Enterprise added if desired  
- [ ] Test mode keys set  
- [ ] Webhook endpoint + secret  
- [ ] Test Checkout from `/billing` for Pro  
- [ ] Confirm Contact sales form on `/billing` + marketing `/pricing`  
- [ ] Confirm lead appears in Admin → Leads  
- [ ] Confirm org + service `endpointLimit` (and org `seatLimit`) snapshot after subscribe / admin assign  
- [ ] Confirm Admin → Plans save does **not** change existing org limits until re-assign  
