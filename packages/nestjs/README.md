# @apiglimpse/nestjs

NestJS module that sends API traffic metadata to API Glimpse (`collect.apiglimpse.com`).

**This package does not reimplement capture.** It mounts:

- **Express adapter (Nest default)** → [`@apiglimpse/middleware`](https://www.npmjs.com/package/@apiglimpse/middleware)
- **Fastify adapter** → [`@apiglimpse/fastify`](https://www.npmjs.com/package/@apiglimpse/fastify)

Sampling never blocks your app: if the collector is down, samples are dropped and Nest keeps serving traffic.

## Install

```bash
npm install @apiglimpse/nestjs
```

Peer dependencies: `@nestjs/common`, `@nestjs/core`, `reflect-metadata`, `rxjs`.

| Nest HTTP adapter | Also ensure |
| --- | --- |
| Express (default) | `@nestjs/platform-express` (usually already present) |
| Fastify | `@nestjs/platform-fastify` |

`@apiglimpse/middleware` and `@apiglimpse/fastify` are installed as dependencies of this package.

## Quick start (Express adapter)

```ts
import { Module } from '@nestjs/common';
import { ApiGlimpseModule } from '@apiglimpse/nestjs';

@Module({
  imports: [
    ApiGlimpseModule.forRoot(),
  ],
})
export class AppModule {}
```

Environment (optional — also used as defaults):

```bash
API_SENSOR_KEY=ask_...
API_SENSOR_SAMPLE_RATE=1
API_SENSOR_SERVICE_NAME=my-nest-service
```

## Fastify adapter

When Nest uses `FastifyAdapter`, `ApiGlimpseModule.forRoot()` registers the Fastify plugin on init. You can also register explicitly in `main.ts`:

```ts
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { registerApiGlimpse } from '@apiglimpse/nestjs';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );

  await registerApiGlimpse(app);

  await app.listen(3000, '0.0.0.0');
}
bootstrap();
```

If you use `registerApiGlimpse` **and** `ApiGlimpseModule.forRoot`, registration is idempotent (only one sensor mounts).

## Manual wiring

```ts
import { expressApiSensor, fastifyApiSensor } from '@apiglimpse/nestjs';
```

Full customer guide: [docs/INTEGRATING.md](https://github.com/jantznick/api-security/blob/main/docs/INTEGRATING.md) · public docs: [docs.apiglimpse.com](https://docs.apiglimpse.com).
