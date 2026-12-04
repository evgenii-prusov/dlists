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
# 4. Do the same for product photos (/data/photos). Their files are named by
#    hash and never change or go away, so a plain mirror is the backup; there
#    are no snapshots of them. Skipped while no photo has been uploaded.
#
# Each step stops the run on failure, so the offsite copy can't drift from
# the local one. Run it by hand from the repo checkout: scripts/backup_nightly.sh
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="${DLISTS_BACKUP_STAGE:-$HOME/dlists-backup-stage}"
PHOTO_STAGE="${DLISTS_PHOTO_STAGE:-$HOME/dlists-photo-stage}"
cd "$REPO"

echo "== 1/4 snapshot and prune inside the app container"
docker compose exec -T app python /app/scripts/backup_db.py

echo "== 2/4 stage snapshots from the dlists-data volume to $STAGE"
rm -rf "$STAGE"
mkdir -p "$STAGE"
docker compose run --rm -T --no-deps --entrypoint sh \
    -u "$(id -u):$(id -g)" \
    -v "$STAGE:/out" app \
    -c 'set -e; cp /data/db_backups/dlists.*.sqlite /out/'

echo "== 3/4 mirror offsite"
"$REPO/scripts/backup_sync.sh" "$STAGE" dlists/db_backups

echo "== 4/4 stage and mirror product photos"
rm -rf "$PHOTO_STAGE"
mkdir -p "$PHOTO_STAGE"
docker compose run --rm -T --no-deps --entrypoint sh \
    -u "$(id -u):$(id -g)" \
    -v "$PHOTO_STAGE:/out" app \
    -c 'set -e; if [ -d /data/photos ]; then find /data/photos -maxdepth 1 -type f ! -name "*.part" -exec cp {} /out/ +; fi'
if [ -n "$(ls -A "$PHOTO_STAGE")" ]; then
    "$REPO/scripts/backup_sync.sh" "$PHOTO_STAGE" dlists/photos
else
    echo "No product photos yet; nothing to mirror."
fi
