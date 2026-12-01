from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio


async def test_health_is_public_and_ok(anon_client: AsyncTestClient) -> None:
    resp = await anon_client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


async def test_health_reports_503_when_db_is_unreachable(
    anon_client: AsyncTestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken_execute(self, *args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("unable to open database file"))

    monkeypatch.setattr(AsyncSession, "execute", broken_execute)
    resp = await anon_client.get("/api/health")
    assert resp.status_code == 503
    assert resp.json() == {"status": "db_unavailable"}
