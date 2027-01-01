# Concepts

## API keys

Every batch sent to API Glimpse needs a valid service API key (`ask_…`).

- Create keys in the dashboard (shown once when you create them)
- Set `API_SENSOR_KEY` in your app
- Missing or invalid key → batch rejected; endpoints are not updated
- The key maps to a **service** (one API); endpoint data stays in that service

## Schemas and tags

API Glimpse stores **schemas, counters, and tags** — not long-lived raw request or response bodies.

- Connectors remove secrets (authorization, cookies, and similar) before data leaves your app
- We sample response *shapes* (field names and types), not full payloads
- We read JSON answers up to 1 MB. Of a bigger one the Node connectors read the beginning; the others skip it. A stream, a CSV or another file is **not** looked at. The findings page says how many answers we couldn't read, or only partly
- A connector sends up to 50 requests a second per copy of your app. If you have more, the rest is counted and the dashboard says how many weren't looked at
- In very big answers we look at 2,000 things, up to 12 levels deep and 200 fields per object. Of a long list the Node connectors take rows from the beginning to the end
- Samples may include optional `responseBodyCaptured` so you can tell when a response schema came from a real body
- Samples exist briefly for aggregation, then are discarded

## Findings

A finding is a problem we saw in a real answer, with how often. It is the first page of a service. We check for six:

| Finding | It needs |
|---|---|
| Sensitive data without sign-in | One successful answer with an email, phone, address, birth date, social security or card number, or token, to a caller who wasn't signed in |
| Sign-in is missing sometimes | An endpoint that used to need sign-in and stopped, or that refuses some callers and lets others in |
| A password, secret or card number in an answer | One successful answer, whoever got it |
| Data can be changed without sign-in | Three successful POST, PUT, PATCH or DELETE calls without sign-in |
| An old version is still in use | `/v1/orders` and `/v2/orders` both answer, or only the old one is open |
| Error messages show your code | One JSON error with a field such as `stack` or `sqlMessage` |

- Only the last 7 days count. A refusal (401 or 403) is good news and never a finding
- Login, sign-up and password reset are left out of the sign-in checks. So are webhooks, carts for changes. An open form is only a low finding
- Passwords and keys are found by the words in a field's name (`hashed_password`, `smtpPass`, `stripe_secret_key`), and by how a stored password or a well-known kind of key looks. Labels, form errors and masked values don't count
- Of the numbers people are identified by, we only know US social security numbers
- Each finding shows its proof as counts, and code for the fix in Express, Fastify, NestJS and Next.js
- It closes by itself when real calls prove the fix, for example when a caller without sign-in gets a 401. It opens again when the problem comes back, and closes again after the next fix. Where callers without sign-in are let in and refused in turns, it closes after you press **I fixed this**. Without traffic it stays open
- Is it meant to be like that, or is it wrong? **Accept** it, with a reason

"No findings" doesn't mean secure. We can't see endpoints that nobody calls, whether one customer can read another's data, or attacks.

## How your users sign in

We can only say "without sign-in" when we know what a sign-in looks like in your app. We know these by ourselves:

| Kind | What we look for |
|---|---|
| Bearer token | `Authorization: Bearer …` |
| Basic | `Authorization: Basic …` |
| API key | Headers such as `X-API-Key`, `X-Auth-Token` and `X-Access-Token`, or `api_key` and `access_token` in the address |
| Session cookie | Cookies with `session`, `sid`, `auth`, `token`, `jwt` and the like in their name |

In Express, Fastify and NestJS a user that your app puts on the request (`req.user`) counts too.

When something looks like a sign-in but we don't know it, we say **unsure**. That is never a finding by itself, so it can also hide an endpoint that is really open. The page of the endpoint then says "Something looks like a sign-in, but we don't know it", with a link to name it.

Under **Settings**, **How your users sign in**, people who manage the service can:

- **Add a name:** a header or a cookie, by its exact name (capitals don't matter), and say that it **is a sign-in** or **is not a sign-in**. An example of the first is `X-Telegram-Init-Data`, of the second a cookie that every visitor gets. At most 50 names. Your names go before ours
- **Switch one of our kinds off.** When we see it, we then say "unsure"

What to know:

- Type only the name. We never get what is in the header or cookie: your app compares the names, and we get one word, such as `bearer`, `custom` (one of your own) or `none`
- A change reaches your app within about a minute, without a restart or a new version. If your app can't reach us, it keeps the last rules
- Requests from before the change keep their old count. A finding that was wrong because we didn't know your sign-in stays open until at least 20 good answers over a day, or you can **Accept** it
- We look whether a sign-in is there, not whether it is valid
- It works with the add-ons for Node: Express, Fastify, NestJS, Next.js and the gateway proxy. The connectors for other languages don't use your names yet

## Alerts

We tell you when a **new high finding** opens, or when one that was fixed comes back. A medium finding counts too when it is about social security or card numbers. Nothing else: no summaries, no "all is well".

- Nothing in the first hour after your app's first request. After that you get one message with what is still open
- Several findings within 10 minutes make one message. At most one message an hour and three a day for each service; the rest is in the next one
- The same finding comes again only if it was closed and came back, and at most twice a day
- A message has the endpoint, the kind of data, how often it was seen and a link. **Never the data itself**

**Email** is on for whoever made the service. Under **Settings**, **Alerts**, you can switch your own on and off, and people who manage the service can add others from the team. Only people in the team, and only addresses they have confirmed: if you signed up with a password, we first email you a code. Every email has a link that stops it without signing in.

**Slack**, if your plan has it: in Slack, add **Incoming Webhooks** and pick a channel, then paste the address (`https://hooks.slack.com/services/…`) under **Settings**, **Alerts**. **Send a test** shows whether it arrives. The address is like a password, so we store it encrypted and never show it again, only its last 4 characters. Slack then sees the names of your service and endpoints.

If a message can't be sent, the findings page says so, and we try again. After 5 failures in a row we stop sending to Slack and send one email about it. The findings themselves are never affected.

## Endpoint limits

A **service** may have an **endpoint limit** (from your org’s plan snapshot):

- New endpoints over the cap are not added. The dashboard says how many were called but aren't checked
- Existing endpoints continue to update as traffic arrives
- Admin catalog plan edits change *future* assignments only — your org keeps the limits it received when the plan was assigned

## Pages that don't exist

Requests that match no route of your app, such as a bot trying `/wp-login.php`, are not endpoints and don't use up the limit. An address that only ever answered 404 or 405 counts as one of them. The dashboard shows one total for the last 7 days.

## Path templating

Stable path templates via classifiers (UUID, numeric, hex, email, opaque tokens) plus vocabulary heuristics so `/users/1` and `/users/2` collapse without turning static paths into noise.

## Schema merge

Required fields = intersection across observations; types widen to unions; property fan-out is capped. Merged fragments become the latest view of each endpoint’s fields. A field that was seen once stays.

## OpenAPI export

From a service’s inventory in the dashboard, use **Export OpenAPI** to download an OpenAPI 3.0 JSON document built from discovered endpoints (method, path template, request/response schemas, and auth hints). Only paths that appear in inventory are included — nothing is invented.

## Sampling and availability

Sampling is asynchronous: the connector does not wait on API Glimpse before finishing your request. If API Glimpse is unreachable, samples drop and your app continues to serve traffic. See [Connect your app → Troubleshooting](/integrating#troubleshooting).

## Protect mode (later)

Runtime request blocking is planned for a later release and is **not** enabled today. API Glimpse v1 is discovery: endpoints, schemas, and tags.
