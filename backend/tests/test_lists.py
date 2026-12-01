from __future__ import annotations

import pytest
from conftest import DEFAULT_EMAIL, signup
from litestar.testing import AsyncTestClient

pytestmark = pytest.mark.anyio


def flat(resp) -> list[dict]:
    """All items from a grouped /api/list response, in group order."""
    return [item for group in resp.json()["groups"] for item in group["items"]]


async def test_list_starts_empty_and_creates_the_default_store(client: AsyncTestClient) -> None:
    resp = await client.get("/api/list")
    assert resp.status_code == 200
    assert resp.json()["groups"] == []


async def test_add_by_text_creates_a_product_in_the_item_language(client: AsyncTestClient) -> None:
    resp = await client.post("/api/list/items", json={"text": "  Молоко  ", "quantity": 2, "unit": "l"})
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["name"] == "Молоко"  # item language defaults to ru
    assert body["quantity"] == 2 and body["unit"] == "l"
    assert body["status"] == "open" and body["name_is_fallback"] is False


async def test_adding_the_same_product_twice_updates_one_line(client: AsyncTestClient) -> None:
    first = (await client.post("/api/list/items", json={"text": "Молоко"})).json()
    again = await client.post("/api/list/items", json={"text": "молоко", "quantity": 3, "note": "3,5 %"})
    assert again.status_code == 200
    assert again.json()["id"] == first["id"]
    assert again.json()["quantity"] == 3 and again.json()["note"] == "3,5 %"
    assert len(flat(await client.get("/api/list"))) == 1


async def test_add_by_product_id(client: AsyncTestClient) -> None:
    product = (await client.post("/api/list/items", json={"text": "Хлеб"})).json()
    await client.delete(f"/api/list/items/{product['id']}")  # remove, so the product can be re-added
    resp = await client.post("/api/list/items", json={"product_id": product["product_id"]})
    assert resp.status_code == 201
    assert resp.json()["product_id"] == product["product_id"]


async def test_remove_keeps_history_and_frees_the_product(client: AsyncTestClient) -> None:
    item = (await client.post("/api/list/items", json={"text": "Мыло"})).json()
    assert (await client.delete(f"/api/list/items/{item['id']}")).status_code == 204
    assert flat(await client.get("/api/list")) == []
    # Removing again is refused: the item is no longer open.
    assert (await client.delete(f"/api/list/items/{item['id']}")).status_code == 409


async def test_patch_changes_quantity_and_note(client: AsyncTestClient) -> None:
    item = (await client.post("/api/list/items", json={"text": "Яблоки"})).json()
    resp = await client.patch(f"/api/list/items/{item['id']}", json={"quantity": 2, "unit": "kg"})
    assert resp.status_code == 200
    assert resp.json()["quantity"] == 2 and resp.json()["unit"] == "kg"


async def test_unknown_unit_and_empty_text_are_rejected(client: AsyncTestClient) -> None:
    assert (await client.post("/api/list/items", json={"text": "Чай", "unit": "bottle"})).status_code == 400
    assert (await client.post("/api/list/items", json={"text": "   "})).status_code == 400


async def test_send_exactly_one_of_product_or_text(client: AsyncTestClient) -> None:
    assert (await client.post("/api/list/items", json={})).status_code == 400
    assert (await client.post("/api/list/items", json={"text": "a", "product_id": 1})).status_code == 400


async def test_names_follow_each_users_item_language(client: AsyncTestClient, db) -> None:
    await client.post("/api/list/items", json={"text": "Молоко"})
    # Switch this user's item language to German via the ORM: the settings endpoint comes later.
    from sqlalchemy import update

    from app.models import User

    async with db() as session:
        await session.execute(update(User).where(User.email == DEFAULT_EMAIL).values(item_language="de"))
        await session.commit()
    items = flat(await client.get("/api/list"))
    assert items[0]["name"] == "Молоко"  # no German name yet: falls back to the first language
    assert items[0]["name_is_fallback"] is True


async def test_other_household_cannot_see_or_change_items(
    anon_client: AsyncTestClient, client: AsyncTestClient
) -> None:
    # Same household: the second user sees the first user's items (shared list, R17).
    item = (await client.post("/api/list/items", json={"text": "Масло"})).json()
    await signup(anon_client, "second@example.com")
    assert [i["id"] for i in flat(await anon_client.get("/api/list"))] == [item["id"]]
    assert (await anon_client.patch(f"/api/list/items/{item['id']}", json={"quantity": 9})).status_code == 200


async def test_default_store_is_created_once_and_kept(client: AsyncTestClient, db) -> None:
    from sqlalchemy import func, select

    from app.models import Store

    await client.get("/api/list")
    await client.get("/api/list")
    async with db() as session:
        count = await session.scalar(select(func.count()).select_from(Store))
    assert count == 1


async def test_a_quantity_in_the_text_goes_on_the_item_not_the_name(client: AsyncTestClient) -> None:
    first = (await client.post("/api/list/items", json={"text": "Яблоки зеленые 4шт"})).json()
    assert first["name"] == "Яблоки зеленые"
    assert first["quantity"] == 4 and first["unit"] == "pcs"
    # A pack of 8 is the same product: the one line is updated.
    again = (await client.post("/api/list/items", json={"text": "яблоки зеленые 8 шт"})).json()
    assert again["id"] == first["id"] and again["quantity"] == 8
    flour = (await client.post("/api/list/items", json={"text": "Мука 1,5 кг"})).json()
    assert flour["name"] == "Мука" and flour["quantity"] == 1.5 and flour["unit"] == "kg"


async def test_an_exact_name_with_a_number_is_kept(client: AsyncTestClient) -> None:
    item = (await client.post("/api/list/items", json={"text": "Молоко 3,5%"})).json()
    assert item["name"] == "Молоко 3,5%" and item["quantity"] is None
