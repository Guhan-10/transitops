#!/usr/bin/env bash
# Stage 2.3 check: restore a dump made by dump.sh into a SCRATCH database, apply every
# migration in backend/migrations to it, and confirm no rows were lost.
# The database the dump came from is never touched.
#
#   DB_HOST=localhost DB_PORT=3306 DB_USER=root DB_PASSWORD=... \
#     scripts/db/migrate-copy.sh backups/transitops-<stamp>.sql [scratch_db_name]
#
# The scratch database (default: transitops_migrate_check) must not already exist.
# It is dropped afterwards unless KEEP_MIGRATED=1.
set -euo pipefail

DUMP="${1:?Usage: migrate-copy.sh <dump.sql> [scratch_db_name]}"
COUNTS="${DUMP%.sql}.counts"
SCRATCH="${2:-transitops_migrate_check}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$(cd "$HERE/../../backend" && pwd)"

: "${DB_USER:?Set DB_USER}"
export MYSQL_PWD="${DB_PASSWORD:-${MYSQL_PWD:-}}"
HOST_ARGS=(-h "${DB_HOST:-localhost}" -P "${DB_PORT:-3306}" -u "$DB_USER")
q() { mysql "${HOST_ARGS[@]}" -N -B -e "$1" < /dev/null; }  # never let mysql read the loop's stdin

EXISTS=$(q "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$SCRATCH'")
if [ "$EXISTS" != "0" ]; then
  echo "Scratch database '$SCRATCH' already exists; pick another name or drop it first." >&2
  exit 2
fi
# From here on, a database called $SCRATCH is one this script made.
if [ "${KEEP_MIGRATED:-0}" != "1" ]; then
  trap 'q "DROP DATABASE IF EXISTS \`$SCRATCH\`" || true' EXIT
fi

echo "1/3  Restoring $DUMP into $SCRATCH"
KEEP_RESTORE=1 "$HERE/verify-restore.sh" "$DUMP" "$SCRATCH"

echo "2/3  Applying migrations"
(cd "$BACKEND" && DB_NAME="$SCRATCH" node scripts/migrate.js)

echo "3/3  Checking row counts after migrating"
FAIL=0
while IFS=$'\t' read -r table expected; do
  actual=$(q "SELECT COUNT(*) FROM \`$SCRATCH\`.\`$table\`")
  if [ "$actual" = "$expected" ]; then printf 'OK    %-20s %s\n' "$table" "$actual"
  else printf 'FAIL  %-20s expected %s, got %s\n' "$table" "$expected" "$actual"; FAIL=1; fi
done < "$COUNTS"

T="\`$SCRATCH\`.trips"
echo
echo "Completed trips marked \"no actual distance\": $(q "SELECT COUNT(*) FROM $T WHERE status='Completed' AND actual_distance IS NULL")"
echo "Trips on the road given a start reading:     $(q "SELECT COUNT(*) FROM $T WHERE status='Dispatched' AND start_odometer IS NOT NULL")"
BAD=$(q "SELECT COUNT(*) FROM $T WHERE final_odometer < start_odometer")
echo "Trips with final odometer below start:       $BAD"
[ "$BAD" = "0" ] || FAIL=1

if [ "$FAIL" = "1" ]; then echo "Migration check FAILED." >&2; exit 1; fi
echo "Migration check passed: the dump migrates cleanly."
