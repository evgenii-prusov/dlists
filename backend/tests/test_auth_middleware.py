"""The session-auth middleware guards /api and nothing else.

Regression for dlists-bf5.15: the old ``exclude`` regex (everything outside
/api) also matched ``/`` and every top-level path, so Litestar warned at
startup that it "effectively disables" the middleware.
"""

from __future__ import annotations

import warnings
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.main import create_app

pytestmark = pytest.mark.anyio


@pytest.fixture
def frontend_dist(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>dlists</title>")
    (dist / "assets" / "app.js").write_text("console.log('dlists')")
    return dist


@pytest.fixture
async def spa_client(db: async_sessionmaker, frontend_dist: Path) -> AsyncIterator[AsyncTestClient]:
    """Anonymous client against an app that serves a built frontend."""
    async with AsyncTestClient(app=create_app(frontend_dist)) as client:
        yield client


async def test_no_warning_that_auth_middleware_is_disabled(
    db: async_sessionmaker, frontend_dist: Path
) -> None:
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        async with AsyncTestClient(app=create_app(frontend_dist)) as client:
            await client.get("/api/auth/me")
    disabling = [str(w.message) for w in caught if "effectively disabling" in str(w.message)]
    assert disabling == []


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", "/api/auth/me"), ("POST", "/api/auth/logout")],
)
async def test_protected_api_routes_need_a_session(
    spa_client: AsyncTestClient, method: str, path: str
) -> None:
    resp = await spa_client.request(method, path)
    assert resp.status_code == 401, resp.text


async def test_public_api_endpoints_need_no_session(spa_client: AsyncTestClient) -> None:
    assert (await spa_client.get("/api/health")).status_code == 200
    login = await spa_client.post(
        "/api/auth/login", json={"email": "nobody@example.com", "password": "x" * 8}
    )
    # A rejected login, not a missing session: the handler ran.
    assert login.status_code == 401
    assert login.json()["detail"] == "Invalid email or password"
    signup = await spa_client.post(
        "/api/auth/signup", json={"email": "a@example.com", "password": "password123", "invite_code": "wrong"}
    )
    assert signup.status_code == 403, signup.text


@pytest.mark.parametrize("path", ["/", "/list", "/some/deep/spa/route"])
async def test_spa_routes_load_without_a_session(spa_client: AsyncTestClient, path: str) -> None:
    resp = await spa_client.get(path)
    assert resp.status_code == 200
    assert "<title>dlists</title>" in resp.text


async def test_assets_load_without_a_session(spa_client: AsyncTestClient) -> None:
    resp = await spa_client.get("/assets/app.js")
    assert resp.status_code == 200
    assert "dlists" in resp.text
