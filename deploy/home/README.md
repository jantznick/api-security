# API Glimpse on the home server (private, LAN only)

A full private copy of the product for testing before launch. **Never opened to the internet**:
names exist only in the home Pi-hole, Caddy serves them with Cloudflare DNS certificates, and
no container publishes a host port. It does not use Railway or Render.

One container, `ag-app`, runs the same image as Railway and answers by host name:
`apiglimpse.jantz.me` (marketing), `app.` (dashboard), `docs.`, `api.` (accounts, projects,
inventory) and `collect.` (where connectors send samples). `ag-db` is Postgres 16 on the volume
`apiglimpse_postgres_data`. Caddy still calls the old names `ag-web`, `ag-core` and `ag-collect`,
which are aliases of `ag-app`.

Same host layout as production (`apiglimpse.com`, `app.`, `api.`, `collect.`, `docs.`), so the
cross-subdomain session cookie (`COOKIE_DOMAIN=.apiglimpse.jantz.me`) and CORS are tested the
same way they will run live. Change `HOME_DOMAIN` to run it under another name.

## Setup (done 2026-12-24)

1. Secrets: `cp env.example /home/nick/.config/apiglimpse.env`, `chmod 600`, fill in long random
   values for `POSTGRES_PASSWORD` (also inside `DATABASE_URL`) and `SESSION_SECRET`.
2. DNS first: Pi-hole local records for the five names to `192.168.1.50`, **before anyone looks
   them up**; then check `dig @192.168.1.1 NAME A` and `TYPE65` (NOERROR, not NXDOMAIN).
3. Caddy: back up the Caddyfile, add the three site blocks (see `/mnt/media/b/caddy/Caddyfile`,
   "API Glimpse"), `caddy validate`, then `/mnt/media/b/caddy/reload.sh`.
4. Start: `docker compose up -d --build` in this folder. Migrations run
   when `ag-app` starts.

## Signing in

There is no email provider here (`AUTH_LOG_CODES=true`): sign-in codes and team invite links are
written to the app log: `docker logs --tail 30 ag-app`. Password sign-up works without email.

## End-to-end test

1. Sign up at https://app.apiglimpse.jantz.me, create a service, copy its `ask_...` key.
2. Run the demo app (`demo/express-app`) with `API_SENSOR_AGENT_URL=https://collect.apiglimpse.jantz.me`
   and `API_SENSOR_KEY=<key>`; install `packages/middleware` first (its `@apiglimpse/shared`
   dependency is a local `file:` link).
3. Call a few demo routes; within about 10 seconds the service's Inventory page lists them,
   with risk signals and an OpenAPI export.

## Update

```sh
git pull
deploy/home/update.sh
```

It runs the security check, writes a copy of the database to `/mnt/media/b/glimpse/data`, keeps the image
that runs now under another name, builds, starts and waits until the app answers. At the end it prints the
commands that go back.

Going back to the older image is enough when only code changed. If the update also changed the tables,
put the copy of the database back too: `update.sh` prints how.

## Undo

`docker compose down` here stops and removes the containers (the database volume stays).
Remove the API Glimpse blocks from the Caddyfile and reload, and remove the five Pi-hole records.
Deleting the volume is a separate decision.
