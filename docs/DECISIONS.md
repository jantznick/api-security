# Decisions

Record of POC defaults and why.

## Product: observe → inventory → risk (not firewall-first)

Wallarm-style API firewall is a **future optional enforcement backend** (feed it generated OpenAPI). The POC centers discovery: capture → process → persist inventory/signals.

## Self-hosted agent first

~~Traceable-style customer agent.~~ **Superseded:** product path is **hosted multi-tenant agent** (Noname-style). Customers point middleware at our collector. Customer-hosted agent is an explicit non-goal. See [PRODUCTIZATION.md](./old/PRODUCTIZATION.md).

## Separate ingest from core

| Surface | Auth | Role |
| --- | --- | --- |
| Core | Session cookie | Humans, dashboard reads, project/API key management |
| Ingest | API key | Machine writes from agent |

Same Postgres. Two Express entrypoints so ingest stays independently scalable/securable when productizing.

In production the **agent is public**; **ingest is private** (127.0.0.1 inside the same process). Middleware never calls ingest. The agent validates keys via ingest introspect (cached) before accepting samples, and keeps **per-project** aggregators.

Prisma schema lives in `backend/prisma/` and is shared. Two generators (`client` + `ingestClient`) ensure `prisma generate` populates both packages’ `node_modules` — a single default generate only lands under backend and leaves ingest with an uninitialized client.

## Migrations run before a new version starts

`server/release.js` runs `prisma migrate deploy` before the new version gets traffic: on Railway as the pre-deploy command, on the home copy when the container starts. If it fails, the old version stays up. Migrations only add, so an older version keeps working. Nothing deploys on a merge. Local/dev still uses `npx prisma migrate deploy` once when bringing up Postgres.

## Fail-open middleware

Discovery must never take down the customer app. Sensor catches errors, uses a circuit breaker, and drops samples if the agent is unreachable.

## No raw traffic storage

Postgres holds schemas, counters, and signal tags only. Samples exist briefly in agent memory. Middleware redacts secrets before leave-app.

## Path templating heuristics (not ML)

Stable templates via UUID / numeric / hex / email / opaque-token classifiers plus a static vocabulary so `/users/1` and `/users/2` collapse without turning `/api/v1/health` into noise.

## Schema merge that converges

Required = intersection across observations; types widen to unions; property fan-out capped. Agent merges in memory before upsert; ingest stores the latest merged fragment.

## Vacation-home auth & DX

Email/password + magic link (6-digit + UUID), `express-session` + `connect-pg-simple`, Vite + React + Tailwind v4, Docker for Postgres (+ agent here), `npm run dev` for app processes. Borrowed so effort stays on the agent.

## Node/JS ESM for the agent (POC)

Same language as middleware/shared for one envelope type and fast iteration. Revisit Go only if CPU becomes the bottleneck.

## Protect mode deferred

Blocking is designed for (local policy cache, fail-open default) but **not implemented** in v0. See [PROTECT_MODE.md](./old/PROTECT_MODE.md).

## Out of scope for v0

- Runtime blocking / ModSecurity / Wallarm in-path
- eBPF, Java/.NET agents, Envoy filters
- Storing or replaying full traffic
- Fancy ML classifiers
- Multi-region SaaS control plane
- OpenAPI export (stretch; not required for demo)

## Multi-seat SaaS hierarchy (planned)

Soft launch stays **User → Project**. Next tenancy model (not shipped yet): **Organization → Project → Service**, with org-scoped RBAC and billing moving to the org. Plan of record: [SAAS_PLAN.md](./old/SAAS_PLAN.md). Do not invent a second hierarchy in ad-hoc PRs.

## Gateway discovery: Nginx / Kong first (SF5)

**Decision (Nick, 2026-08-26):** Prefer **Nginx (OpenResty Lua)** or **Kong** at the edge for discovery without per-app SDKs. A Node reverse-proxy sidecar (`@apiglimpse/gateway-proxy`) remains available for local/dev and non-Lua shops.

**Why:** Matches how enterprise traffic already flows; easier install story for platform teams; same envelope v1 as app connectors.

**Topology:** Callers send `X-Service-Name`, and the called service lists those names in `API_SENSOR_CALLERS` (since 2026-12-25; a name that isn't listed never leaves the app). UA-only is fallback noise.

**Non-goals for v1:** Full body capture at the gateway, blocking inside Kong/Nginx (use an external WAF).

## Alerts are sent by the core API once a minute, not by ingest

Ingest finds the problem; the core API looks once a minute who has something new to hear. So messages can wait and be
bundled, and a slow Slack never slows the collector. Each person and the Slack channel have their own memory of what they
were told (`AlertTold`). Emails stop at 70 a day, all kinds counted, because Resend's free plan ends at 100 and sign-in codes
come first. The rules are in the product definition, part 4; the numbers are constants at the top of `backend/lib/alerts.js`.

A Slack address is a secret (who has it can post), so it is stored encrypted. An alert email goes only to a confirmed address
of someone in the team: a password sign-up proves nothing about the address, and we must not write to strangers.

Which plans have Slack is a setting of the plan (`Plan.slackAlerts`, on the Plans tab of `/admin`), copied to the organization
like the other limits. Email is in every plan.

## Sign-in rules travel with the answer to every message

What a customer says about sign-ins (`Service.signInRules`, ticket 37) comes back in the answer to `/v1/samples`. No second
address, no timer, and it also works on hosts where nothing runs between requests. The collector keeps a key for a minute, so a
change needs about that long. An app that heard nothing for 15 seconds asks again when a request comes, and judges it after the
answer, so the first call in a quiet app is right too. Traceable's Java agent (30 seconds) and Unleash's Node SDK (15) ask on a
timer; we don't, because some hosts stop timers between requests and a silent app would keep sending. Until an app has its first rules every caller is "unsure": a restart must not make a false alarm.

After a change, the kinds on the endpoint pages are counted afresh, and signed-in answers from before it don't count as proof that
a sign-in went missing. Otherwise marking a visitor cookie as "not a sign-in" would itself look like a lost sign-in.
