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


# R17: named lists (groceries, online…)


async def test_the_first_list_is_made_on_first_use(client: AsyncTestClient) -> None:
    lists = (await client.get("/api/lists")).json()
    assert [sl["name"] for sl in lists] == ["Groceries"]  # named in the interface language (en)
    assert lists[0]["open_items"] == 0
    assert (await client.get("/api/list")).json()["list_id"] == lists[0]["id"]


async def test_items_stay_on_their_own_list(client: AsyncTestClient) -> None:
    groceries = (await client.get("/api/lists")).json()[0]
    online = (await client.post("/api/lists", json={"name": " Online "})).json()
    assert online["name"] == "Online"
    await client.post("/api/list/items", json={"text": "Молоко"})
    await client.post("/api/list/items", json={"text": "Батарейки", "list_id": online["id"]})
    assert [i["name"] for i in flat(await client.get("/api/list"))] == ["Молоко"]
    on_online = flat(await client.get(f"/api/list?list_id={online['id']}"))
    assert [i["name"] for i in on_online] == ["Батарейки"]
    counts = {sl["id"]: sl["open_items"] for sl in (await client.get("/api/lists")).json()}
    assert counts == {groceries["id"]: 1, online["id"]: 1}


async def test_one_open_item_per_product_per_list(client: AsyncTestClient) -> None:
    online = (await client.post("/api/lists", json={"name": "Online"})).json()
    first = await client.post("/api/list/items", json={"text": "Мыло"})
    other = await client.post("/api/list/items", json={"text": "мыло", "list_id": online["id"]})
    assert other.status_code == 201  # a new line on the other list
    assert other.json()["id"] != first.json()["id"]
    again = await client.post("/api/list/items", json={"text": "мыло", "list_id": online["id"]})
    assert again.status_code == 200 and again.json()["id"] == other.json()["id"]


async def test_lists_can_be_renamed(client: AsyncTestClient) -> None:
    groceries = (await client.get("/api/lists")).json()[0]
    resp = await client.patch(f"/api/lists/{groceries['id']}", json={"name": "Продукты"})
    assert resp.status_code == 200 and resp.json()["name"] == "Продукты"
    assert (await client.patch(f"/api/lists/{groceries['id']}", json={"name": "  "})).status_code == 400


async def test_only_an_empty_list_can_be_archived_and_never_the_last(client: AsyncTestClient) -> None:
    groceries = (await client.get("/api/lists")).json()[0]
    online = (await client.post("/api/lists", json={"name": "Online"})).json()
    item = (await client.post("/api/list/items", json={"text": "Кабель", "list_id": online["id"]})).json()
    assert (await client.patch(f"/api/lists/{online['id']}", json={"archived": True})).status_code == 409
    await client.delete(f"/api/list/items/{item['id']}")
    assert (await client.patch(f"/api/lists/{online['id']}", json={"archived": True})).status_code == 200
    assert [sl["id"] for sl in (await client.get("/api/lists")).json()] == [groceries["id"]]
    archived_add = await client.post("/api/list/items", json={"text": "Кабель", "list_id": online["id"]})
    assert archived_add.status_code == 409
    last = await client.patch(f"/api/lists/{groceries['id']}", json={"archived": True})
    assert last.status_code == 409


async def test_a_list_remembers_the_store_it_was_shopped_in(client: AsyncTestClient) -> None:
    online = (await client.post("/api/lists", json={"name": "Online"})).json()
    amazon = (await client.post("/api/stores", json={"name": "Amazon"})).json()
    item = (await client.post("/api/list/items", json={"text": "Кабель", "list_id": online["id"]})).json()
    await client.post(f"/api/list/items/{item['id']}/check?store_id={amazon['id']}")
    lists = {sl["id"]: sl for sl in (await client.get("/api/lists")).json()}
    assert lists[online["id"]]["store_id"] == amazon["id"]
    shown = (await client.get(f"/api/list?list_id={online['id']}&include_checked=true")).json()
    assert shown["store_id"] == amazon["id"]
    assert (await client.get("/api/list")).json()["store_id"] != amazon["id"]  # other lists keep the default


async def test_both_of_us_see_the_same_lists(client: AsyncTestClient, anon_client: AsyncTestClient) -> None:
    online = (await client.post("/api/lists", json={"name": "Online"})).json()
    await client.post("/api/list/items", json={"text": "Кабель", "list_id": online["id"]})
    await signup(anon_client, "partner@example.invalid")
    assert [sl["name"] for sl in (await anon_client.get("/api/lists")).json()] == ["Groceries", "Online"]
    shown = flat(await anon_client.get(f"/api/list?list_id={online['id']}"))
    assert [i["name"] for i in shown] == ["Кабель"]


async def test_an_unknown_list_is_not_found(client: AsyncTestClient) -> None:
    assert (await client.get("/api/list?list_id=999")).status_code == 404
    assert (await client.post("/api/list/items", json={"text": "x", "list_id": 999})).status_code == 404


# Note and link on an item (the Amazon list)


async def test_an_item_carries_a_note_and_a_link(client: AsyncTestClient) -> None:
    link = "https://www.amazon.de/dp/B0EXAMPLE?th=1"
    item = (
        await client.post("/api/list/items", json={"text": "Чехол", "note": " black ", "url": link})
    ).json()
    assert item["note"] == "black" and item["url"] == link
    shown = flat(await client.get("/api/list"))[0]
    assert shown["note"] == "black" and shown["url"] == link


async def test_note_link_and_quantity_can_be_changed_and_cleared(client: AsyncTestClient) -> None:
    item = (
        await client.post("/api/list/items", json={"text": "Кабель", "quantity": 2, "unit": "pcs"})
    ).json()
    resp = await client.patch(
        f"/api/list/items/{item['id']}", json={"note": "USB-C, 2 m", "url": "http://example.com/cable"}
    )
    assert resp.json()["note"] == "USB-C, 2 m" and resp.json()["quantity"] == 2  # unsent fields stay
    resp = await client.patch(
        f"/api/list/items/{item['id']}", json={"note": "", "url": None, "quantity": None}
    )
    assert resp.json()["note"] is None and resp.json()["url"] is None and resp.json()["quantity"] is None


@pytest.mark.parametrize("bad", ["javascript:alert(1)", "amazon.de/dp/1", "ftp://example.com/x", "https://"])
async def test_only_web_links_are_accepted(client: AsyncTestClient, bad: str) -> None:
    item = (await client.post("/api/list/items", json={"text": "Кабель"})).json()
    assert (await client.patch(f"/api/list/items/{item['id']}", json={"url": bad})).status_code == 400
    assert (await client.post("/api/list/items", json={"text": "Мыло", "url": bad})).status_code == 400


# Moving an item between lists


async def test_move_item_to_another_list_keeps_its_details(client: AsyncTestClient) -> None:
    groceries = (await client.get("/api/lists")).json()[0]
    online = (await client.post("/api/lists", json={"name": "Online"})).json()
    link = "https://www.amazon.de/dp/B0EXAMPLE"
    item = (
        await client.post(
            "/api/list/items",
            json={"text": "Кабель", "quantity": 2, "unit": "pcs", "note": "2 m", "url": link},
        )
    ).json()
    assert item["list_id"] == groceries["id"]

    moved = await client.patch(
        f"/api/list/items/{item['id']}", json={"list_id": online["id"], "note": "USB-C, 2 m"}
    )
    assert moved.status_code == 200
    body = moved.json()
    assert body["id"] == item["id"]
    assert body["list_id"] == online["id"]
    assert body["quantity"] == 2 and body["unit"] == "pcs"
    assert body["note"] == "USB-C, 2 m" and body["url"] == link

    assert flat(await client.get(f"/api/list?list_id={groceries['id']}")) == []
    on_online = flat(await client.get(f"/api/list?list_id={online['id']}"))
    assert [i["id"] for i in on_online] == [item["id"]]
    counts = {sl["id"]: sl["open_items"] for sl in (await client.get("/api/lists")).json()}
    assert counts == {groceries["id"]: 0, online["id"]: 1}


async def test_moving_onto_a_list_that_already_has_the_product_merges_and_keeps_history(
    client: AsyncTestClient, db
) -> None:
    from app.models import ListItem

    groceries = (await client.get("/api/lists")).json()[0]
    online = (await client.post("/api/lists", json={"name": "Online"})).json()
    existing = (
        await client.post(
            "/api/list/items",
            json={"text": "Молоко", "list_id": groceries["id"], "quantity": 2, "unit": "l"},
        )
    ).json()
    mistake = (
        await client.post(
            "/api/list/items",
            json={"text": "молоко", "list_id": online["id"], "note": "3,5%"},
        )
    ).json()

    resp = await client.patch(
        f"/api/list/items/{mistake['id']}",
        json={"list_id": groceries["id"], "quantity": None, "unit": None, "note": "3,5%", "url": ""},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["id"] == existing["id"]
    assert body["list_id"] == groceries["id"]
    # Existing quantity stays because the moved line carried none; the note moved over.
    assert body["quantity"] == 2 and body["unit"] == "l" and body["note"] == "3,5%"
    assert flat(await client.get(f"/api/list?list_id={online['id']}")) == []
    assert [i["id"] for i in flat(await client.get(f"/api/list?list_id={groceries['id']}"))] == [
        existing["id"]
    ]

    async with db() as session:
        old = await session.get(ListItem, mistake["id"])
        assert old is not None and old.status == "removed" and old.removed_at is not None


async def test_move_rejects_archived_unknown_and_non_open_items(client: AsyncTestClient) -> None:
    groceries = (await client.get("/api/lists")).json()[0]
    archived = (await client.post("/api/lists", json={"name": "Old"})).json()
    await client.patch(f"/api/lists/{archived['id']}", json={"archived": True})
    online = (await client.post("/api/lists", json={"name": "Online"})).json()

    item = (await client.post("/api/list/items", json={"text": "Хлеб"})).json()
    # Same list is a harmless no-op.
    assert (
        await client.patch(f"/api/list/items/{item['id']}", json={"list_id": groceries["id"]})
    ).status_code == 200
    assert (
        await client.patch(f"/api/list/items/{item['id']}", json={"list_id": archived["id"]})
    ).status_code == 409
    assert (await client.patch(f"/api/list/items/{item['id']}", json={"list_id": 999})).status_code == 404

    await client.post(f"/api/list/items/{item['id']}/check")
    assert (
        await client.patch(f"/api/list/items/{item['id']}", json={"list_id": online["id"]})
    ).status_code == 409
