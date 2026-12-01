from __future__ import annotations

import os
import tempfile
from collections.abc import AsyncIterator

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

# Auth config reads these at import time, so they must be set before the app import.
os.environ.setdefault("DLISTS_INVITE_CODE", "test-invite-code")
os.environ.setdefault("DLISTS_AUTH_RATE_LIMIT", "1000000")
os.environ.setdefault("DLISTS_SESSION_DIR", tempfile.mkdtemp(prefix="dlists-test-sessions-"))
# Tests have no migration step of their own; opt into the lifespan's create_all
# (prod instead runs `alembic upgrade head` before the app starts).
os.environ.setdefault("DLISTS_AUTO_CREATE_SCHEMA", "1")
# Tests drive the idle-trip logic directly; the background loop stays off.
os.environ.setdefault("DLISTS_TRIP_JANITOR", "0")

from app import db as app_db  # noqa: E402
from app import main  # noqa: E402

TEST_INVITE_CODE = os.environ["DLISTS_INVITE_CODE"]
DEFAULT_EMAIL = "test@example.com"
DEFAULT_PASSWORD = "password123"


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
async def db(monkeypatch: pytest.MonkeyPatch, tmp_path) -> AsyncIterator[async_sessionmaker]:
    """Point the app at a throwaway SQLite file so tests never touch real data.

    The app reads ``app.db.engine`` / ``app.db.session_factory`` at call time,
    so patching them here makes the whole HTTP stack use the temp DB.
    """
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'test.sqlite'}")
    # Same per-connection pragmas the real engine gets. Without foreign_keys=ON,
    # SQLite silently ignores every foreign key, so tests would pass on rows
    # production rejects.
    event.listens_for(engine.sync_engine, "connect")(app_db.set_sqlite_pragmas)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(app_db, "engine", engine)
    monkeypatch.setattr(app_db, "session_factory", session_factory)
    yield session_factory
    await engine.dispose()


async def signup(client: AsyncTestClient, email: str, password: str = DEFAULT_PASSWORD) -> dict:
    resp = await client.post(
        "/api/auth/signup",
        json={"email": email, "password": password, "invite_code": TEST_INVITE_CODE},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


@pytest.fixture
async def anon_client(db: async_sessionmaker) -> AsyncIterator[AsyncTestClient]:
    """Client with no session; its lifespan creates tables on the temp DB."""
    async with AsyncTestClient(app=main.app) as client:
        yield client


@pytest.fixture
async def client(db: async_sessionmaker) -> AsyncIterator[AsyncTestClient]:
    """Client signed up and logged in as the default user."""
    async with AsyncTestClient(app=main.app) as client:
        await signup(client, DEFAULT_EMAIL)
        yield client
