# @apiglimpse/middleware

What app developers install. Express middleware that sends API traffic metadata to API Glimpse (`collect.apiglimpse.com`). This is the public SDK.

It samples requests/responses, redacts secrets, and flushes async batches so endpoints, schemas, and signals show up in your dashboard. Sampling never blocks your app: if the collector is down, samples are dropped and Express keeps serving traffic.

## Install

```bash
npm install @apiglimpse/middleware
```

## Quick start

```js
import express from 'express';
import { apiSensor } from '@apiglimpse/middleware';

const app = express();
app.use(express.json());

app.use(apiSensor()); // reads API_SENSOR_KEY
```

Environment:

```bash
API_SENSOR_KEY=ask_...
```

Full customer guide: [docs/INTEGRATING.md](https://github.com/jantznick/api-security/blob/main/docs/INTEGRATING.md) · public docs: [docs.apiglimpse.com](https://docs.apiglimpse.com).
