#!/usr/bin/env bash
# The daily backup of the production database. Started by apiglimpse-backup.timer.
#   backup.sh run      back up, with three tries
#   backup.sh check    runs after every "run", even a killed one: posts to the company chat if it
#                      failed or the newest good dump is too old, at most once a day
#   backup.sh install  copy the scripts from origin/main and turn the timer on
# Settings and restore: deploy/railway/README.md, Backups.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
BACKUPS=${AG_BACKUPS:-/mnt/media/b/glimpse/data/backups}
STATE=${AG_BACKUP_STATE:-$HOME/.local/state/apiglimpse-backup}
CHAT=${AG_CHAT:-$HOME/.local/bin/house-chat}
HOME_COPY=$HOME/.local/share/apiglimpse-backup
MAX_AGE_HOURS=36

run() {
  local try
  for try in 1 2 3; do
    if timeout -k 30 900 bash "$here/railway/railway.sh" production backup; then return 0; fi
    echo "try $try failed"
    if [ "$try" -lt 3 ]; then sleep "${AG_RETRY_SECONDS:-600}"; fi
  done
  return 1
}

check() {
  local newest age why='' last=none today
  # systemd sets SERVICE_RESULT; it is not "success" after a failure or a time-out.
  if [ "${SERVICE_RESULT:-unknown}" != success ]; then why="the daily database backup failed"; fi
  newest=$(find "$BACKUPS" -maxdepth 1 -type f -name 'production-apiglimpse-*.dump.enc' -printf '%T@\n' 2>/dev/null | sort -n | tail -1 | cut -d. -f1) || true
  if [ -n "$newest" ]; then
    age=$((($(date +%s) - newest) / 3600)); last=$(date -d "@$newest" '+%b %-d, %-I:%M %p')
    if [ "$age" -ge "$MAX_AGE_HOURS" ]; then why=${why:-"the newest database backup is $age hours old"}; fi
  else
    why=${why:-"there is no database backup"}
  fi
  if [ -z "$why" ]; then echo "backup is fine, newest: $last"; return 0; fi
  echo "PROBLEM: $why (last good copy: $last)"
  today=$(date +%F); mkdir -p "$STATE"
  if [ "$(cat "$STATE/last-alert" 2>/dev/null || true)" = "$today" ]; then echo "already said so today"; return 0; fi
  "$CHAT" post --to glimpse "API Glimpse: $why. Last good copy: $last. The site itself is not affected. Details on the server: journalctl --user -u apiglimpse-backup"
  echo "$today" >"$STATE/last-alert"
}

install() {
  local repo units=$HOME/.config/systemd/user f
  repo=$(git -C "$here" rev-parse --show-toplevel)
  git -C "$repo" fetch -q origin main
  mkdir -p "$HOME_COPY/railway" "$units"
  put() { # path in the repo, where it goes; replaced in one step, so a running job isn't disturbed
    git -C "$repo" show "origin/main:$1" >"$2.new"; chmod "$3" "$2.new"; mv "$2.new" "$2"
  }
  put deploy/company/backup.sh "$HOME_COPY/backup.sh" 755
  for f in railway.sh targets.env; do put "deploy/railway/$f" "$HOME_COPY/railway/$f" 644; done
  for f in apiglimpse-backup.service apiglimpse-backup.timer; do put "deploy/company/$f" "$units/$f" 644; done
  systemctl --user daemon-reload
  systemctl --user enable --now apiglimpse-backup.timer
  git -C "$repo" rev-parse --short origin/main >"$HOME_COPY/version"
  echo "installed $(cat "$HOME_COPY/version")"
}

case ${1:-} in
  run | check | install) "$1" ;;
  *) sed -n 2,8p "$0"; exit 2 ;;
esac
