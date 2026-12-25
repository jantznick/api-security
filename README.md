# API Glimpse

Traffic-based **observe → inventory → risk**: language/gateway **connectors** sample live traffic, API Glimpse cloud builds inventory, and the dashboard shows endpoints, schemas, and signals.

**Brand:** [API Glimpse](https://apiglimpse.com) · dashboard `app.apiglimpse.com` · collector `collect.apiglimpse.com` · API `api.apiglimpse.com`.

```
Your app (or gateway)
  → Connector (samples + API key)
    → API Glimpse cloud (validate key, per-service aggregate)
  → Inventory store (schemas + signals — not raw bodies)
  → Dashboard (session auth)
```

**[Deploy](deploy/railway/README.md)** — one app and one Postgres on Railway. **[Connector publish](docs/CONNECTOR_PUBLISH.md)** — npm / PyPI / Go / Maven / NuGet / gateways.
## Quick start

Nick verifies manually — see **[docs/TESTING.md](docs/TESTING.md)** for the full step-by-step. Short local-dev notes: **[docs/DEPLOY.md#local-dev](docs/DEPLOY.md#local-dev)**.

High level:

1. `docker-compose up -d` — Postgres + collector
2. Core + dashboard via `npm run dev` (marketing optional for app-only auth)
3. Create a project in the dashboard → copy API key into **demo/app** env only
4. Hit demo routes → inventory appears within seconds

### Local dashboard (minimum)

```bash
# Once: copy env examples, install, migrate
cd backend && cp .env.example .env && npm install && npx prisma generate && npx prisma migrate deploy
cd ../frontend && cp .env.example .env && npm install

# Terminals
cd backend && npm run dev    # http://localhost:3001
cd frontend && npm run dev   # http://localhost:5173 — welcome + AuthModal
```

Both marketing and the dashboard open a tabbed AuthModal (Sign in | Create account). Marketing (`:5174`) is optional for local app-only auth; set `VITE_API_URL=http://localhost:3001` on both when testing cross-origin cookies.

## Repo layout

| Path | Role |
| --- | --- |
| `backend/` | Core API: auth, projects, inventory reads (Express + Prisma) |
| `ingest/` | Ingest API: API-key upserts |
| `frontend/` | Dashboard (Vite + React + Tailwind v4) → `app.apiglimpse.com` |
| `marketing/` | Marketing site (Vite + React) → `apiglimpse.com` |
| `docs-site/` | Developer docs (VitePress) → `docs.apiglimpse.com` |
| `server/` | All of the above as one process, for Railway and the home copy |
| `packages/middleware` | Express SDK (`@apiglimpse/middleware`) |
| `packages/fastify` / `nestjs` / `next` | Other Node SDKs |
| `packages/shared` | Envelope + redaction helpers (`@apiglimpse/shared`) |
| `packages/gateway-proxy` | Node reverse-proxy sidecar |
| `connectors/` | Python, Go, Java, .NET, Nginx, Kong |
| `agent/` | Dockerized collector/processor |
| `demo/*` | Sample apps per connector |
| `docker-compose.yml` | Postgres + collector only |

## Docs

**Customer-facing**

- [Integrating into an existing app](docs/INTEGRATING.md) — all connectors (canonical; also published via `docs-site/`)
- [Connector publish](docs/CONNECTOR_PUBLISH.md) — maintainer registry playbook
- Marketing site: `marketing/` → `apiglimpse.com`
- Developer docs: `docs-site/` → `docs.apiglimpse.com`

**Internal / ops**

- **[Deploy](docs/DEPLOY.md)** — where to deploy what, and running it on a laptop
- [Railway](deploy/railway/README.md) — the public host
- [Home copy](deploy/home/README.md) — private staging
- **[Settings](docs/SETTINGS.md)** — what the server can be told
- [Stripe and plans](docs/STRIPE.md)
- **[npm publish](docs/NPM_PUBLISH.md)** — the first and every later version of the five packages
- [Architecture](docs/ARCHITECTURE.md) — components and data flow
- [Decisions](docs/DECISIONS.md) — why these defaults
- [Testing](docs/TESTING.md) — manual verification checklist
- [Old plans](docs/old) — from August 2026, only to look back at

## Stack

Email/password + magic link, `express-session` + `connect-pg-simple`, Vite + React + Tailwind v4, Docker for infra, `npm run dev` for local app processes.
