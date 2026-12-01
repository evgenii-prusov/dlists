#!/usr/bin/env bash
# Nightly backup for dlists, run on the VM host (systemd timer dlists-backup).
#
# 1. Snapshot the live database inside the app container, then prune old
#    snapshots (backup_db.py, GFS retention). Snapshots land in the
#    dlists-data volume at /data/db_backups.
# 2. Copy that directory out of the volume into a staging folder on the host.
#    The volume lives under /var/lib/docker, which the ubuntu user can't read
#    directly, so the copy runs in a throwaway container from the app image.
# 3. Mirror the staging folder to object storage (backup_sync.sh).
#
# Each step stops the run on failure, so the offsite copy can't drift from
# the local one. Run it by hand from the repo checkout: scripts/backup_nightly.sh
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="${DLISTS_BACKUP_STAGE:-$HOME/dlists-backup-stage}"
cd "$REPO"

echo "== 1/3 snapshot and prune inside the app container"
docker compose exec -T app python /app/scripts/backup_db.py

echo "== 2/3 stage snapshots from the dlists-data volume to $STAGE"
rm -rf "$STAGE"
mkdir -p "$STAGE"
docker compose run --rm -T --no-deps --entrypoint sh \
    -u "$(id -u):$(id -g)" \
    -v "$STAGE:/out" app \
    -c 'set -e; cp /data/db_backups/dlists.*.sqlite /out/'

echo "== 3/3 mirror offsite"
"$REPO/scripts/backup_sync.sh" "$STAGE" dlists/db_backups
