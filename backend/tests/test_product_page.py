from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import ListItem, Product

pytestmark = pytest.mark.anyio


async def _product(client: AsyncTestClient, text: str = "Молоко") -> dict:
    item = (await client.post("/api/list/items", json={"text": text})).json()
    return (await client.get(f"/api/products/{item['product_id']}")).json()


async def test_product_page_shows_names_aliases_and_history(client: AsyncTestClient) -> None:
    product = await _product(client)
    assert product["names"] == {"ru": "Молоко", "de": None, "en": None}
    assert product["first_language"] == "ru"
    assert product["aliases"] == ["Молоко"]
    assert product["first_added_at"] is not None
    assert product["times_bought"] == 0 and product["last_bought_at"] is None


async def test_names_can_be_added_per_language_and_missing_ones_stay_empty(client: AsyncTestClient) -> None:
    product = await _product(client)
    resp = await client.patch(f"/api/products/{product['id']}", json={"name_de": "  Milch  "})
    assert resp.status_code == 200
    assert resp.json()["names"] == {"ru": "Молоко", "de": "Milch", "en": None}


async def test_a_product_needs_at_least_one_name(client: AsyncTestClient) -> None:
    product = await _product(client)
    resp = await client.patch(f"/api/products/{product['id']}", json={"name_ru": "  "})
    assert resp.status_code == 400


async def test_fallback_name_when_the_first_language_is_cleared(client: AsyncTestClient) -> None:
    product = await _product(client)
    await client.patch(f"/api/products/{product['id']}", json={"name_de": "Milch"})
    await client.patch(f"/api/products/{product['id']}", json={"name_ru": ""})  # ru cleared, de stays
    item = (await client.post("/api/list/items", json={"product_id": product["id"]})).json()
    assert item["name"] == "Milch"


async def test_aliases_are_added_and_removed(client: AsyncTestClient) -> None:
    product = await _product(client)
    resp = await client.patch(
        f"/api/products/{product['id']}", json={"aliases_add": ["H-MILCH 3,5%"], "aliases_remove": ["Молоко"]}
    )
    assert resp.json()["aliases"] == ["H-MILCH 3,5%"]
    # The new alias now finds the product when adding by text.
    again = (await client.post("/api/list/items", json={"text": "h-milch 3,5%"})).json()
    assert again["product_id"] == product["id"]


async def test_an_alias_cannot_point_at_two_products(client: AsyncTestClient) -> None:
    first = await _product(client, "Хлеб")
    second = await _product(client, "Батон")
    resp = await client.patch(f"/api/products/{second['id']}", json={"aliases_add": ["Хлеб"]})
    assert resp.status_code == 409
    assert first["id"] != second["id"]


async def test_moving_to_another_section_from_the_product_page(client: AsyncTestClient) -> None:
    product = await _product(client)
    sections = (await client.get("/api/sections")).json()
    nuts = next(s["id"] for s in sections if s["name"] == "Орехи")
    resp = await client.patch(f"/api/products/{product['id']}", json={"section_id": nuts})
    assert resp.json()["section_id"] == nuts


async def test_product_pages_need_a_session_and_an_existing_product(
    anon_client: AsyncTestClient, client: AsyncTestClient
) -> None:
    product = await _product(client)
    assert (await anon_client.get(f"/api/products/{product['id']}")).status_code == 401
    assert (await client.get("/api/products/99999")).status_code == 404
    assert (await client.patch("/api/products/99999", json={"name_en": "X"})).status_code == 404
    assert (await client.patch(f"/api/products/{product['id']}", json={"name_en": "Milk"})).status_code == 200


async def test_renaming_makes_the_new_name_findable(client: AsyncTestClient) -> None:
    # Prod bug: «Хлеб белый 1шт» renamed to «Хлеб белый», then typing «Хлеб белый» made a twin.
    product = await _product(client, "Хлеб белый с отрубями")
    await client.patch(f"/api/products/{product['id']}", json={"name_ru": "Хлеб белый"})
    again = (await client.post("/api/list/items", json={"text": "хлеб белый"})).json()
    assert again["product_id"] == product["id"]


async def test_renaming_to_another_products_name_asks_for_a_merge(client: AsyncTestClient) -> None:
    await _product(client, "Хлеб")
    second = await _product(client, "Батон")
    resp = await client.patch(f"/api/products/{second['id']}", json={"name_ru": "хлеб"})
    assert resp.status_code == 409


async def test_merge_moves_names_items_and_history(client: AsyncTestClient) -> None:
    keep = await _product(client, "Хлеб")
    twin = await _product(client, "Хлеб белый")  # both open on the list
    await client.patch(f"/api/products/{twin['id']}", json={"name_de": "Weißbrot"})
    resp = await client.post(f"/api/products/{twin['id']}/merge", json={"into_id": keep["id"]})
    assert resp.status_code == 200, resp.text
    merged = resp.json()
    assert merged["names"] == {"ru": "Хлеб", "de": "Weißbrot", "en": None}
    assert set(merged["aliases"]) >= {"Хлеб", "Хлеб белый", "Weißbrot"}
    assert (await client.get(f"/api/products/{twin['id']}")).status_code == 404
    items = [i for g in (await client.get("/api/list")).json()["groups"] for i in g["items"]]
    assert [i["product_id"] for i in items] == [keep["id"]]
    # The twin's old name now finds the kept product.
    again = (await client.post("/api/list/items", json={"text": "Хлеб белый"})).json()
    assert again["product_id"] == keep["id"]
    catalog = (await client.get("/api/catalog")).json()["products"]
    assert [p["id"] for p in catalog] == [keep["id"]]


async def test_merge_into_itself_is_refused(client: AsyncTestClient) -> None:
    product = await _product(client)
    resp = await client.post(f"/api/products/{product['id']}/merge", json={"into_id": product["id"]})
    assert resp.status_code == 400


async def test_delete_hides_the_product_and_takes_it_off_the_list(client: AsyncTestClient) -> None:
    garbage = await _product(client, "asdf")
    keep = await _product(client, "Хлеб")
    assert (await client.delete(f"/api/products/{garbage['id']}")).status_code == 204
    assert (await client.get(f"/api/products/{garbage['id']}")).status_code == 404
    catalog = (await client.get("/api/catalog")).json()["products"]
    assert [p["id"] for p in catalog] == [keep["id"]]
    items = [i for g in (await client.get("/api/list")).json()["groups"] for i in g["items"]]
    assert [i["product_id"] for i in items] == [keep["id"]]
    # Gone from the catalog: it cannot be added by id, deleted again, or merged into.
    assert (await client.post("/api/list/items", json={"product_id": garbage["id"]})).status_code == 404
    assert (await client.delete(f"/api/products/{garbage['id']}")).status_code == 404
    merge = await client.post(f"/api/products/{keep['id']}/merge", json={"into_id": garbage["id"]})
    assert merge.status_code == 404


async def test_typing_a_deleted_products_name_creates_a_fresh_product(client: AsyncTestClient) -> None:
    old = await _product(client, "Молоко")
    await client.delete(f"/api/products/{old['id']}")
    item = (await client.post("/api/list/items", json={"text": "молоко"})).json()
    assert item["product_id"] != old["id"]
    assert (await client.get(f"/api/products/{item['product_id']}")).json()["aliases"] == ["молоко"]


async def test_deleting_keeps_history_rows(client: AsyncTestClient, db: async_sessionmaker) -> None:
    product = await _product(client, "asdf")
    await client.delete(f"/api/products/{product['id']}")
    async with db() as session:
        row = await session.get(Product, product["id"])
        assert row is not None and row.deleted_at is not None
        item = (
            await session.execute(select(ListItem).where(ListItem.product_id == product["id"]))
        ).scalar_one()
        assert item.status == "removed" and item.removed_at is not None
