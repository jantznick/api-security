# Settings of the server

Where to set them: production and demo in [deploy/railway/README.md](../deploy/railway/README.md), the home copy in [deploy/home](../deploy/home/README.md), a laptop in `backend/.env.example`. This page has the ones those pages leave out. None of them is needed.

CI checks that every setting the server reads is written down somewhere, and that every setting in the docs exists (`scripts/check-docs.mjs`).

## Limits

| Setting | Default | What it does |
| --- | --- | --- |
| `API_RATE_LIMIT_MAX` | `600` | Requests per minute and address to the dashboard's API |
| `JSON_BODY_LIMIT` | `1mb` | Largest request to that API |
| `MAGIC_CODE_MAX_ATTEMPTS` | `5` | Wrong guesses before a sign-in code is thrown away |
| `AGENT_RATE_LIMIT_MAX` | `120` | Messages per key to the collector, in one window. Connectors wait when they get 429 |
| `AGENT_RATE_LIMIT_WINDOW_MS` | `60000` | That window |
| `AGENT_IP_RATE_LIMIT_MAX` | `1200` | Messages per address to the collector, in the same window |

## Only for a private copy

A public copy doesn't start with the first three (`server/settings.js`).

| Setting | What it does |
| --- | --- |
| `AUTH_LOG_CODES=true` | Writes sign-in codes and invite links to the log, for a copy without email |
| `AUTH_RATE_LIMIT=off` | No limit on sign-in attempts |
| `CSRF_PROTECTION=off` | Accepts writes from other websites |
| `ALLOW_PRIVATE_WEBHOOKS=true` | Webhooks may go to addresses in the own network |
| `PRIVATE_INSTALL=true` | Skips the check of the settings a public copy must have |
| `STRIPE_MOCK_PORT` | Tests: billing talks to Stripe's stand-in on this port. Only with an `sk_test_` key |

## Where it listens and what it serves

| Setting | Default | What it does |
| --- | --- | --- |
| `SITE_DOMAIN` | `apiglimpse.com` | app., api., collect. and docs. are served under it |
| `MARKETING_HOST` | `www.` and the domain | The website. The bare domain redirects here |
| `LISTEN_PORTS` | none | More ports next to `PORT`, with commas between them |
| `INGEST_PORT` | `3002` | Inside the container only |
| `SITES_DIR` | `sites` | The folder with the built websites |
| `TRUST_PROXY_HOPS` | `1` | Proxies in front of the app, to know the visitor's address |

## Speed

| Setting | Default | What it does |
| --- | --- | --- |
| `AGENT_FLUSH_MS` | `2000` | How long the collector gathers before it writes |
| `PRISMA_CONNECTION_LIMIT` | `2` | Database connections, for the API and for ingest each |
| `PRISMA_POOL_TIMEOUT` | `10` | Seconds to wait for a free one |
| `PG_POOL_MAX` | `2` | Database connections for sign-in sessions |
| `PG_POOL_IDLE_MS` | `10000` | When an unused one is closed |
