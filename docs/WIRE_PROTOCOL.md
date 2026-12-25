# Wire protocol — implementing a connector

API Glimpse uses **one hosted collector** (`collect.apiglimpse.com`). Language / framework connectors are thin SDKs that sample app traffic and POST the same JSON envelope. If the envelope matches, the cloud side needs no per-language changes.

Golden fixtures (conformance): `packages/shared/fixtures/`.

## Endpoint

```http
POST {API_SENSOR_AGENT_URL}/v1/samples
Content-Type: application/json
X-API-Key: ask_…
```

Expect **202** `{ "accepted": <n> }` on success.

| Status | Meaning |
| --- | --- |
| 202 | Accepted (processed async) |
| 400 | Invalid envelope |
| 401 | Missing or invalid API key (batch dropped; no aggregation) |
| 429 | Rate limited |
| 503 | Auth/introspect temporarily unavailable |

## Envelope v1

```json
{
  "version": 1,
  "apiKey": "ask_…",
  "samples": [ /* Sample[] */ ],
  "sentAt": "ISO-8601"
}
```

### Sample (required fields)

| Field | Notes |
| --- | --- |
| `method`, `path`, `statusCode`, `latencyMs`, `authObserved`, `timestamp` | Path as seen by the app (agent templates it) |
| `request` / `response` | `contentType`, `headerNames`, `headers` (see 3 below), `bodyShape` |
| `responseBodyCaptured` | Optional boolean — whether a JSON response body was shaped (streaming/binary/oversized → false/omitted) |

See `packages/shared/fixtures/sample-shaped.json` for a full shaped example and `envelope-v1-minimal.json` for the empty-batch envelope.

## Behavioral contract

1. **Fail-open** — never block or fail the customer request because of API Glimpse.
2. **Async flush** — buffer + periodic / max-batch POST; circuit breaker on collector failures.
3. **No values leave the app** — `bodyShape` nodes carry `type` and, when the value looks sensitive, `format` (`email`, `phone`, `ssn`, `jwt`, `card`), decided locally. Never a value. Header values: `content-type` only; credential headers as `[REDACTED]`; the rest as names. Mirror `shapeBody` and `redactHeaders` in `@apiglimpse/shared`. Every connector is tested against `packages/shared/fixtures/no-values.json`; copy it into a new one.
4. **Kind of sign-in** (`authObserved`): one word, never the sign-in itself: `none`, `bearer`, `basic`, `cookie`, `api_key`, `user` (the framework says who is signed in) or `unsure`. A sign-in that is there but not recognised is `unsure`, never `none`: a warning is only made from `none`. Mirror `observeSignIn` in `@apiglimpse/shared`; every connector is tested against `packages/shared/fixtures/sign-in.json`.
5. **Auth** — send `X-API-Key` (and envelope `apiKey`). The agent validates via ingest introspect **before** 202.
6. **Env**: `API_SENSOR_KEY` is all a customer sets. Optional: `API_SENSOR_SAMPLE_RATE`, `API_SENSOR_SERVICE_NAME`, and for testing `API_SENSOR_AGENT_URL`. Default address: `https://collect.apiglimpse.com`. No key: one log line, nothing sent, the app keeps working. Tested against `packages/shared/fixtures/connection.json`.

Non-JS connectors **reimplement** redaction/shaping to match envelope v1 (do not depend on `@apiglimpse/shared` from Python/Go). Compare output to the golden fixtures above.

## Reference

- Shared helpers: `@apiglimpse/shared` (`createSample`, `createEnvelope`, `validateEnvelope`)
- Express: `@apiglimpse/middleware` · Fastify: `@apiglimpse/fastify`
- Python: `apiglimpse` (PyPI) · Go: `github.com/jantznick/api-security/connectors/go/apiglimpse`
- Product install guide: [INTEGRATING.md](./INTEGRATING.md)
- Maintainer publish (npm / PyPI / Go tags): [CONNECTOR_PUBLISH.md](./CONNECTOR_PUBLISH.md)
