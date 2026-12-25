#!/usr/bin/env bash
# API Glimpse on Railway: one app service and one Postgres. Steps and undo: README.md here.
#
#   railway.sh TARGET setup      create what is missing, set the config and variables (repeatable)
#   railway.sh TARGET backup     pg_dump to $BACKUPS, over Railway's own SSH (no public database port)
#   railway.sh TARGET restore FILE.dump.enc   load a backup into a new database next to the live one
#   railway.sh TARGET use-database NAME       make the app use that database, or go back to an older one
#   railway.sh TARGET deploy     checks, backup, build, migrate, health check, smoke test
#   railway.sh TARGET smoke      ask the running copy for every host, before or after DNS
#   railway.sh TARGET rollback   go back to the previous deployment's image
#   railway.sh TARGET status     deployments, domains and measured use
#   railway.sh TARGET stop       take the app and database down (keeps services, volume, data)
#
# TARGET is demo or production (IDs in targets.env). Sign-in: a project token in
# ~/.config/apiglimpse-railway.env (RAILWAY_TOKEN=...), else the Railway CLI's own login.
# Nothing here deletes a service, volume, database or domain.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
target=${1:?demo or production}; cmd=${2:?command}; arg=${3:-}
SECRETS=${AG_PROD_ENV:-$HOME/.config/apiglimpse-prod.env}
BACKUPS=${AG_BACKUPS:-/mnt/media/b/glimpse/data/backups}
APP=app
PATH=$PATH:$HOME/.railway/bin

# shellcheck source=targets.env
. "$here/targets.env"
case $target in
  demo) PROJECT=$DEMO_PROJECT DB=$DEMO_DB_SERVICE ;;
  production) PROJECT=$PRODUCTION_PROJECT DB=$PRODUCTION_DB_SERVICE ;;
  *) echo "unknown target $target"; exit 2 ;;
esac
if [ -f "$HOME/.config/apiglimpse-railway.env" ]; then
  set -a; . "$HOME/.config/apiglimpse-railway.env"; set +a
fi
# This Railway account also holds projects that aren't API Glimpse's. The IDs are repeated here on
# purpose, checked after every file is read: a wrong ID in targets.env must stop, not deploy.
case $target:$PROJECT in
  production:1245b219-9aa3-48a9-89ce-2aed2b12d1ed) ;; # api-glimpse
  demo:50f2fa44-a1cd-4fe2-bdd5-867654966cea) ;;       # api-glimpse-acme-demo
  *) echo "stop: $PROJECT is not the API Glimpse $target project" >&2; exit 2 ;;
esac
readonly PROJECT
# Every railway command gets these; without them the CLI uses whatever project a folder is linked
# to. Calls that take no project (api, by ID) only use IDs read from this project.
on=(--project "$PROJECT" --environment production)

secret() { ( set +u; set -a; . "$SECRETS"; printf %s "${!1}" ); }          # one value, never echoed
has_service() { railway service list "${on[@]}" --json | jq -e --arg n "$1" 'any(.[]; .name==$n)' >/dev/null; }
put() { printf %s "$2" | railway variable set "$1" --stdin --skip-deploys "${on[@]}" --service "$APP" >/dev/null; }
have_var() { railway variable list "${on[@]}" --service "$APP" --json | jq -e --arg n "$1" 'has($n)' >/dev/null; }
latest() { railway deployment list "${on[@]}" --service "$1" --json | jq -r '.[0] | "\(.id) \(.status)"'; }

wait_for() { # service, deployment id
  local s
  for _ in $(seq 120); do
    s=$(railway deployment list "${on[@]}" --service "$1" --json | jq -r --arg i "$2" '.[] | select(.id==$i) | .status')
    case $s in
      SUCCESS) echo "$1: $s"; return 0 ;;
      FAILED | CRASHED | REMOVED | SKIPPED) echo "$1: $s"; return 1 ;;
    esac
    sleep 10
  done
  echo "$1: still ${s:-unknown} after 20 minutes"; return 1
}

add() { # "railway add" only knows the project linked to a folder
  local d; d=$(mktemp -d)
  ( cd "$d" && railway link "${on[@]}" --json >/dev/null && railway add "$@" --json >/dev/null )
  rmdir "$d"
}

ids() { railway service list "${on[@]}" --json | jq -r '.[].id' | sort; }

# Railway names every database "Postgres"; ours gets its own name so it can't be mistaken.
new_database() {
  local before after id; before=$(ids)
  add --database postgres
  for _ in $(seq 15); do # it takes a moment to show up
    after=$(ids); id=$(comm -13 <(echo "$before") <(echo "$after")); [ -n "$id" ] && break; sleep 2
  done
  [ "$(echo "$id" | grep -c .)" = 1 ] || { echo "can't tell which database is new"; exit 1; }
  railway api 'mutation($id: String!, $n: String!) { serviceUpdate(id: $id, input: {name: $n}) { name } }' --raw-var "id=$id" --raw-var "n=$DB" >/dev/null
}

database_url() { echo "postgresql://\${{$DB.PGUSER}}:\${{$DB.PGPASSWORD}}@\${{$DB.RAILWAY_PRIVATE_DOMAIN}}:5432/$1"; }

setup() {
  [ "$(stat -c %a "$SECRETS")" = 600 ] || { echo "$SECRETS must be mode 600"; exit 1; }
  has_service "$DB" || new_database
  has_service "$APP" || add --service "$APP"
  local sid env
  sid=$(railway service list "${on[@]}" --json | jq -r --arg n "$APP" '.[] | select(.name==$n) | .id')
  env=$(railway api 'query($p: String!) { project(id: $p) { environments { edges { node { id name } } } } }' --var "p=$PROJECT" \
    | jq -r '.data.project.environments.edges[].node | select(.name=="production") | .id')
  railway api 'mutation($s: String!, $e: String!, $i: ServiceInstanceUpdateInput!) { serviceInstanceUpdate(serviceId: $s, environmentId: $e, input: $i) }' \
    --variables "$(jq -n --arg s "$sid" --arg e "$env" '{s: $s, e: $e, i: {
      dockerfilePath: "deploy/app.Dockerfile",
      preDeployCommand: ["node server/release.js"],
      healthcheckPath: "/healthz", healthcheckTimeout: 120,
      restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5}}')" | jq -e '.data.serviceInstanceUpdate' >/dev/null

  put SITE_DOMAIN "$SITE_DOMAIN"; put MARKETING_HOST "$MARKETING_HOST"
  put MARKETING_URL "https://$MARKETING_HOST"
  put FRONTEND_URLS "https://app.$SITE_DOMAIN,https://$MARKETING_HOST"
  put COOKIE_DOMAIN ".$SITE_DOMAIN"
  put CLIENT_IP_HEADER x-real-ip
  # Its own database on the server; whatever else is there is left alone. Kept if it is there, because
  # after a restore the name is another one.
  have_var DATABASE_URL || put DATABASE_URL "$(database_url apiglimpse)"
  for v in RESEND_API_KEY RESEND_FROM_EMAIL ADMIN_EMAIL COMPANY_API_TOKEN LEADS_AGENT_TOKEN \
           STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET STRIPE_PRICE_PRO LEADS_NOTIFY_EMAIL LEGAL_REVIEWED FUNNEL_TRACKING; do
    [ -z "$(secret $v)" ] || put $v "$(secret $v)"
  done
  # Made once and kept, so people stay signed in across releases.
  have_var SESSION_SECRET || put SESSION_SECRET "$(openssl rand -hex 32)"
  have_var PREVIEW_TOKEN || put PREVIEW_TOKEN "$(openssl rand -hex 24)"
  if [ "$target" = demo ]; then put NOINDEX true; fi
  railway domain list "${on[@]}" --service "$APP" --json | grep up.railway.app >/dev/null \
    || railway domain "${on[@]}" --service "$APP" --port 8080 --json >/dev/null
  echo "$target is set up"
}

# One command on the database's machine. BACKUP_SSH_KEY: a key file without a passphrase.
on_db() { railway ssh "${on[@]}" --service "$DB" ${BACKUP_SSH_KEY:+-i "$BACKUP_SSH_KEY"} -- "$@"; }

KEY=$HOME/.config/apiglimpse-backup.env
passphrase() {
  [ -f "$KEY" ] || { echo "no $KEY"; return 1; }
  set -a; . "$KEY"; set +a
  [ -n "${BACKUP_PASSPHRASE:-}" ] || { echo "no BACKUP_PASSPHRASE in $KEY"; return 1; }
}

# pg_restore reads the whole dump, so a cut-off one fails too (-l would only read its contents list).
readable() {
  openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$1" \
    | docker run --rm -i postgres:18-alpine pg_restore -f /dev/null
}

# Dumps hold customer accounts, so they are encrypted on disk. Restore: README.
backup() {
  local db out list
  [ -f "$KEY" ] || ( umask 077; echo "BACKUP_PASSPHRASE=$(openssl rand -hex 32)" >"$KEY" )
  passphrase
  mkdir -p "$BACKUPS"
  if ! list=$(on_db psql -U postgres -Atc "select datname from pg_database where not datistemplate" | tr -d '\r') || [ -z "$list" ]; then
    echo "no backup: can't list the databases on $DB over SSH: $list"
    echo "The key must be on the Railway account and work without a passphrase (README, Backups)."; return 1
  fi
  grep -qx apiglimpse <<<"$list" || { echo "no backup: $DB has no apiglimpse database: $list"; return 1; }
  for db in $list; do
    [[ $db =~ ^[A-Za-z0-9_-]+$ ]] || { echo "no backup: unexpected answer from $DB: $list"; return 1; }
  done
  for db in $list; do
    out="$BACKUPS/$target-$db-$(date +%Y%m%d-%H%M%S).dump.enc"
    # Only a complete, readable dump gets the final name.
    if ! { on_db bash -c "set -o pipefail; pg_dump -U postgres -Fc $db | base64" | base64 -di \
        | openssl enc -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -out "$out.part" \
        && readable "$out.part" && mv "$out.part" "$out"; }; then
      rm -f "$out.part"; echo "$db: the dump failed or is not readable"; return 1
    fi
    echo "backup $out ($(stat -c %s "$out") bytes)"
    # The privacy page promises old copies go after about 30 days. Only this database's own dumps,
    # and only now that a newer good one exists: while backups fail, nothing is removed.
    find "$BACKUPS" -maxdepth 1 -type f -mtime +30 \
      -name "$target-$db-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].dump.enc" -print -delete
  done
}

# The live database is not touched. The dump travels over SSH and is never written unencrypted.
restore() {
  local name; name=apiglimpse_$(date +%Y%m%d_%H%M%S)
  [ -f "$arg" ] || { echo "which backup? $0 $target restore $BACKUPS/$target-apiglimpse-DATE.dump.enc"; return 2; }
  passphrase
  readable "$arg" || { echo "$arg can't be read"; return 1; }
  on_db createdb -U postgres "$name"
  if ! openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$arg" | base64 \
      | on_db bash -c "set -o pipefail; base64 -d | pg_restore --no-owner --exit-on-error --single-transaction -U postgres -d $name"; then
    echo "the restore failed; the live database is untouched, $name is empty"; return 1
  fi
  echo "restored into $name on $DB:"
  on_db psql -U postgres -d "$name" -Atc 'select (select count(*) from "User") || '"' accounts, '"' || (select count(*) from "Service") || '"' services, '"' || (select count(*) from "Endpoint") || '"' endpoints, newest change '"' || coalesce((select max("updatedAt") from "Endpoint")::text, '"'none'"')'
  echo "The app still uses $(database_in_use). To switch: $0 $target use-database $name"
}

database_in_use() { railway variable list "${on[@]}" --service "$APP" --json | jq -r .DATABASE_URL | sed 's|.*/||; s|?.*||'; }

# The app starts again with it, and runs newer migrations on it first. If that fails, the old one stays.
use-database() {
  local before running new; before=$(database_in_use)
  [[ $arg =~ ^apiglimpse(_[0-9_]+)?$ ]] || { echo "the name of a database that restore made, or apiglimpse"; return 2; }
  [ "$(on_db psql -U postgres -Atc "select 1 from pg_database where datname = '$arg'" | tr -d '\r')" = 1 ] || { echo "$DB has no database $arg"; return 1; }
  running=$(railway deployment list "${on[@]}" --service "$APP" --json | jq -r '[.[] | select(.status=="SUCCESS")][0].id // empty')
  [ -n "$running" ] || { echo "the app isn't running; deploy it first"; return 1; }
  put DATABASE_URL "$(database_url "$arg")"
  # The image that runs now, not a new build.
  if ! { new=$(railway api 'mutation($id: String!) { deploymentRedeploy(id: $id, usePreviousImageTag: true) { id } }' \
        --raw-var "id=$running" | jq -er .data.deploymentRedeploy.id) && wait_for "$APP" "$new" && smoke; }; then
    put DATABASE_URL "$(database_url "$before")"
    echo "not switched: the running copy still uses $before"; return 1
  fi
  echo "the app uses $arg. To go back: $0 $target use-database $before"
}

url() { railway domain list "${on[@]}" --service "$APP" --json | grep -oE '[a-z0-9-]+\.up\.railway\.app' | head -1; }

smoke() {
  PREVIEW_TOKEN=$(railway variable list "${on[@]}" --service "$APP" --json | jq -r .PREVIEW_TOKEN) \
    node "$here/smoke.mjs" "https://$(url)" "$SITE_DOMAIN" "$MARKETING_HOST"
}

deploy() {
  glimpse check | grep -qx ok || { echo "the company is paused"; exit 1; }
  [ -z "$(git -C "$repo" status --porcelain)" ] || { echo "commit first: only committed code is deployed"; exit 1; }
  if [ "$target" = production ]; then
    git -C "$repo" fetch -q origin main
    [ "$(git -C "$repo" rev-parse HEAD)" = "$(git -C "$repo" rev-parse origin/main)" ] || { echo "production runs origin/main only"; exit 1; }
  fi
  python3 -I "$HOME/.local/share/security/sec.py" check "$repo"
  if [ "$(latest "$DB" | cut -d' ' -f2)" != SUCCESS ]; then
    # From its image: after "stop" there is no deployment left to repeat. The volume stays.
    echo "starting $DB"; railway redeploy "${on[@]}" --service "$DB" --from-source --yes >/dev/null
    sleep 5; wait_for "$DB" "$(latest "$DB" | cut -d' ' -f1)"
  fi
  backup
  local rev; rev=$(git -C "$repo" rev-parse --short HEAD)
  local before; before=$(latest "$APP")
  ( cd "$repo" && railway up --detach "${on[@]}" --service "$APP" -m "$rev" >/dev/null )
  for _ in $(seq 30); do [ "$(latest "$APP")" = "$before" ] && sleep 2 || break; done
  wait_for "$APP" "$(latest "$APP" | cut -d' ' -f1)"
  smoke
}

rollback() {
  local prev
  prev=$(railway deployment list "${on[@]}" --service "$APP" --json \
    | jq -r '[.[] | select(.status=="REMOVED" or .status=="SUCCESS")][1].id // empty')
  [ -n "$prev" ] || { echo "no earlier deployment"; exit 1; }
  railway api 'mutation($id: String!) { deploymentRollback(id: $id) }' --variables "{\"id\":\"$prev\"}" >/dev/null
  sleep 5; wait_for "$APP" "$(latest "$APP" | cut -d' ' -f1)"
  echo "Migrations are not undone; if the old version can't use the new tables, restore a dump (README)."
}

status() {
  railway status "${on[@]}"
  railway metrics "${on[@]}" --all --since "${SINCE:-1h}" --cpu --memory --network || true
  railway usage projects --project "$PROJECT" --json \
    | jq -r '"this billing month: $\(.currentUsageDollars)", (.services[] | "  \(.name): memory $\(.memoryDollars) cpu $\(.cpuDollars) egress $\(.egressDollars) volume $\(.volumeDollars)")'
}

stop() { for s in "$APP" "$DB"; do railway down "${on[@]}" --service "$s" --yes || true; done; }

case $cmd in
  setup | backup | restore | use-database | deploy | smoke | rollback | status | stop) $cmd ;;
  *) sed -n 2,22p "$0"; exit 2 ;;
esac
