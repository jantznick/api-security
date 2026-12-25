#!/usr/bin/env bash
# The backup job with a fake Railway, chat and pg_restore: no network, posts nothing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/home/.config" "$tmp/b" "$tmp/job/railway"
cp "$here/backup.sh" "$tmp/job/"; cp "$here/../railway/railway.sh" "$here/../railway/targets.env" "$tmp/job/railway/"
cat >"$tmp/bin/railway" <<'F'
#!/usr/bin/env bash
case "$*" in
  *psql*) [ "$MODE" != down ] || { echo '{"status":"no_ssh_key"}'; exit 10; }; [ "$MODE" = nodb ] && echo postgres || printf 'apiglimpse\npostgres\n' ;;
  *pg_dump*) [ "$MODE" = empty ] || echo GOOD | base64; [ "$MODE" != broken ] ;;
esac
F
printf '#!/bin/sh\ngrep -q GOOD\n' >"$tmp/bin/docker"
printf '#!/bin/sh\n[ -z "$CHAT_DOWN" ] || exit 1\necho "$*" >>"$POSTS"\n' >"$tmp/bin/chat"
chmod +x "$tmp"/bin/*
export HOME=$tmp/home PATH=$tmp/bin:$PATH AG_BACKUPS=$tmp/b AG_CHAT=$tmp/bin/chat AG_BACKUP_STATE=$tmp/state POSTS=$tmp/posts AG_RETRY_SECONDS=0 CHAT_DOWN=
echo 'BACKUP_PASSPHRASE=test' >"$HOME/.config/apiglimpse-backup.env"; : >"$POSTS"
fail() { echo "FAIL $*"; exit 1; }
run() { MODE=$1 bash "$tmp/job/backup.sh" run >"$tmp/out" 2>&1; }
check() { SERVICE_RESULT=$1 bash "$tmp/job/backup.sh" check >>"$tmp/out" 2>&1; }
posts() { [ "$(wc -l <"$POSTS")" = "$1" ] || fail "$2: $(cat "$POSTS")"; }

old=20250101-000000.dump.enc
keep=("demo-apiglimpse-$old" "production-apiglimpse-old-$old" "production-gone-$old" notes.txt)
for f in "production-apiglimpse-$old" "production-postgres-$old" "${keep[@]}"; do touch -d '60 days ago' "$tmp/b/$f"; done

# While backups fail nothing is removed, and each failure is a failure.
for m in down nodb empty broken; do
  if run $m; then fail "$m passed"; fi
  [ "$(find "$tmp/b" -type f | wc -l)" = 6 ] || fail "$m changed the dumps"
done
CHAT_DOWN=1; export CHAT_DOWN; if check exit-code; then fail "a post that failed counted as sent"; fi; CHAT_DOWN=
check exit-code; posts 1 "one message"; grep -q '^post --to glimpse .*backup failed' "$POSTS" || fail "wrong message"
check timeout; posts 1 "a second message on one day"
echo 2025-01-01 >"$tmp/state/last-alert"; check timeout; posts 2 "no message the next day"
echo 2025-01-01 >"$tmp/state/last-alert"; check success; posts 3 "an old dump was not reported"

# A good run removes only this target's own old dumps of the databases it just saved.
run good || fail "good: $(cat "$tmp/out")"
[ ! -e "$tmp/b/production-apiglimpse-$old" ] && [ ! -e "$tmp/b/production-postgres-$old" ] || fail "old dumps stayed"
for f in "${keep[@]}"; do [ -e "$tmp/b/$f" ] || fail "$f was removed"; done
rm "$tmp/state/last-alert"; check success; posts 3 "a message after a good run"
echo "backup.sh: ok"
