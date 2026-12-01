from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient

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
