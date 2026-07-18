#!/usr/bin/env bash
# Container entrypoint: prepare the DB, then run the worker + web server together.
set -euo pipefail

echo "[start] preparing database…"
# Create/upgrade the SQLite schema (idempotent). --skip-generate: client already built.
npx prisma db push --skip-generate --accept-data-loss

mkdir -p "${STORAGE_DIR:-/data/uploads}"

# Run the background worker; if it dies, take the whole container down so the
# platform restarts us (a silently-dead worker would leave jobs stuck PENDING).
echo "[start] launching worker…"
npx tsx worker/index.ts &
WORKER_PID=$!

term() {
  echo "[start] shutting down…"
  kill -TERM "$WORKER_PID" 2>/dev/null || true
  kill -TERM "$WEB_PID" 2>/dev/null || true
}
trap term SIGINT SIGTERM

echo "[start] launching web server on :${PORT:-3000}…"
npx next start -p "${PORT:-3000}" -H 0.0.0.0 &
WEB_PID=$!

# Exit as soon as either process exits, propagating failure.
wait -n "$WORKER_PID" "$WEB_PID"
term
exit 1
