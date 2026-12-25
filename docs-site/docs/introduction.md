# Introduction

**API Glimpse** shows you the endpoints your API actually serves, plus schemas and field types, from real traffic.

Add a connector, set your API key, then open the dashboard.

```
Your app
  → Connector (e.g. @apiglimpse/middleware for Express)
  → API Glimpse
  → Dashboard (endpoints, schemas, tags)
```

## Connectors

| Connector | Status |
| --- | --- |
| Express | Available (`npm install @apiglimpse/middleware`) |
| Fastify | Available (`npm install @apiglimpse/fastify`) |
| NestJS | Available (`npm install @apiglimpse/nestjs`) |
| Next.js | Available (`npm install @apiglimpse/next`) |
| FastAPI / Django / Flask | Coming soon |
| Go (chi) | Coming soon |
| Spring Boot | Coming soon |
| ASP.NET Core | Coming soon |
| Nginx (OpenResty) / Kong | Coming soon |
| Node gateway sidecar | Coming soon |
| Hono | Coming soon |

See [Connect your app](/integrating) for install snippets.

## Signup

Create an account on [app.apiglimpse.com](https://app.apiglimpse.com), then create a project, a service in it, and an API key for that service.

For Express: `npm install @apiglimpse/middleware`. Other stacks: [Connect your app](/integrating).

## Next

- [Quick start](/quick-start) — account → service → API key → connector
- [Connect your app](/integrating) — Express, Fastify, NestJS and Next.js today; others are coming
- [Use cases](/use-cases) — shadow APIs, sensitive fields, OpenAPI export
- [Architecture](/architecture) — how data moves
- [Concepts](/concepts) — API keys, schemas, endpoint limits
