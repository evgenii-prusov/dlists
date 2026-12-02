"""Shopping trips: check items off, start and finish a trip, close idle trips (R24-R27).

A trip belongs to one store. Check-offs by either person join the same open
trip. Finishing (or the idle rule) turns every checked item into a planned
purchase; unchecked items stay on the list. A trip with nothing checked is
discarded, so it leaves no empty history behind.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from litestar import Response, get, post
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .catalog import display_name
from .lists import item_out
from .models import Household, ListItem, Product, Purchase, ShoppingList, ShoppingTrip, Store, User
from .schemas import ListItemOut, ShoppingTripOut
from .stores import store_for

log = logging.getLogger(__name__)
JANITOR_INTERVAL_SECONDS = 300  # R26: idle trips are checked every 5 minutes


def _now() -> datetime:
    return datetime.now(UTC)


def _utc(moment: datetime) -> datetime:
    """SQLite hands datetimes back without a zone; they are stored in UTC."""
    return moment.replace(tzinfo=UTC) if moment.tzinfo is None else moment.astimezone(UTC)


def _trip_out(trip: ShoppingTrip) -> ShoppingTripOut:
    return ShoppingTripOut(
        id=trip.id,
        store_id=trip.store_id,
        started_at=trip.started_at.isoformat(),
        started_via=trip.started_via,
        last_check_off_at=trip.last_check_off_at.isoformat() if trip.last_check_off_at else None,
        finished_at=trip.finished_at.isoformat() if trip.finished_at else None,
        closed_by=trip.closed_by,
    )


async def _open_trip(session: AsyncSession, household_id: int, store_id: int) -> ShoppingTrip | None:
    return (
        await session.execute(
            select(ShoppingTrip).where(
                ShoppingTrip.household_id == household_id,
                ShoppingTrip.store_id == store_id,
                ShoppingTrip.finished_at.is_(None),
            )
        )
    ).scalar()


async def _household(session: AsyncSession, user: User) -> Household:
    return await session.get(Household, user.household_id)  # type: ignore[return-value]


async def _close_trip(session: AsyncSession, trip: ShoppingTrip, *, closed_by: str, now: datetime) -> bool:
    """Close one trip. Returns False when it had nothing checked and was discarded."""
    checked = (
        (
            await session.execute(
                select(ListItem).where(ListItem.trip_id == trip.id, ListItem.status == "checked")
            )
        )
        .scalars()
        .all()
    )
    if not checked:
        await session.delete(trip)  # R26: a trip that closes empty is discarded
        return False
    for item in checked:
        item.status = "bought"
        session.add(
            Purchase(
                household_id=trip.household_id,
                product_id=item.product_id,
                store_id=trip.store_id,
                trip_id=trip.id,
                list_item_id=item.id,
                quantity=item.quantity,
                unit=item.unit,
                planned=True,
                purchased_at=item.checked_at or now,
                checked_by_id=item.checked_by_id,
            )
        )
    trip.finished_at = now
    trip.closed_by = closed_by
    return True


@post("/api/list/items/{item_id:int}/check", status_code=200)
async def check_item(
    item_id: int, session: AsyncSession, user: User, store_id: int | None = None
) -> Response[ShoppingTripOut]:
    """Check an item off. Joins the open trip for its store, or starts one (R25)."""
    item = await session.get(ListItem, item_id)
    if item is None or item.household_id != user.household_id:
        raise NotFoundException(detail="Item not found")
    if item.status != "open":
        raise ClientException(detail=f"Item is {item.status}, not open", status_code=409)
    household = await _household(session, user)
    store = await store_for(session, user, store_id)
    now = _now()
    trip = await _open_trip(session, household.id, store.id)
    if trip is None:
        trip = ShoppingTrip(
            household_id=household.id,
            store_id=store.id,
            started_at=now,
            started_via="check_off",
        )
        session.add(trip)
        await session.flush()
    shopping_list = await session.get(ShoppingList, item.list_id)
    shopping_list.store_id = store.id  # the list remembers where it was last shopped (R23)
    item.status = "checked"
    item.checked_by_id = user.id
    item.checked_at = now
    item.trip_id = trip.id
    trip.last_check_off_at = now
    await session.commit()
    return Response(_trip_out(trip), status_code=200)


@post("/api/list/items/{item_id:int}/uncheck", status_code=200)
async def uncheck_item(item_id: int, session: AsyncSession, user: User) -> ListItemOut:
    """Undo a check-off. The item goes back to the list; the timeline keeps the first check."""
    item = await session.get(ListItem, item_id)
    if item is None or item.household_id != user.household_id:
        raise NotFoundException(detail="Item not found")
    if item.status != "checked":
        raise ClientException(detail=f"Item is {item.status}, not checked", status_code=409)
    item.status = "open"
    item.trip_id = None
    item.checked_by_id = None
    item.checked_at = None
    product = await session.get(Product, item.product_id)
    await session.commit()
    return item_out(item, product, user)


@get("/api/trips/current")
async def current_trip(session: AsyncSession, user: User, store_id: int | None = None) -> dict[str, Any]:
    household = await _household(session, user)
    store = await store_for(session, user, store_id)
    await session.commit()
    trip = await _open_trip(session, household.id, store.id)
    return {"trip": _trip_out(trip) if trip else None}


@post("/api/trips/start", status_code=201)
async def start_trip(
    session: AsyncSession, user: User, store_id: int | None = None
) -> Response[ShoppingTripOut]:
    """Start Shopping (R25): the trip's start time is now. Returns the open trip if there already is one."""
    household = await _household(session, user)
    store = await store_for(session, user, store_id)
    trip = await _open_trip(session, household.id, store.id)
    if trip is not None:
        await session.commit()
        return Response(_trip_out(trip), status_code=200)
    trip = ShoppingTrip(
        household_id=household.id,
        store_id=store.id,
        started_at=_now(),
        started_via="button",
    )
    session.add(trip)
    await session.commit()
    return Response(_trip_out(trip), status_code=201)


@post("/api/trips/{trip_id:int}/finish", status_code=200)
async def finish_trip(trip_id: int, session: AsyncSession, user: User) -> dict[str, bool]:
    """Finish Shopping by hand (R26). Checked items become planned purchases of this trip."""
    trip = await session.get(ShoppingTrip, trip_id)
    if trip is None or trip.household_id != user.household_id:
        raise NotFoundException(detail="Trip not found")
    if trip.finished_at is not None:
        raise ClientException(detail="Trip is already finished", status_code=409)
    kept = await _close_trip(session, trip, closed_by="user", now=_now())
    await session.commit()
    return {"kept": kept}


async def close_idle_trips(session: AsyncSession, now: datetime) -> int:
    """Close every open trip whose idle time has passed (R26). Returns how many were closed.

    Idle time counts from the last check-off, or from the start while nothing is
    checked. The household sets the limit: 1 to 3 hours.
    """
    closed = 0
    trips = (
        (await session.execute(select(ShoppingTrip).where(ShoppingTrip.finished_at.is_(None))))
        .scalars()
        .all()
    )
    for trip in trips:
        household = await session.get(Household, trip.household_id)
        idle_since = _utc(trip.last_check_off_at or trip.started_at)
        if _utc(now) - idle_since >= timedelta(hours=household.trip_idle_hours):
            await _close_trip(session, trip, closed_by="auto", now=now)
            closed += 1
    await session.commit()
    return closed


async def trip_janitor(sessions: async_sessionmaker, interval: int = JANITOR_INTERVAL_SECONDS) -> None:
    """Background loop: close idle trips every few minutes. Runs in the app process."""
    while True:
        try:
            async with sessions() as session:
                closed = await close_idle_trips(session, _now())
                if closed:
                    log.info("closed %d idle trip(s)", closed)
        except Exception:  # keep the loop alive; the next tick retries
            log.exception("trip janitor failed")
        await asyncio.sleep(interval)


trip_handlers = [check_item, uncheck_item, current_trip, start_trip, finish_trip]


@get("/api/trips")
async def list_trips(session: AsyncSession, user: User) -> dict[str, Any]:
    """Finished trips with their purchases, newest first, plus the stats tiles (R28, ui.md "Trips")."""
    household = await _household(session, user)
    trips = (
        (
            await session.execute(
                select(ShoppingTrip)
                .where(ShoppingTrip.household_id == household.id, ShoppingTrip.finished_at.is_not(None))
                .order_by(ShoppingTrip.started_at.desc(), ShoppingTrip.id.desc())
            )
        )
        .scalars()
        .all()
    )
    out: list[dict[str, Any]] = []
    for trip in trips:
        store = await session.get(Store, trip.store_id)
        rows = (
            await session.execute(
                select(Purchase, Product)
                .join(Product, Product.id == Purchase.product_id)
                .where(Purchase.trip_id == trip.id)
                .order_by(Purchase.id)
            )
        ).all()
        shoppers = {p.checked_by_id for p, _ in rows}
        items = []
        for purchase, product in rows:
            name, name_language = display_name(product, user.item_language)
            items.append(
                {
                    "name": name,
                    "name_language": name_language,
                    "quantity": purchase.quantity,
                    "unit": purchase.unit,
                    "planned": purchase.planned,
                    "by": "you" if purchase.checked_by_id == user.id else "partner",
                }
            )
        out.append(
            {
                "id": trip.id,
                "store_name": store.name,
                "started_at": trip.started_at.isoformat(),
                "finished_at": trip.finished_at.isoformat(),
                "closed_by": trip.closed_by,
                "minutes": int((trip.finished_at - trip.started_at).total_seconds() // 60),
                "shoppers": "both" if len(shoppers) > 1 else ("you" if user.id in shoppers else "partner"),
                "items": items,
            }
        )
    return {"trips": out, "stats": _trip_stats(out, _now())}


def _trip_stats(trips: list[dict[str, Any]], now: datetime) -> dict[str, Any]:
    """Trips this ISO week, this calendar month, and the average minutes in the store."""
    week = now.isocalendar()[:2]
    this_week = sum(1 for t in trips if datetime.fromisoformat(t["started_at"]).isocalendar()[:2] == week)
    this_month = sum(
        1
        for t in trips
        if (dt := datetime.fromisoformat(t["started_at"])).year == now.year and dt.month == now.month
    )
    average = round(sum(t["minutes"] for t in trips) / len(trips)) if trips else 0
    return {"this_week": this_week, "this_month": this_month, "avg_minutes": average}


trip_handlers.append(list_trips)
