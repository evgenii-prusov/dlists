from __future__ import annotations

import pytest
from conftest import signup
from litestar.testing import AsyncTestClient

pytestmark = pytest.mark.anyio


async def test_languages_are_chosen_separately(client: AsyncTestClient) -> None:
    resp = await client.patch("/api/me", json={"ui_language": "de", "item_language": "ru"})
    assert resp.status_code == 200
    assert resp.json()["ui_language"] == "de" and resp.json()["item_language"] == "ru"
    again = await client.patch("/api/me", json={"item_language": "en"})
    assert again.json()["ui_language"] == "de" and again.json()["item_language"] == "en"


async def test_unknown_language_is_refused(client: AsyncTestClient) -> None:
    assert (await client.patch("/api/me", json={"ui_language": "fr"})).status_code == 400
    assert (await client.patch("/api/me", json={"item_language": "xx"})).status_code == 400


async def test_idle_hours_is_one_to_three(client: AsyncTestClient) -> None:
    assert (await client.get("/api/household")).json()["trip_idle_hours"] == 2
    assert (await client.patch("/api/household", json={"trip_idle_hours": 3})).json()["trip_idle_hours"] == 3
    assert (await client.patch("/api/household", json={"trip_idle_hours": 5})).status_code == 400


async def test_members_are_listed_with_you_marked(
    anon_client: AsyncTestClient, client: AsyncTestClient
) -> None:
    await signup(anon_client, "partner2@example.com")
    members = (await client.get("/api/household")).json()["members"]
    assert len(members) == 2
    assert [m["is_you"] for m in members] == [True, False]
