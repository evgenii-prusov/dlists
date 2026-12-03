"""A Home Screen app must see a deploy: index.html is revalidated, hashed assets are cached for good."""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.main import create_app

pytestmark = pytest.mark.anyio


@pytest.fixture
async def client(db: async_sessionmaker, tmp_path: Path) -> AsyncIterator[AsyncTestClient]:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>dlists</title>")
    (dist / "manifest.webmanifest").write_text("{}")
    (dist / "assets" / "index-abc123.js").write_text("console.log('dlists')")
    async with AsyncTestClient(app=create_app(dist)) as client:
        yield client


@pytest.mark.parametrize("path", ["/", "/index.html", "/shop", "/trips/3", "/manifest.webmanifest"])
async def test_the_app_shell_is_checked_on_every_load(client: AsyncTestClient, path: str) -> None:
    response = await client.get(path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"


async def test_hashed_assets_are_cached_for_good(client: AsyncTestClient) -> None:
    response = await client.get("/assets/index-abc123.js")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"


async def test_a_missing_asset_is_not_cached(client: AsyncTestClient) -> None:
    response = await client.get("/assets/index-gone.js")
    assert response.status_code == 404
    assert "immutable" not in response.headers.get("cache-control", "")


async def test_api_responses_are_left_alone(client: AsyncTestClient) -> None:
    response = await client.get("/api/health")
    assert "cache-control" not in response.headers
