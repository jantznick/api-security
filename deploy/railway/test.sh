#!/usr/bin/env bash
# railway.sh must never reach a project that isn't ours. Runs with a fake `railway`: no network.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/home" "$tmp/deploy"
cat >"$tmp/bin/railway" <<'F'
#!/usr/bin/env bash
echo "$*" >>"$CALLS"
echo '[]'
F
chmod +x "$tmp/bin/railway"
export CALLS=$tmp/calls HOME=$tmp/home PATH=$tmp/bin:$PATH
fail() { echo "FAIL $*"; exit 1; }
run() { : >"$CALLS"; bash "$1/railway.sh" "${@:2}" >"$tmp/out" 2>&1; }

for t in demo:50f2fa44-a1cd-4fe2-bdd5-867654966cea production:1245b219-9aa3-48a9-89ce-2aed2b12d1ed; do
  run "$here" "${t%%:*}" stop || fail "${t%%:*} stop"
  [ "$(wc -l <"$CALLS")" = 2 ] || fail "expected two calls"
  if grep -vqF -- "--project ${t#*:} --environment production --service" "$CALLS"; then fail "$(cat "$CALLS")"; fi
done

# A wrong ID in targets.env, or one slipped in by the sign-in file, stops before any call.
cp "$here/railway.sh" "$tmp/deploy/"
stops() { if run "$tmp/deploy" "$1" stop; then fail "$2 was accepted"; fi; [ ! -s "$CALLS" ] || fail "$2 reached Railway"; }
sed 's/^\(DEMO\|PRODUCTION\)_PROJECT=.*/\1_PROJECT=00000000-0000-0000-0000-000000000000/' "$here/targets.env" >"$tmp/deploy/targets.env"
stops demo "a wrong project"; stops production "a wrong project"
sed 's/^DEMO_PROJECT=.*/DEMO_PROJECT=/' "$here/targets.env" >"$tmp/deploy/targets.env"
stops demo "an empty project"
sed 's/^DEMO_PROJECT=.*/DEMO_PROJECT=1245b219-9aa3-48a9-89ce-2aed2b12d1ed/' "$here/targets.env" >"$tmp/deploy/targets.env"
stops demo "production as demo"
cp "$here/targets.env" "$tmp/deploy/"; mkdir -p "$HOME/.config"
echo 'PROJECT=00000000-0000-0000-0000-000000000000' >"$HOME/.config/apiglimpse-railway.env"
stops demo "a project from the sign-in file"

# Each call in the script names the project. The rest take none: "api" goes by ID, "ssh keys" is
# the account's, "add" runs in a folder linked to the project just before.
sed 's/ # .*//; /^ *#/d' "$here/railway.sh" | grep -oE '\brailway (add|api|deployment|domain|down|link|logs|metrics|redeploy|service|ssh|status|up|usage|variable)\b.*' \
  | grep -vE '^railway (api|add|ssh keys) |"\$\{on\[@\]\}"|--project "\$PROJECT"' >"$tmp/bare" || true
[ ! -s "$tmp/bare" ] || fail "no project: $(cat "$tmp/bare")"
echo "railway.sh: ok"
