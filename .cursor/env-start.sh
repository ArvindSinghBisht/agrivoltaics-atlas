#!/usr/bin/env bash
# Cloud Agent start: local PostGIS + Next.js portal on port 3847.
set -euo pipefail

REPO=""
for d in /agent/repos/agrivoltaics-atlas /agent/repos/tmp-26ee3328ca0fd3c7; do
  if [ -d "$d" ]; then
    REPO="$d"
    break
  fi
done
if [ -z "$REPO" ]; then
  echo "agrivoltaics-atlas repository not found under /agent/repos" >&2
  exit 1
fi
cd "$REPO" || exit $?

sudo pg_ctlcluster 16 main start 2>/dev/null || sudo service postgresql start || true
for _ in $(seq 1 30); do
  if sudo -u postgres pg_isready -q; then
    break
  fi
  sleep 1
done
sudo -u postgres pg_isready -q

if [ -z "${DATABASE_URL:-}" ]; then
  export DATABASE_URL='postgresql://iaa_owner:iaa_local_dev@127.0.0.1:5432/iaa'
  export MIGRATION_DATABASE_URL='postgresql://iaa_owner:iaa_local_dev@127.0.0.1:5432/iaa'
  export AUTH_MODE="${AUTH_MODE:-local}"
fi

exec npm run dev -- --hostname 0.0.0.0 --port 3847
