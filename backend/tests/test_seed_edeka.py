from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import pytest
from litestar.testing import AsyncTestClient
from scripts.seed_edeka import GROUPS, seed  # noqa: E402

pytestmark = pytest.mark.anyio


async def _section_of(client: AsyncTestClient, text: str) -> str:
    item = (await client.post("/api/list/items", json={"text": text})).json()
    groups = (await client.get("/api/list")).json()["groups"]
    return next(g["name"] for g in groups if any(i["id"] == item["id"] for i in g["items"]))


async def test_seed_sets_the_walk_and_is_safe_to_run_again(client: AsyncTestClient) -> None:
    await client.post("/api/list/items", json={"text": "Моющее средство"})  # lands in «Другое» first
    first = await seed()
    # The starting set: three renamed, «Чай, кофе, какао» and «Хлеб» folded into «Бакалея».
    assert first["sections_renamed"] == 3 and first["sections_folded"] == 2
    assert first["products_sorted"] == 1
    again = await seed()
    assert not any(again.values())

    store = (await client.get("/api/stores")).json()[0]
    ids = (await client.get(f"/api/stores/{store['id']}/sections")).json()
    names = {s["id"]: s["names_ru"] for s in (await client.get("/api/sections")).json()}
    order = [names[i] for i in ids]
    assert order == [g.ru for g in GROUPS] + ["Другое"]
    assert len(order) <= 8


@pytest.mark.parametrize(
    ("text", "section"),
    [
        ("Яблоки зеленые", "Фрукты и овощи"),
        ("Яйца", "Бакалея"),
        ("Томатный соус", "Мясо, рыба, колбасы"),
        ("Зубная паста", "Бытовая химия"),
        ("Шоколадная паста", "Бакалея"),
        ("Шоколад", "Консервы, сладости, снеки"),
        ("Соленые орехи", "Консервы, сладости, снеки"),
        ("Грецкие орехи", "Бакалея"),
        ("Замороженные ягоды", "Молочка и заморозка"),
        ("Замороженные креветки", "Молочка и заморозка"),
        ("Рыба консервированная", "Консервы, сладости, снеки"),
        ("Огурцы маринованные", "Консервы, сладости, снеки"),
        ("Кефир", "Молочка и заморозка"),
        ("Vollmilch", "Молочка и заморозка"),
        ("Туалетная бумага", "Бытовая химия"),
        ("Гречка", "Бакалея"),
        ("Хлеб белый", "Бакалея"),
        ("Сосиски", "Мясо, рыба, колбасы"),
        ("Pizza Margherita", "Молочка и заморозка"),
    ],
)
async def test_new_products_land_in_the_right_section(
    client: AsyncTestClient, text: str, section: str
) -> None:
    await seed()
    assert await _section_of(client, text) == section
