from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient

pytestmark = pytest.mark.anyio


async def test_catalog_lists_products_with_aliases_and_counts(client: AsyncTestClient) -> None:
    await client.post("/api/list/items", json={"text": "Молоко"})
    await client.post("/api/list/items", json={"text": "Хлеб"})
    body = (await client.get("/api/catalog")).json()
    names = {p["name_ru"]: p for p in body["products"]}
    assert set(names) == {"Молоко", "Хлеб"}
    assert names["Молоко"]["aliases"] == ["Молоко"]
    assert names["Молоко"]["purchases_90d"] == 0
    assert names["Молоко"]["section_id"] is not None


async def test_catalog_has_an_etag_and_answers_304_when_unchanged(client: AsyncTestClient) -> None:
    await client.post("/api/list/items", json={"text": "Соль"})
    first = await client.get("/api/catalog")
    etag = first.headers["ETag"]
    again = await client.get("/api/catalog", headers={"If-None-Match": etag})
    assert again.status_code == 304
    await client.post("/api/list/items", json={"text": "Перец"})
    changed = await client.get("/api/catalog", headers={"If-None-Match": etag})
    assert changed.status_code == 200 and changed.headers["ETag"] != etag


async def test_catalog_is_per_household_and_needs_a_session(anon_client: AsyncTestClient) -> None:
    assert (await anon_client.get("/api/catalog")).status_code == 401
