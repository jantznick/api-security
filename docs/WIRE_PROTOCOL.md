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
| 401 | Missing or invalid API key: stop sending, say so once in the log, try an empty message again every 5 minutes |
| 429 | Too many messages: wait as long as `Retry-After` says and send the same again. Each key may send 120 at once, and one more every half second after that |
| 503 | Auth/introspect temporarily unavailable: wait and send the same again |

## Envelope v1

```json
{
  "version": 1,
  "apiKey": "ask_…",
  "samples": [ /* Sample[] */ ],
  "lost": 12, /* left out when 0: requests that were not sent since the last message that arrived */
  "sentAt": "ISO-8601"
}
```

### Sample (required fields)

| Field | Notes |
| --- | --- |
| `method`, `path`, `statusCode`, `latencyMs`, `authObserved`, `timestamp` | `path` is never the real path, see 4 below |
| `request` / `response` | `contentType`, `headerNames`, `headers` (see 3 below), `bodyShape` |
| `responseBodyCaptured` | Optional boolean — whether a JSON response body was shaped (a stream, a file or broken JSON → false) |

See `packages/shared/fixtures/sample-shaped.json` for a full shaped example and `envelope-v1-minimal.json` for the empty-batch envelope.

## Behavioral contract

1. **Fail-open** — never block or fail the customer request because of API Glimpse.
2. **Async flush** — at most one message a second per process, with up to 50 requests in each; a pause after three failures. After a 429 a process sends half as often, down to once in 8 seconds, so several copies of an app fit under one key. At most 500 requests wait; above that the oldest are dropped and counted in `lost`. The dashboard shows that number.
3. **No values leave the app** — `bodyShape` nodes carry `type` and, when the value looks sensitive, `format`, decided locally: `email`, `phone`, `ssn`, `jwt`, `card`, `password` (scrambled the way passwords are stored: bcrypt, argon2 and so on) or `secret` (a well-known kind of key, such as `sk_live_`, or an address with a password in it). In a field called ssn, nine digits are enough. `other` says that the value isn't what the name promises: a label (`password: "Forgot your password?"`), a wallet or IP address in `address`, `on` in `phone-login`. Two more words say there is nothing to protect: `masked` (only stars, x's or dots, with up to four characters after them, such as `***-**-1234`) and `empty` (`""`; for null the type says it). `digits` is a number of 14 to 19 digits that is no card, so a field that holds ids isn't taken for one with cards. A card needs a known start, the length that goes with it and the check digit. A phone starts with +, is grouped like one in the US, or sits in a field whose name says phone; an office mailbox such as `info@` is not an email of a person. `sent: true` marks a value that was also in the request: the caller gets back what they just sent. A body up to 1 MB is read as a whole; of more, the beginning, or nothing. `partly: true` on the outermost node says that not everything was looked at. Looked at: 12 levels, 200 fields per object, 2,000 things per body (deeper or later: `truncated`), and every row of a list; rows with the same shape are described once. A name that is held back (5 below) but says password, secret or one-time code becomes `{password}`, `{secret}` or `{code}`. Never a value. So far only the Node connectors send `password`, `secret`, `other`, `partly` and those three names, and take nine digits for an ssn by the field's name; the others must before their first release (todo 584). Header values: the content type, see 8; credential headers as `[REDACTED]`; the rest as names. Mirror `shapeBody` and `redactHeaders` in `@apiglimpse/shared`. Every connector is tested against `packages/shared/fixtures/no-values.json`; copy it into a new one.
4. **Path**: the app's own route, written as `/users/{id}` (a wildcard is `{rest}`), also when the request was refused before it got there. `unmatched` when the app has no route for it and answered 4xx or 5xx. When the connector can't see routes, or something without a route answered, a path cleaned inside the app: only ordinary words stay, the rest becomes `{id}`, `{uuid}`, `{email}` or `{value}`. Mirror `pathToSend` and `cleanPath` in `@apiglimpse/shared`; tested against `packages/shared/fixtures/paths.json`.
5. **Data used as a field name** becomes `{key}`, or `{email}` and so on when it looks like one: `{"jane": 1, "bob": 2}`. A name that isn't in the list of common words, also one that ends like a field (`gizmoId`, but `ann_id` too), goes out as `{key}` until it was in 5 requests to that endpoint and in half of the recent ones. That is counted in the app's memory only, per process, for at most 2,000 places with 50 names each. A new or short-lived process starts with `{key}` again. Mirror `namesToSend` and `FieldMemory`; tested against `packages/shared/fixtures/field-names.json`.
6. **Kind of sign-in** (`authObserved`): one word, never the sign-in itself: `none`, `bearer`, `basic`, `cookie`, `api_key`, `user` (the framework says who is signed in), `custom` (a header or cookie the customer named, see 12) or `unsure`. A sign-in that is there but not recognised is `unsure`, never `none`: a warning is only made from `none`. An unknown header with a long value that looks made by a computer (32 characters or more in one piece, letters and digits) is `unsure` too, except headers for tracing, caching and the like. What web apps send when nobody is signed in counts as nothing: `Bearer null`, `Basic Og==`. So do cookies of analytics and ads, and headers a host adds to every request. Mirror `observeSignIn` in `@apiglimpse/shared`; every connector is tested against `packages/shared/fixtures/sign-in.json`.
7. **Auth** — send `X-API-Key` (and envelope `apiKey`). The agent validates via ingest introspect **before** 202.
8. **What a caller can write freely** only leaves the app when it is on a list. The method and the content type: known ones, else `OTHER` and `other`. Header names: those made of words in our lists, the rest is left out. The name in `X-Service-Name`: only one the customer listed in `API_SENSOR_CALLERS`, in the customer's spelling. Mirror `labels.js`; tested against `packages/shared/fixtures/labels.json`.
9. **Env**: `API_SENSOR_KEY` is all a customer sets. Optional: `API_SENSOR_SAMPLE_RATE`, `API_SENSOR_CALLERS`, and `API_SENSOR_AGENT_URL` for a collector in the customer's own network. Default address: `https://collect.apiglimpse.com`. No key: one log line, nothing sent, the app keeps working. A key that starts with `askp_` belongs to a collector in the customer's network: without an address nothing is sent, and one log line says so. Tested against `packages/shared/fixtures/connection.json`.
10. **A hello at start**: within a few seconds one message, with an empty `samples` if there was no request yet, so the dashboard can say "connected".
11. **Say how it goes**, each line once per process, in the app's log:
    - `API Glimpse: connected.`
    - `API Glimpse: this key was not accepted. Nothing is being sent. Check API_SENSOR_KEY. Your app is not affected.`
    - `API Glimpse: can't reach collect.apiglimpse.com. Will keep trying. Your app is not affected.`
12. **The customer's own sign-ins**: the answer to every message, also to the hello, can hold `signInRules`: `{ "off": ["basic"], "names": [{ "in": "header", "name": "X-Telegram-Init-Data", "signIn": true }] }`. `in` is `header` or `cookie`; names are exact, capitals don't matter. They go before our own rules: a named sign-in with a value is `custom`, a name with `signIn: false` is treated as if it wasn't sent. A kind in `off` becomes `unsure`. Left out means no rules. Use the newest ones. When the last answer is more than 15 seconds old, send first (an empty message if nothing waits) and judge the request after the answer. Keep them when the collector can't be reached, and say `unsure` for everything until the first answer: without the rules "none" could be wrong. Mirror `observeSignIn` and `createSender` in `@apiglimpse/shared`.

The Node connectors do all of this. The `askp_` rule, the pace and `lost` in 2, 10, 11 and 12 still have to go into the other languages before their first release.

Non-JS connectors **reimplement** redaction/shaping to match envelope v1 (do not depend on `@apiglimpse/shared` from Python/Go). Compare output to the golden fixtures above.

## Reference

- Shared helpers: `@apiglimpse/shared` (`createSample`, `createEnvelope`, `validateEnvelope`)
- Express: `@apiglimpse/middleware` · Fastify: `@apiglimpse/fastify`
- Python: `apiglimpse` (PyPI) · Go: `github.com/jantznick/api-security/connectors/go/apiglimpse`
- Product install guide: [INTEGRATING.md](./INTEGRATING.md)
- Maintainer publish (npm / PyPI / Go tags): [CONNECTOR_PUBLISH.md](./CONNECTOR_PUBLISH.md)
