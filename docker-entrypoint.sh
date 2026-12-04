#!/bin/sh
set -e

# Exported, or the app defaults to ephemeral storage while Litestream backs up an empty /data/brewlab.db.
DB="${BREWLAB_DB:-/data/brewlab.db}"
export BREWLAB_DB="$DB"
mkdir -p "$(dirname "$DB")"

# node --run, not pnpm, which checks the lockfile against the registry and makes boot depend on npm.
cd /app/server

# Litestream is opt-in via LITESTREAM_REPLICA_URL; unset, warn on every boot that there is no backup.
if [ -n "$LITESTREAM_REPLICA_URL" ]; then
  echo "  litestream  restoring $DB if the volume is empty"
  litestream restore -if-db-not-exists -if-replica-exists -o "$DB" "$LITESTREAM_REPLICA_URL"

  echo "  litestream  replicating $DB -> $LITESTREAM_REPLICA_URL"
  exec litestream replicate -exec "node --run start" "$DB" "$LITESTREAM_REPLICA_URL"
fi

echo "  litestream  DISABLED (LITESTREAM_REPLICA_URL unset) — this volume is the only copy"
exec node --run start
