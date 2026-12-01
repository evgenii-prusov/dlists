# dlists

A shared grocery list for a household of two ([dlists.dev](https://dlists.dev)).

What to build and why: [`docs/requirements.md`](docs/requirements.md);
architecture and API: [`docs/design.md`](docs/design.md); mobile UI:
[`docs/ui.md`](docs/ui.md).

## Stack

- **Backend:** Python, [Litestar](https://litestar.dev), SQLAlchemy 2 (async), Alembic, SQLite, managed with [uv](https://docs.astral.sh/uv/)
- **Frontend:** React 19, TypeScript, TanStack Router + Query, Tailwind CSS 4, Vite

## Quickstart

```sh
make install    # uv sync + npm install
make start      # backend + frontend in the background
make status     # what is running, and where
make logs       # tail both logs
make stop
```

Then open http://localhost:5180 and sign up with the invite code
`test-invite-code`.

The backend serves the API on `:8020` and the Vite dev server runs on `:5180`,
proxying `/api` to it. Neither is the usual default, so dlists runs alongside
dtasks (`:8010`/`:5173`) and other local projects on `:8000`. `make start` runs
`alembic upgrade head` first, so a fresh clone gets its schema; starting the
backend by hand without that leaves you with a running server that answers every
request with `no such table: users`. The dev invite code is set by the make
targets via `DLISTS_INVITE_CODE`.

To run either half in the foreground instead, use `make dev-backend` or
`make dev-frontend`. `make help` lists every target.

Tests:

```sh
make test       # backend pytest + frontend vitest and Playwright
make test-e2e   # end-to-end only; Playwright starts the servers itself
```

Pre-commit hooks (ruff, oxlint, tsc):

```sh
uv tool install pre-commit
pre-commit install
```
