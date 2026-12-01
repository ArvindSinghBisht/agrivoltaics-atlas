#!/usr/bin/env bash
# Cloud Agent install: dependencies + local PostGIS bootstrap + WP1 setup.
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

if ! command -v psql >/dev/null 2>&1 || ! dpkg -l postgresql-16-postgis-3 >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
    postgresql postgresql-16-postgis-3 postgresql-contrib
fi

sudo pg_ctlcluster 16 main start 2>/dev/null || sudo service postgresql start || true
for _ in $(seq 1 30); do
  if sudo -u postgres pg_isready -q; then
    break
  fi
  sleep 1
done
sudo -u postgres pg_isready -q

sudo -u postgres psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'iaa_owner') THEN
    CREATE ROLE iaa_owner LOGIN SUPERUSER PASSWORD 'iaa_local_dev';
  ELSE
    ALTER ROLE iaa_owner WITH LOGIN SUPERUSER PASSWORD 'iaa_local_dev';
  END IF;
END
$$;
SELECT 'CREATE DATABASE iaa OWNER iaa_owner'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'iaa')\gexec
SQL
sudo -u postgres psql -v ON_ERROR_STOP=1 -d iaa -c "CREATE EXTENSION IF NOT EXISTS postgis;"

# Secrets win when injected. Otherwise use local PostGIS on this VM.
if [ -z "${DATABASE_URL:-}" ]; then
  export DATABASE_URL='postgresql://iaa_owner:iaa_local_dev@127.0.0.1:5432/iaa'
fi
if [ -z "${MIGRATION_DATABASE_URL:-}" ]; then
  export MIGRATION_DATABASE_URL="$DATABASE_URL"
fi
export AUTH_MODE="${AUTH_MODE:-local}"
export ADMIN_EMAIL="${ADMIN_EMAIL:-admin@iaa.local}"
export ADMIN_PASSWORD="${ADMIN_PASSWORD:-CloudAgentAdmin1!}"

# Materialize a local .env for Next.js / setup when none exists yet.
if [ ! -f .env ]; then
  umask 077
  cat > .env <<EOF
AUTH_MODE=${AUTH_MODE}
SESSION_HOURS=8
DATABASE_URL=${DATABASE_URL}
MIGRATION_DATABASE_URL=${MIGRATION_DATABASE_URL}
DB_POOL_MAX=5
LOG_LEVEL=info
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASSWORD}
EOF
fi

# Cloud Agent VMs often set NODE_ENV=production; keep devDependencies for tsx/setup/tests.
npm ci --include=dev
npm run setup
