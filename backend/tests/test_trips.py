from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from conftest import signup
from litestar.testing import AsyncTestClient
from sqlalchemy import func, select

from app.models import ListItem, Purchase, ShoppingTrip
from app.trips import close_idle_trips

pytestmark = pytest.mark.anyio


async def _add(client: AsyncTestClient, text: str) -> dict:
    return (await client.post("/api/list/items", json={"text": text})).json()


async def _current(client: AsyncTestClient) -> dict | None:
    return (await client.get("/api/trips/current")).json()["trip"]


async def test_checking_off_starts_a_trip_and_the_second_check_joins_it(client: AsyncTestClient) -> None:
    a = await _add(client, "Хлеб")
    b = await _add(client, "Молоко")
    first = await client.post(f"/api/list/items/{a['id']}/check")
    assert first.status_code == 200
    trip_id = first.json()["id"]
    assert first.json()["started_via"] == "check_off"
    second = await client.post(f"/api/list/items/{b['id']}/check")
    assert second.json()["id"] == trip_id
    assert (await _current(client))["id"] == trip_id


async def test_a_checked_item_cannot_be_checked_again_and_can_be_unchecked(client: AsyncTestClient) -> None:
    item = await _add(client, "Яйца")
    await client.post(f"/api/list/items/{item['id']}/check")
    assert (await client.post(f"/api/list/items/{item['id']}/check")).status_code == 409
    undone = await client.post(f"/api/list/items/{item['id']}/uncheck")
    assert undone.status_code == 200 and undone.json()["status"] == "open"
    assert undone.json()["name"] == "Яйца"


async def test_start_shopping_opens_one_trip_and_returns_it_again(client: AsyncTestClient) -> None:
    started = await client.post("/api/trips/start")
    assert started.status_code == 201 and started.json()["started_via"] == "button"
    again = await client.post("/api/trips/start")
    assert again.status_code == 200 and again.json()["id"] == started.json()["id"]


async def test_finish_turns_checked_items_into_planned_purchases_and_keeps_the_rest(
    client: AsyncTestClient, db
) -> None:
    done = await _add(client, "Масло")
    await _add(client, "Кофе")
    await client.post(f"/api/list/items/{done['id']}/check")
    trip = await _current(client)
    resp = await client.post(f"/api/trips/{trip['id']}/finish")
    assert resp.status_code == 200 and resp.json() == {"kept": True}

    assert await _current(client) is None
    statuses = {
        i["name"]: i["status"] for g in (await client.get("/api/list")).json()["groups"] for i in g["items"]
    }
    assert statuses == {"Кофе": "open"}  # the bought item left the list, the other stayed
    async with db() as session:
        purchases = (await session.execute(select(Purchase))).scalars().all()
        assert len(purchases) == 1
        assert purchases[0].planned is True and purchases[0].trip_id == trip["id"]
        item = await session.get(ListItem, done["id"])
        assert item.status == "bought"  # kept, not deleted (R29)


async def test_a_trip_with_nothing_checked_is_discarded_on_finish(client: AsyncTestClient, db) -> None:
    await client.post("/api/trips/start")
    trip = await _current(client)
    resp = await client.post(f"/api/trips/{trip['id']}/finish")
    assert resp.json() == {"kept": False}
    async with db() as session:
        assert await session.scalar(select(func.count()).select_from(ShoppingTrip)) == 0


async def test_a_new_check_after_finishing_starts_a_new_trip(client: AsyncTestClient) -> None:
    a = await _add(client, "Чай")
    first = (await client.post(f"/api/list/items/{a['id']}/check")).json()
    await client.post(f"/api/trips/{first['id']}/finish")
    b = await _add(client, "Кофе 2")
    second = (await client.post(f"/api/list/items/{b['id']}/check")).json()
    assert second["id"] != first["id"]


async def test_finishing_twice_is_refused(client: AsyncTestClient) -> None:
    a = await _add(client, "Сыр")
    trip = (await client.post(f"/api/list/items/{a['id']}/check")).json()
    await client.post(f"/api/trips/{trip['id']}/finish")
    assert (await client.post(f"/api/trips/{trip['id']}/finish")).status_code == 409


async def test_checked_items_show_in_the_shopping_view(client: AsyncTestClient) -> None:
    a = await _add(client, "Тунец")
    await client.post(f"/api/list/items/{a['id']}/check")
    plain = (await client.get("/api/list")).json()["groups"]
    assert plain == []  # the list screen shows open items only
    shopping = (await client.get("/api/list?include_checked=true")).json()["groups"]
    assert shopping[0]["items"][0]["status"] == "checked"


async def test_idle_trip_closes_automatically_after_the_household_limit(client: AsyncTestClient, db) -> None:
    a = await _add(client, "Рис")
    await client.post(f"/api/list/items/{a['id']}/check")
    trip = await _current(client)
    started = datetime.fromisoformat(trip["last_check_off_at"])

    async with db() as session:
        assert await close_idle_trips(session, started + timedelta(hours=1)) == 0  # 2 h default
    async with db() as session:
        assert await close_idle_trips(session, started + timedelta(hours=2, minutes=1)) == 1
    assert await _current(client) is None
    async with db() as session:
        closed = await session.get(ShoppingTrip, trip["id"])
        assert closed.closed_by == "auto"


async def test_idle_time_counts_from_the_start_when_nothing_is_checked(client: AsyncTestClient, db) -> None:
    await client.post("/api/trips/start")
    trip = await _current(client)
    started = datetime.fromisoformat(trip["started_at"])
    async with db() as session:
        assert await close_idle_trips(session, started + timedelta(hours=3)) == 1


async def test_the_janitor_compares_with_a_zone_aware_now(client: AsyncTestClient, db) -> None:
    # Prod crash: the janitor passes datetime.now(UTC), SQLite returns naive datetimes.
    await client.post("/api/trips/start")
    async with db() as session:
        assert await close_idle_trips(session, datetime.now(UTC)) == 0
    async with db() as session:
        assert await close_idle_trips(session, datetime.now(UTC) + timedelta(hours=3)) == 1


async def test_an_idle_empty_trip_is_discarded(client: AsyncTestClient, db) -> None:
    await client.post("/api/trips/start")
    trip = await _current(client)
    started = datetime.fromisoformat(trip["started_at"])
    async with db() as session:
        await close_idle_trips(session, started + timedelta(hours=5))
    async with db() as session:
        assert await session.scalar(select(func.count()).select_from(ShoppingTrip)) == 0


async def test_both_people_share_the_open_trip(anon_client: AsyncTestClient, client: AsyncTestClient) -> None:
    a = await _add(client, "Вода")
    trip = (await client.post(f"/api/list/items/{a['id']}/check")).json()
    await signup(anon_client, "partner@example.com")
    assert (await _current(anon_client))["id"] == trip["id"]
    b = await _add(anon_client, "Сок")
    joined = (await anon_client.post(f"/api/list/items/{b['id']}/check")).json()
    assert joined["id"] == trip["id"]


async def test_a_check_records_who_when_and_which_trip(client: AsyncTestClient, db) -> None:
    a = await _add(client, "Лук")
    trip = (await client.post(f"/api/list/items/{a['id']}/check")).json()
    async with db() as session:
        item = await session.get(ListItem, a["id"])
        assert item.checked_by_id is not None
        assert item.checked_at is not None
        assert item.trip_id == trip["id"]


async def test_trips_page_lists_finished_trips_with_items_and_stats(client: AsyncTestClient) -> None:
    a = await _add(client, "Сыр гауда")
    trip = (await client.post(f"/api/list/items/{a['id']}/check")).json()
    await client.post(f"/api/trips/{trip['id']}/finish")
    body = (await client.get("/api/trips")).json()
    assert len(body["trips"]) == 1
    saved = body["trips"][0]
    assert saved["store_name"] == "EDEKA"
    assert saved["closed_by"] == "user"
    assert saved["shoppers"] == "you"
    assert [i["name"] for i in saved["items"]] == ["Сыр гауда"]
    assert saved["items"][0]["by"] == "you" and saved["items"][0]["planned"] is True
    assert body["stats"]["this_week"] == 1 and body["stats"]["this_month"] == 1


async def test_trip_stats_average_minutes_and_counts() -> None:
    from app.trips import _trip_stats

    now = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
    trips = [
        {"started_at": "2026-12-01T10:00:00+00:00", "minutes": 20},
        {"started_at": "2026-11-20T10:00:00+00:00", "minutes": 40},
    ]
    assert _trip_stats(trips, now) == {"this_week": 1, "this_month": 1, "avg_minutes": 30}
    assert _trip_stats([], now) == {"this_week": 0, "this_month": 0, "avg_minutes": 0}


def _has_zone(iso: str | None) -> bool:
    return iso is not None and datetime.fromisoformat(iso).utcoffset() == timedelta(0)


async def test_times_read_back_from_the_database_say_they_are_utc(client: AsyncTestClient) -> None:
    # SQLite keeps no zone. A time sent without one is read as local time by the
    # browser, so a trip at 11:00 in Bavaria showed as 10:00.
    item = await _add(client, "Кефир")
    trip = (await client.post(f"/api/list/items/{item['id']}/check")).json()
    assert _has_zone((await _current(client))["started_at"])
    shown = (await client.get("/api/list?include_checked=true")).json()["groups"][0]["items"][0]
    assert _has_zone(shown["added_at"]) and _has_zone(shown["checked_at"])
    await client.post(f"/api/trips/{trip['id']}/finish")
    saved = (await client.get("/api/trips")).json()["trips"][0]
    assert _has_zone(saved["started_at"]) and _has_zone(saved["finished_at"])
    product = (await client.get(f"/api/products/{item['product_id']}")).json()
    assert _has_zone(product["first_added_at"]) and _has_zone(product["last_bought_at"])
    catalog = (await client.get("/api/catalog")).json()["products"]
    bought = next(p for p in catalog if p["id"] == item["product_id"])
    assert _has_zone(bought["last_bought_at"])
