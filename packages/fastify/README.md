# @apiglimpse/fastify

What app developers install for Fastify. Plugin that sends API traffic metadata to API Glimpse (`collect.apiglimpse.com`). This is the public SDK for Fastify apps.

It samples requests/responses, redacts secrets, and flushes async batches so endpoints, schemas, and signals show up in your dashboard. Sampling never blocks your app: if the collector is down, samples are dropped and Fastify keeps serving traffic.

## Install

```bash
npm install @apiglimpse/fastify
```

## Quick start

```js
import Fastify from 'fastify';
import { apiSensor } from '@apiglimpse/fastify';

const app = Fastify();

await app.register(apiSensor()); // reads API_SENSOR_KEY
```

Environment (optional — also read as defaults by the plugin):

```bash
API_SENSOR_KEY=ask_...
API_SENSOR_SAMPLE_RATE=1
```

Full customer guide: [docs/INTEGRATING.md](https://github.com/jantznick/api-security/blob/main/docs/INTEGRATING.md) · public docs: [docs.apiglimpse.com](https://docs.apiglimpse.com).
