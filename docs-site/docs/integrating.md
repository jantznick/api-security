# Connect your app

Add an API Glimpse **connector** so real traffic shows up as endpoints and schemas in the dashboard. Set one key, then open the project after a few requests.

```
Your app
  → Connector
  → API Glimpse
  → Dashboard (endpoints, schemas, tags)
```

## Connectors

| Connector | Status | Install |
| --- | --- | --- |
| [Express](#express) | Available | `npm install @apiglimpse/middleware` |
| [Fastify](#fastify) | Available | `npm install @apiglimpse/fastify` |
| [NestJS](#nestjs) | Available | `npm install @apiglimpse/nestjs` |
| [Next.js](#nextjs) | Available | `npm install @apiglimpse/next` |
| FastAPI, Django, Flask | Coming soon | — |
| Go (chi) | Coming soon | — |
| Spring Boot | Coming soon | — |
| ASP.NET Core | Coming soon | — |
| Node gateway sidecar, Nginx (OpenResty), Kong | Coming soon | — |
| Hono | Coming soon | — |

"Coming soon" means there is no published package yet. Don't install a package that claims to be one of these: it isn't ours.

All connectors send the same samples to `https://collect.apiglimpse.com` (one hosted collector).

> **Publish note:** Public registry installs work after maintainers publish packages. Until then, use the demos under `demo/` with local paths (see the repo integrating guide).

## Express

Add the Express connector (`@apiglimpse/middleware`) to your app.

```
Your Express app
  → @apiglimpse/middleware
  → API Glimpse
  → Dashboard (endpoints, schemas, tags)
```

### Prerequisites

1. An API Glimpse account and a **service** in the [dashboard](https://app.apiglimpse.com).
2. A service API key (`ask_…`) — shown once when you create it.
3. `API_SENSOR_KEY` set in your app environment. Without it the connector logs one line and sends nothing.

### Install

```bash
npm install @apiglimpse/middleware
```

### Environment variables

```bash
API_SENSOR_KEY=ask_YOUR_SERVICE_KEY_HERE
# Optional: the name of this app in the topology view
API_SENSOR_SERVICE_NAME=my-service
# Optional: services of yours that call this one and say so in an X-Service-Name header
API_SENSOR_CALLERS=web,billing-api
```

### Wire the middleware

Mount it **early** — after body parsers you care about (so JSON bodies are available), and **before** (or around) the routes you want discovered.

#### ESM

```js
import express from 'express';
import { apiSensor } from '@apiglimpse/middleware';

const app = express();

app.use(express.json());

app.use(apiSensor()); // reads API_SENSOR_KEY

// ... existing routes
```

#### CommonJS

The middleware package is ESM. Prefer converting the entry file, or use a dynamic import:

```js
const express = require('express');

async function main() {
  const { apiSensor } = await import('@apiglimpse/middleware');
  const app = express();

  app.use(express.json());
  app.use(apiSensor());

  // ... existing routes, app.listen, etc.
}

main();
```

### Verify

1. Hit a few of **your** routes
2. Dashboard → project → endpoints should show method + path within a few seconds
3. Nothing there? Your app's log says why, once, in a line that starts with "API Glimpse"

| Line in your app's log | Meaning |
| --- | --- |
| `API Glimpse: connected.` | It works. Requests show up after a few seconds |
| `API Glimpse is off: API_SENSOR_KEY is not set.` | Set the key where the app runs, then restart it |
| `API Glimpse: this key was not accepted.` | The key is wrong or was revoked |
| `API Glimpse: can't reach collect.apiglimpse.com.` | Your network doesn't let the app call that address |

### Options reference

| Option | Default | Meaning |
| --- | --- | --- |
| `apiKey` | `API_SENSOR_KEY` | Service API key (`ask_…`) |
| `sampleRate` | `API_SENSOR_SAMPLE_RATE`, or `1` | Fraction of requests to capture (0–1) |
| `flushIntervalMs` | `1000` | How often the buffer flushes |
| `maxBatchSize` | `50` | Samples per flush |
| `maxBufferSize` | `500` | Cap; excess samples dropped |
| `requestTimeoutMs` | `2000` | HTTP timeout when sending samples |
| `circuitFailureThreshold` | `3` | Failures before pausing sends |
| `circuitOpenMs` | `15000` | How long to wait before retrying when API Glimpse is unreachable |

### Another address

Connectors send to `https://collect.apiglimpse.com`, so there is no address to set. For a collector in your own network, or in a test, set `API_SENSOR_AGENT_URL` (or the `agentUrl` option).

### What gets captured

- Method, path, status, latency, content type, the kind of sign-in (never the sign-in itself). A method or content type we don't know is sent as `other`
- Names of headers, when they are made of ordinary words. No header values, except the name of a calling service that you listed in `API_SENSOR_CALLERS`
- Body field names and types. An unusual name, also one like `gizmoId`, shows as `{key}` until it was in at least 5 requests to that endpoint, because it could be data, such as a person's name. After a restart that starts again; fields already on your list stay
- A value that looks like an email, phone, card, SSN or JWT is sent as that word, never as the value
- Sensitive headers (`authorization`, cookies) are removed before data leaves your app

API Glimpse stores inferred schemas and tags — not long-lived raw request bodies.

### Placement tips

- Prefer mounting once at the app root so all routes are visible.
- For a subset, mount on a nested `Router` instead of `app`.
- Health checks you don’t care about can sit **above** the middleware:

```js
app.get('/health', (_req, res) => res.send('ok'));
app.use(apiSensor({ /* ... */ }));
```

### Production apps

- Set `API_SENSOR_KEY` before you ship. Every batch needs a valid service API key.

### Troubleshooting

**No endpoints after traffic**

- Confirm `API_SENSOR_KEY` matches a key for the service you are viewing.
- Check that `API_SENSOR_AGENT_URL` isn't left over from a test, and that your app may call `https://collect.apiglimpse.com`.
- Mount the middleware after `express.json()` (or other body parsers) and where the routes you care about are covered.

**API Glimpse unreachable**

If API Glimpse is unreachable, the connector drops samples and your app continues to serve traffic normally. Sampling resumes when the service is available again.

---

## Fastify

```bash
npm install @apiglimpse/fastify
```

```js
import Fastify from 'fastify';
import { apiSensor } from '@apiglimpse/fastify';

const app = Fastify();

await app.register(apiSensor()); // reads API_SENSOR_KEY
```

Same settings as Express.

---

## NestJS

```bash
npm install @apiglimpse/nestjs
```

```ts
@Module({
  imports: [ApiGlimpseModule.forRoot()], // reads API_SENSOR_KEY
})
export class AppModule {}
```

---

## Next.js

```bash
npm install @apiglimpse/next
```

```js
import { withApiSensor } from '@apiglimpse/next';
export const GET = withApiSensor(async (request) => {
  const page = new URL(request.url).searchParams.get('page');
  return Response.json({ ok: true, page });
});
```

Next.js answers a `GET` that never reads the request from a stored copy after `next build`. Your code doesn't run then, so there is no call to see. In `next dev` it does run.

---

## Not supported yet

- Runtime request blocking
- Any stack marked "Coming soon" above
- Envoy / eBPF
