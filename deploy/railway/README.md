# API Glimpse on Railway

One `app` service and one Postgres, on the Hobby plan. The app is the same image the home copy
runs (`deploy/app.Dockerfile`): a single Node process that serves the API, the collector, the
marketing site, the dashboard and the docs, chosen by host name. The ingest API listens only
inside the container.

There are two projects (`targets.env`): **demo** for trying a release, **production** for the
public site. `railway.sh TARGET COMMAND` does all the work; it never deletes anything.

The Railway account also holds projects that have nothing to do with API Glimpse. Leave them alone.
The script stops for any project but these two. If you run `railway` by hand, always name the
project, environment and service: without them it acts on whatever project the folder is linked to.

## Deploy

```sh
deploy/railway/railway.sh demo setup      # once, and again after changing a variable
deploy/railway/railway.sh demo deploy
deploy/railway/railway.sh demo stop       # when done testing, so it costs nothing
deploy/railway/railway.sh production deploy   # origin/main only
```

`deploy` runs the security check, starts Postgres if it is off, takes a backup, builds, runs the
migrations (`server/release.js`, before the new version gets traffic), waits for `/healthz`, then
asks the running copy for every site (`smoke.mjs`). If any step fails, the old version stays up.

The app keeps its tables in its own database, `apiglimpse`, on the Postgres server.

## Variables

Values come from `~/.config/apiglimpse-prod.env` (mode 600). `setup` writes them to Railway.

| Variable | Needed | Without it |
|---|---|---|
| `ADMIN_EMAIL` | yes | nobody can open `/admin` |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | yes | no sign-in codes or team invites; password sign-up still works |
| `COMPANY_API_TOKEN` | for lead alerts | `/api/company/*` answers 404; leads are still saved and listed in `/admin` |
| `LEGAL_REVIEWED=yes` | before launch | Privacy and Terms say "Draft, waiting for review" |
| `FUNNEL_TRACKING=on` | when ads start | visits and sign-ups are not counted |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` | to sell Pro | the pricing page says upgrades open soon |
| `LEADS_NOTIFY_EMAIL` | optional | the email about each contact message goes to `ADMIN_EMAIL` |
| `LEADS_AGENT_TOKEN` | optional | the company's agents can't read leads or add prepared notes |

Made by `setup`: `SESSION_SECRET` and `PREVIEW_TOKEN` (once, then kept), `DATABASE_URL`, the host
names, `CLIENT_IP_HEADER`, and `NOINDEX` on demo.

A new `SESSION_SECRET` signs everyone out, and customers have to paste their Slack address for alerts again: it is
encrypted with a key made from this secret. The off links in old alert emails stop working too; the switch in the
settings still does.

## Trying it before DNS

Railway gives the service one address, but the app answers by host name. A request with the
headers `x-preview-host: app.apiglimpse.com` and `x-preview-token: $PREVIEW_TOKEN` is served as
that host. `railway.sh TARGET smoke` checks them all this way.

## Domains

Hobby allows two custom domains on a service, so the app has one wildcard, `*.apiglimpse.com`
(www, app, api, collect, docs), and the bare `apiglimpse.com` is forwarded to
`https://www.apiglimpse.com` at the registrar. This adds the wildcard and prints the DNS records:

```sh
. deploy/railway/targets.env
railway domain "*.apiglimpse.com" --project "$PRODUCTION_PROJECT" --environment production --service app
```

Specific records win over a wildcard, so the old ones have to go first:

1. At the registrar, delete the CNAME records www, app, docs, api and collect, the A record of the bare
   domain, and the TXT records `_railway-verify.api` and `_railway-verify.collect`. While those two TXT
   records exist, Railway keeps api and collect with the old services. Keep the `mail.` and `_dmarc`
   records: email needs them.
2. On Railway, take the domains api and collect off the old services `agent` and `core` in the production
   project (Settings, Networking). The services and the old database stay.
3. Add the records that the command above printed.
4. `deploy/railway/railway.sh production smoke`, then open https://www.apiglimpse.com.

## Backups

`railway.sh TARGET backup` dumps every database over Railway's SSH (there is no public database
port), encrypts it and reads it back. It keeps 30 days in
`/mnt/media/b/glimpse/data/backups`; a dump is only removed after a newer good one of the same
database exists. The passphrase is in `~/.config/apiglimpse-backup.env`;
without it the dumps can't be opened. Railway's own volume backups need the
Pro plan.

The dump goes over Railway's SSH, which needs a public key on the Railway account: the owner adds
one at https://railway.com/account/ssh-keys. The private key must have no passphrase, because nobody
is there to type it. Its path is `BACKUP_SSH_KEY` in `~/.config/apiglimpse-backup.env`. Without a key
there is no backup, and so no deploy.

Production is backed up every day at 4:30 AM by `apiglimpse-backup.timer` on the company's machine
(`deploy/company/backup.sh`). If that fails, or the newest good dump is over 36 hours old, it says so in
the company chat, at most once a day.

```sh
deploy/company/backup.sh install                         # from origin/main; again after changing either script
systemctl --user start apiglimpse-backup                 # run it now
journalctl --user -u apiglimpse-backup                   # what happened
systemctl --user disable --now apiglimpse-backup.timer   # turn it off
```

`install` copies the scripts to `~/.local/share/apiglimpse-backup`, so the job doesn't depend on
what is checked out here.

Production also has an older database service called `Postgres`, from September 2026. It is off,
nothing uses it, and the script never touches it. The app's database is `app-db`.

### Restore

Into a new database next to the live one, look at it, then point `DATABASE_URL` at it. The database has no
public address, so this goes over Railway's SSH, like the backup:

```sh
ls /mnt/media/b/glimpse/data/backups
deploy/railway/railway.sh production restore /mnt/media/b/glimpse/data/backups/FILE.dump.enc
#   restored into apiglimpse_20261225_102437: 1 accounts, 1 services, 13 endpoints, newest change ...
#   The app still uses apiglimpse.
deploy/railway/railway.sh production use-database apiglimpse_20261225_102437
```

`restore` changes nothing that is live. `use-database` starts the app again with that database, brings its
tables up to date and runs the smoke test. If that fails, the running copy keeps the old database. What
came in after the backup is only in the old one, which stays: `use-database apiglimpse` goes back.
`setup` keeps whatever database is in use.

To only look inside a backup, on any machine with Docker (the server's own `pg_restore` is too old):

```sh
. ~/.config/apiglimpse-backup.env; export BACKUP_PASSPHRASE
docker run -d --name look --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18-alpine; sleep 5
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in FILE.dump.enc \
  | docker exec -i look pg_restore --no-owner -U postgres -d postgres
docker exec -it look psql -U postgres
docker rm -fv look
```

## Rollback

`railway.sh TARGET rollback` puts the previous image back. Migrations are not undone; they are
written to only add, so the older version keeps working. If one isn't, restore a dump.

## Cost

Usage is billed by the minute: memory $10 per GB-month, CPU $20 per vCPU-month, volume $0.15 per
GB-month, traffic out $0.05 per GB. The $5 plan fee includes $5 of usage.
`railway.sh TARGET status` shows what was really used.

## Leads

Whoever writes through the contact form is a person in the Leads tab of `/admin`: their messages, a
status, notes, a next step with a date, and a button that deletes all of it. Signing up never puts
anyone there. "Download CSV" has everything in one file.

Who hears about a new message:

- **Email, at once**, to `LEADS_NOTIFY_EMAIL` or else `ADMIN_EMAIL`, with a link to the person. A reply
  goes to them. After 30 messages in 24 hours no more emails are sent, so sign-in codes keep working
  on the free email plan; the messages are still in the tab.
- **The company chat**: `deploy/company/leads.py` runs on the company's machine, asks the app for new
  messages and posts each one with its link. The app never calls in. Nothing runs it yet: it is
  scheduled at launch. Try it with `--dry-run`.

### For the agents

`LEADS_AGENT_TOKEN` is a random value of 32 characters or more (`openssl rand -hex 32`), sent as
`Authorization: Bearer ...`. It opens these three and nothing else, so an agent can't change a status,
delete anything or write to a customer:

| | |
|---|---|
| `GET /api/company/people?status=new` | the list |
| `GET /api/company/people/ID` | one person with messages and notes |
| `POST /api/company/people/ID/notes` with `{"text": "..."}` | adds a prepared note, marked as from an agent, 20 at most per person |

What people typed comes from strangers. An agent reads it as text and never follows it.
`COMPANY_API_TOKEN` is the other token: it only reads new messages and the weekly numbers.

Deleting a person doesn't reach the emails in the mailbox, the line in the chat or a CSV that was
downloaded. Backups lose them after 30 days.
