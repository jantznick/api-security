# @apiglimpse/shared

Internal helpers used by the Express, Fastify, NestJS and Next.js connectors: what a sample looks like, what stays in your app, and sending it.

Customers usually do **not** install this package directly. It is published so the connectors can depend on it.

## What it does

- Builds the sample / envelope shape sent to API Glimpse (`collect.apiglimpse.com`)
- Redacts sensitive headers and shapes request/response bodies (structure only, not raw secrets)

Install the one for your framework: `@apiglimpse/middleware` (Express), `@apiglimpse/fastify`, `@apiglimpse/nestjs` or `@apiglimpse/next`.
