#!/usr/bin/env bash
# Puts what is checked out here on the home copy. Steps and undo: README.md here.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
data=${AG_DATA:-/mnt/media/b/glimpse/data}
stamp=$(date +%Y%m%d-%H%M%S)
dump=$data/home-before-$stamp.dump
old=apiglimpse-app:rollback-$stamp

python3 -I "$HOME/.local/share/security/sec.py" check "$here/../.."

( umask 077; docker exec ag-db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' >"$dump.part" )
docker exec -i ag-db pg_restore -f /dev/null <"$dump.part" # a cut-off copy fails here
mv "$dump.part" "$dump"
docker tag "$(docker inspect -f '{{.Image}}' ag-app)" "$old"

undo() {
  cat <<U
To go back to the older image:
  docker tag $old apiglimpse-app:latest && docker compose -f $here/docker-compose.yml up -d --no-build app
To also put the database back (what came in since then is lost):
  docker stop ag-app
  docker exec -i ag-db sh -c 'dropdb -U "\$POSTGRES_USER" --maintenance-db postgres "\$POSTGRES_DB" && createdb -U "\$POSTGRES_USER" --maintenance-db postgres "\$POSTGRES_DB" && pg_restore --no-owner --exit-on-error -U "\$POSTGRES_USER" -d "\$POSTGRES_DB"' <$dump
  docker start ag-app
U
}
trap 'echo "the update failed"; undo' ERR

docker compose -f "$here/docker-compose.yml" up -d --build
for _ in $(seq 60); do
  state=$(docker inspect -f '{{.State.Health.Status}}' ag-app)
  [ "$state" = healthy ] && break
  sleep 3
done
[ "$state" = healthy ]
echo "ag-app runs $(git -C "$here" rev-parse --short HEAD)"
undo
