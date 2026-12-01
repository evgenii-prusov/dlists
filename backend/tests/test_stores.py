from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient

pytestmark = pytest.mark.anyio


async def _order(client: AsyncTestClient, store_id: int) -> list[int]:
    return (await client.get(f"/api/stores/{store_id}/sections")).json()


async def _names(client: AsyncTestClient, store_id: int) -> list[str]:
    sections = (await client.get("/api/sections")).json()
    by_id = {s["id"]: s["name"] for s in sections}
    return [by_id[i] for i in await _order(client, store_id)]


async def test_default_store_is_edeka_with_the_seeded_order(client: AsyncTestClient) -> None:
    stores = (await client.get("/api/stores")).json()
    assert [(s["name"], s["is_default"]) for s in stores] == [("EDEKA", True)]
    names = await _names(client, stores[0]["id"])
    assert names[-1] == "Другое"
    assert len(names) == 6


async def test_new_store_starts_from_the_default_order(client: AsyncTestClient) -> None:
    default = (await client.get("/api/stores")).json()[0]
    created = await client.post("/api/stores", json={"name": "Aldi"})
    assert created.status_code == 201 and created.json()["is_default"] is False
    assert await _order(client, created.json()["id"]) == await _order(client, default["id"])


async def test_store_order_can_be_changed_and_other_stays_last(client: AsyncTestClient) -> None:
    store = (await client.get("/api/stores")).json()[0]["id"]
    current = await _order(client, store)
    reversed_order = list(reversed(current))  # «Другое» was last; now first in the request
    resp = await client.put(f"/api/stores/{store}/sections", json={"section_ids": reversed_order})
    assert resp.status_code == 200
    new = await _order(client, store)
    assert new[-1] == current[-1]  # «Другое» forced back to the end
    assert sorted(new) == sorted(current)


async def test_store_order_must_list_each_section_once(client: AsyncTestClient) -> None:
    store = (await client.get("/api/stores")).json()[0]["id"]
    current = await _order(client, store)
    bad = await client.put(f"/api/stores/{store}/sections", json={"section_ids": current[:-1]})
    assert bad.status_code == 400


async def test_setting_a_new_default_moves_the_default_flag(client: AsyncTestClient) -> None:
    edeka = (await client.get("/api/stores")).json()[0]["id"]
    aldi = (await client.post("/api/stores", json={"name": "Aldi"})).json()["id"]
    await client.patch(f"/api/stores/{aldi}", json={"is_default": True})
    flags = {s["id"]: s["is_default"] for s in (await client.get("/api/stores")).json()}
    assert flags == {edeka: False, aldi: True}


async def test_each_store_keeps_its_own_order_and_checks_go_to_its_own_trip(client: AsyncTestClient) -> None:
    edeka = (await client.get("/api/stores")).json()[0]["id"]
    aldi = (await client.post("/api/stores", json={"name": "Aldi"})).json()["id"]
    order = await _order(client, aldi)
    await client.put(
        f"/api/stores/{aldi}/sections", json={"section_ids": list(reversed(order[:-1])) + [order[-1]]}
    )

    item = (await client.post("/api/list/items", json={"text": "Хлеб"})).json()
    at_aldi = (await client.post(f"/api/list/items/{item['id']}/check?store_id={aldi}")).json()
    assert at_aldi["store_id"] == aldi
    assert (await client.get(f"/api/trips/current?store_id={edeka}")).json()["trip"] is None
    shopping = (await client.get(f"/api/list?include_checked=true&store_id={aldi}")).json()
    assert shopping["store_id"] == aldi


async def test_an_unknown_store_is_not_found(client: AsyncTestClient) -> None:
    assert (await client.get("/api/stores/99999/sections")).status_code == 404
    assert (await client.post("/api/list/items/1/check?store_id=99999")).status_code == 404
