# Deploy runbook

dlists runs as one container, `app`, behind the shared Caddy edge in
[dinfra](https://github.com/evgenii-prusov/dinfra). The app publishes no ports.
It joins the external `web` network as `dlists-app`, and dinfra's Caddyfile
routes `dlists.dev` to it. The VM is shared with dtasks.

- Public URL: https://dlists.dev
- Health: https://dlists.dev/api/health returns `{"status":"ok"}`
- VM: `ubuntu@92.5.41.82`, host alias `oci` in `~/.ssh/config`
- Clone on the VM: `~/dlists`
- Data: the `dlists-data` volume (`/data/dlists.sqlite`, `/data/sessions`)

## Normal deploy (CD)

Merging to `main` deploys. The `CD` workflow (`.github/workflows/cd.yml`):

1. builds the arm64 image and pushes `ghcr.io/evgenii-prusov/dlists` as `:latest` and `:<sha>`;
2. SSHes to the VM as `SERVER_USER`, runs `docker compose pull app` and `up -d` in `~/dlists`;
3. polls https://dlists.dev/api/health for up to 2 minutes and fails the run if it never reports `ok`.

Check a deploy in GitHub Actions. Then, on the VM, confirm the container runs
the new image:

```sh
ssh oci 'cd ~/dlists && docker compose ps'
```

Migrations run on container start (`docker-entrypoint.sh` runs
`alembic upgrade head`). The app waits for migrations before it serves.

**Known gap:** CD updates the image, not the `~/dlists` checkout. If
`docker-compose.yml`, `Dockerfile` or `docker-entrypoint.sh` changed, pull the
checkout on the VM before the deploy runs, or the old file is used:

```sh
ssh oci 'cd ~/dlists && git pull --ff-only'
```

## Manual redeploy

```sh
ssh oci 'cd ~/dlists && git pull --ff-only && docker compose pull app && docker compose up -d'
```

## First-time VM setup (already done, for a rebuild)

- Docker Engine and the compose plugin installed.
- The external network exists: `docker network create web`.
- dinfra's edge stack is running and has a `dlists.dev` site block for `dlists-app:8000`.
- DNS for `dlists.dev` points at the VM. Ports 80 and 443 are open.
- `~/dlists` is cloned, and `.env` holds `DLISTS_INVITE_CODE`.
- `docker login ghcr.io` is done, if the package is private. It's public, so the pull works without it.

## Environment

| Variable | Where it's set | Purpose |
| --- | --- | --- |
| `DLISTS_INVITE_CODE` | `~/dlists/.env` on the VM | Required on signup. Hand it to household members only. |
| `DLISTS_DB_PATH` | `docker-compose.yml` | Fixed to `/data/dlists.sqlite` in the volume. |
| `DLISTS_SESSION_DIR` | `docker-compose.yml` | Fixed to `/data/sessions` in the volume. |
| `DLISTS_SECURE_COOKIES` | `docker-compose.yml` | Fixed to `1`. Session cookies get the `Secure` flag. |
| `FORWARDED_ALLOW_IPS` | `docker-compose.yml` | `*`. Trusts Caddy's `X-Forwarded-For`, so the login rate limit counts per user IP. |

`.env` is gitignored. Don't commit it.

## Invite codes

Signup needs the invite code. Existing accounts are unaffected by a change.

To rotate the code:

1. Edit `DLISTS_INVITE_CODE` in `~/dlists/.env` on the VM.
2. `docker compose up -d` in `~/dlists`. The container is recreated with the new value.

## Password reset

dlists sends no email. Reset is manual, by the operator, on the VM:

```sh
ssh -t oci 'cd ~/dlists && docker compose exec app python /app/scripts/reset_password.py you@example.com'
```

It prompts for the new password twice (minimum length in `app/auth.py`). Use
`ssh -t`, or the password prompt doesn't work. It prints
`No user found with email ...` if the address is unknown.

## Logs and checks

```sh
ssh oci 'cd ~/dlists && docker compose logs --tail=100 app'
ssh oci 'docker inspect --format "{{.State.Health.Status}}" dlists-app-1'
curl -fsS https://dlists.dev/api/health
```

## Backups

Every night at 03:30 UTC the `dlists-backup` systemd timer runs
`scripts/backup_nightly.sh` on the VM:

1. `backup_db.py` (inside the app container) takes a consistent snapshot of the
   database with SQLite's online backup API, and prunes old ones. Snapshots are
   named `dlists.YYYYMMDD_HHMMSS.sqlite` in the volume at `/data/db_backups`.
   Retention: every daily snapshot for 30 days, one per ISO week up to 60 days,
   then one per month.
2. The snapshots are copied out of the `dlists-data` volume into
   `~/dlists-backup-stage`.
3. `backup_sync.sh` mirrors that folder to the shared OCI bucket at
   `backups/dlists/db_backups` with rclone (same `ocibackup` remote as dtasks).
   The bucket keeps deleted and overwritten objects for 30 days.

4. Product photos (`/data/photos`) are copied out to `~/dlists-photo-stage` and
   mirrored to `backups/dlists/photos`. Their files are named by hash and never
   change or get deleted, so the mirror is the whole backup. Skipped while there
   are none.

Worst case, a restore loses up to one day of writes.

### Install or update the timer (VM, once)

```sh
ssh oci 'cd ~/dlists && git pull --ff-only && sudo cp deploy/systemd/dlists-backup.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now dlists-backup.timer'
```

### Check and run

```sh
ssh oci 'systemctl list-timers dlists-backup.timer'        # next run
ssh oci 'journalctl -u dlists-backup.service -n 50'       # last run output
ssh oci '~/dlists/scripts/backup_nightly.sh'              # run now
```

### Restore

Use this to replace the live database with a snapshot. Writes made after the
snapshot are lost.

1. List the snapshots. Offsite, or locally inside the container:
   ```sh
   ssh oci 'rclone ls ocibackup:backups/dlists/db_backups | tail -5'
   ssh oci 'cd ~/dlists && docker compose exec -T app ls /data/db_backups'
   ```
2. Download the snapshot you want, for example:
   ```sh
   ssh oci 'mkdir -p ~/dlists-restore && rclone copy ocibackup:backups/dlists/db_backups/dlists.20261201_033000.sqlite ~/dlists-restore/'
   ```
3. Stop the app, then copy the snapshot over the live database:
   ```sh
   ssh oci 'cd ~/dlists && docker compose stop app && \
     docker compose run --rm -T --no-deps --entrypoint sh -v ~/dlists-restore:/in:ro app \
       -c "cp /in/dlists.20261201_033000.sqlite /data/dlists.sqlite && rm -f /data/dlists.sqlite-wal /data/dlists.sqlite-shm" && \
     docker compose start app'
   ```
4. Photos are not in the snapshot. If `/data/photos` was lost too, copy them back:
   ```sh
   ssh oci 'rclone copy ocibackup:backups/dlists/photos ~/dlists-restore/photos && cd ~/dlists && \
     docker compose run --rm -T --no-deps --entrypoint sh -v ~/dlists-restore/photos:/in:ro app \
       -c "mkdir -p /data/photos && cp -n /in/* /data/photos/"'
   ```
5. Check the health endpoint and log in.

### Restore drill (done before real data; repeat after changes to the backup)

The drill restores into a scratch volume, so the live database is not touched:

```sh
ssh oci 'docker volume create dlists-restore-drill && \
  docker run --rm -v dlists-restore-drill:/data -v ~/dlists-restore:/in:ro --entrypoint sh ghcr.io/evgenii-prusov/dlists:latest \
    -c "cp /in/dlists.20261201_033000.sqlite /data/dlists.sqlite && python -c \"import sqlite3; print(sqlite3.connect(\\\"/data/dlists.sqlite\\\").execute(\\\"pragma integrity_check\\\").fetchone())\""'
```

Then boot the app on that volume on a spare local port and check health:

```sh
ssh oci 'docker run -d --name dlists-restore-drill-app -p 127.0.0.1:8031:8000 -v dlists-restore-drill:/data \
  -e DLISTS_INVITE_CODE=unused -e DLISTS_DB_PATH=/data/dlists.sqlite -e DLISTS_SESSION_DIR=/data/sessions \
  ghcr.io/evgenii-prusov/dlists:latest && sleep 10 && curl -fsS http://127.0.0.1:8031/api/health'
```

Clean up afterwards: `docker rm -f dlists-restore-drill-app && docker volume rm dlists-restore-drill`.

The drill on the dev host restored a local snapshot the same way: integrity
check `ok`, the app booted, and a test account logged in.

## First-run smoke test (dlists-bf5.12)

Do this from a phone and from a desktop browser.

- [ ] https://dlists.dev shows a valid certificate.
- [ ] Signup with the invite code creates an account. Do this for both household members.
- [ ] Login lands on the "Hello, <name>" page.
- [ ] Logout returns to the login page.
- [ ] Login with a wrong password is rejected.
