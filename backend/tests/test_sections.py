from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient

from app.sections import _rule_regex

pytestmark = pytest.mark.anyio


async def _sections(client: AsyncTestClient) -> list[dict]:
    return (await client.get("/api/sections")).json()


def _id_by_name(sections: list[dict], name: str) -> int:
    return next(s["id"] for s in sections if s["name"] == name)


def test_wildcard_rule_matches_word_starts_only() -> None:
    rx = _rule_regex("молок*")
    assert rx.search("молоко 3,5%")
    assert rx.search("сухое молоко")  # any word in the name can match
    assert not rx.search("молочный шоколад")  # «молочный» does not start with «молок»
    assert not rx.search("ямолоко")  # not at a word start


def test_plain_rule_matches_the_whole_word() -> None:
    rx = _rule_regex("kefir")
    assert rx.search("kefir 1,5%")
    assert not rx.search("kefirgurt")


async def test_seeded_defaults_put_other_last(client: AsyncTestClient) -> None:
    sections = await _sections(client)
    assert sections[-1]["is_other"] is True
    assert sections[-1]["name"] == "Другое"


async def test_new_product_takes_section_from_a_rule(client: AsyncTestClient) -> None:
    dairy = _id_by_name(await _sections(client), "Молочка и яйца")
    rule = await client.post("/api/section-rules", json={"pattern": "молок*", "section_id": dairy})
    assert rule.status_code == 201
    await client.post("/api/list/items", json={"text": "Молоко 3,5%"})
    group = next(g for g in (await client.get("/api/list")).json()["groups"] if g["name"] == "Молочка и яйца")
    assert [i["name"] for i in group["items"]] == ["Молоко 3,5%"]


async def test_product_without_a_rule_goes_to_other(client: AsyncTestClient) -> None:
    await client.post("/api/list/items", json={"text": "Загадка"})
    groups = (await client.get("/api/list")).json()["groups"]
    assert groups[-1]["name"] == "Другое"
    assert groups[-1]["items"][0]["name"] == "Загадка"


async def test_rule_priority_decides_between_two_matches(client: AsyncTestClient) -> None:
    sections = await _sections(client)
    bread = _id_by_name(sections, "Хлеб")
    dairy = _id_by_name(sections, "Молочка и яйца")
    await client.post("/api/section-rules", json={"pattern": "сыр*", "section_id": dairy, "priority": 1})
    await client.post("/api/section-rules", json={"pattern": "сыр*", "section_id": bread, "priority": 5})
    await client.post("/api/list/items", json={"text": "Сыр тостовый"})
    groups = (await client.get("/api/list")).json()["groups"]
    assert [g["name"] for g in groups if g["items"]] == ["Хлеб"]


async def test_moving_a_product_overwrites_its_section_for_good(client: AsyncTestClient) -> None:
    sections = await _sections(client)
    nuts = _id_by_name(sections, "Орехи")
    item = (await client.post("/api/list/items", json={"text": "Миндаль"})).json()
    resp = await client.patch(f"/api/products/{item['product_id']}", json={"section_id": nuts})
    assert resp.status_code == 200 and resp.json()["section_id"] == nuts
    groups = (await client.get("/api/list")).json()["groups"]
    assert [g["name"] for g in groups] == ["Орехи"]


async def test_new_section_goes_before_other_in_every_store_order(client: AsyncTestClient) -> None:
    created = await client.post("/api/sections", json={"name_ru": "Рыба", "name_en": "Fish"})
    assert created.status_code == 201
    await client.post("/api/list/items", json={"text": "Рыба форель"})
    await client.post("/api/list/items", json={"text": "Загадка 2"})
    names = [g["name"] for g in (await client.get("/api/list")).json()["groups"]]
    assert names[-1] == "Другое"
    assert "Рыба" not in names or names.index("Рыба") < names.index("Другое")


async def test_section_needs_a_name(client: AsyncTestClient) -> None:
    assert (await client.post("/api/sections", json={})).status_code == 400


async def test_rule_needs_a_pattern_and_a_section_of_this_household(client: AsyncTestClient) -> None:
    section = (await _sections(client))[0]["id"]
    assert (
        await client.post("/api/section-rules", json={"pattern": " ", "section_id": section})
    ).status_code == 400
    assert (
        await client.post("/api/section-rules", json={"pattern": "x", "section_id": 99999})
    ).status_code == 404


async def test_deleting_a_rule_stops_it_applying(client: AsyncTestClient) -> None:
    dairy = _id_by_name(await _sections(client), "Молочка и яйца")
    rule = (await client.post("/api/section-rules", json={"pattern": "кефир", "section_id": dairy})).json()
    assert (await client.delete(f"/api/section-rules/{rule['id']}")).status_code == 204
    await client.post("/api/list/items", json={"text": "Кефир"})
    groups = (await client.get("/api/list")).json()["groups"]
    assert groups[-1]["name"] == "Другое"


async def test_a_store_created_without_sections_is_repaired_on_next_use(client: AsyncTestClient, db) -> None:
    """A store made by older code has no section order; the next read must still work."""
    from sqlalchemy import delete, select

    from app.models import Section, Store, StoreSection

    await client.get("/api/list")  # the store and sections exist
    async with db() as session:
        await session.execute(delete(StoreSection))
        await session.execute(delete(Section))
        await session.commit()
        store = (await session.execute(select(Store))).scalars().first()
        assert store is not None
    resp = await client.get("/api/list")
    assert resp.status_code == 200
    names = [g["name"] for g in resp.json()["groups"]]
    assert names == [] or names[-1] == "Другое"
    async with db() as session:
        count = len((await session.execute(select(Section))).scalars().all())
    assert count == 6


async def test_concurrent_first_requests_seed_one_store_and_one_set_of_sections(
    client: AsyncTestClient, db
) -> None:
    import asyncio

    from sqlalchemy import func, select

    from app.models import Section, Store

    await asyncio.gather(*(client.get("/api/list") for _ in range(5)))
    async with db() as session:
        stores = await session.scalar(select(func.count()).select_from(Store))
        sections = await session.scalar(select(func.count()).select_from(Section))
    assert stores == 1
    assert sections == 6
