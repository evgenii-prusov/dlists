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

Not set up yet. The nightly SQLite backup with offsite sync is `dlists-bf5.13`.
Until then the only copy of the data is the `dlists-data` volume on the VM.

## First-run smoke test (dlists-bf5.12)

Do this from a phone and from a desktop browser.

- [ ] https://dlists.dev shows a valid certificate.
- [ ] Signup with the invite code creates an account. Do this for both household members.
- [ ] Login lands on the "Hello, <name>" page.
- [ ] Logout returns to the login page.
- [ ] Login with a wrong password is rejected.
