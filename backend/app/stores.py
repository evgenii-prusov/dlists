"""Stores and their section order (R14, R23): list, add, rename, default, and the walking order.

The order is per store. «Другое» always stays last. A new store starts with the
default store's order.
"""

from __future__ import annotations

from litestar import get, patch, post, put
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Household, Section, Store, StoreSection, User
from .schemas import StoreIn, StoreOut, StorePatch, StoreSectionsIn
from .sections import ensure_default_store


def _store_out(store: Store) -> StoreOut:
    return StoreOut(id=store.id, name=store.name, is_default=store.is_default)


async def own_store(session: AsyncSession, user: User, store_id: int) -> Store:
    store = await session.get(Store, store_id)
    if store is None or store.household_id != user.household_id:
        raise NotFoundException(detail="Store not found")
    return store


async def store_for(session: AsyncSession, user: User, store_id: int | None) -> Store:
    """The store a request means: the given one, or the household's default."""
    household = await session.get(Household, user.household_id)
    if store_id is None:
        return await ensure_default_store(session, household)
    return await own_store(session, user, store_id)


@get("/api/stores")
async def list_stores(session: AsyncSession, user: User) -> list[StoreOut]:
    household = await session.get(Household, user.household_id)
    await ensure_default_store(session, household)
    await session.commit()
    rows = (
        (
            await session.execute(
                select(Store).where(Store.household_id == user.household_id).order_by(Store.id)
            )
        )
        .scalars()
        .all()
    )
    return [_store_out(s) for s in rows]


@post("/api/stores", status_code=201)
async def create_store(data: StoreIn, session: AsyncSession, user: User) -> StoreOut:
    name = data.name.strip()
    if not name:
        raise ClientException(detail="Store name must not be empty")
    household = await session.get(Household, user.household_id)
    default = await ensure_default_store(session, household)
    store = Store(household_id=user.household_id, name=name, is_default=False)
    session.add(store)
    await session.flush()
    # Start from the default store's walking order.
    order = (
        (
            await session.execute(
                select(StoreSection.section_id)
                .where(StoreSection.store_id == default.id)
                .order_by(StoreSection.position)
            )
        )
        .scalars()
        .all()
    )
    for position, section_id in enumerate(order):
        session.add(StoreSection(store_id=store.id, section_id=section_id, position=position))
    await session.commit()
    return _store_out(store)


@patch("/api/stores/{store_id:int}")
async def update_store(store_id: int, data: StorePatch, session: AsyncSession, user: User) -> StoreOut:
    store = await own_store(session, user, store_id)
    if data.name is not None:
        if not data.name.strip():
            raise ClientException(detail="Store name must not be empty")
        store.name = data.name.strip()
    if data.is_default:
        others = (
            (
                await session.execute(
                    select(Store).where(Store.household_id == user.household_id, Store.id != store.id)
                )
            )
            .scalars()
            .all()
        )
        for other in others:
            other.is_default = False
        store.is_default = True
    await session.commit()
    return _store_out(store)


@get("/api/stores/{store_id:int}/sections")
async def get_store_sections(store_id: int, session: AsyncSession, user: User) -> list[int]:
    store = await own_store(session, user, store_id)
    rows = (
        (
            await session.execute(
                select(StoreSection.section_id)
                .where(StoreSection.store_id == store.id)
                .order_by(StoreSection.position)
            )
        )
        .scalars()
        .all()
    )
    return list(rows)


@put("/api/stores/{store_id:int}/sections")
async def set_store_sections(
    store_id: int, data: StoreSectionsIn, session: AsyncSession, user: User
) -> list[int]:
    """Replace a store's walking order. Must list every section of the household once; «Другое» ends it."""
    store = await own_store(session, user, store_id)
    sections = (
        (await session.execute(select(Section).where(Section.household_id == user.household_id)))
        .scalars()
        .all()
    )
    by_id = {s.id: s for s in sections}
    if sorted(data.section_ids) != sorted(by_id):
        raise ClientException(detail="section_ids must list each section of the household exactly once")
    # «Другое» always last, whatever the client sent.
    ordered = [i for i in data.section_ids if not by_id[i].is_other] + [i for i in by_id if by_id[i].is_other]
    await session.execute(delete(StoreSection).where(StoreSection.store_id == store.id))
    for position, section_id in enumerate(ordered):
        session.add(StoreSection(store_id=store.id, section_id=section_id, position=position))
    await session.commit()
    return ordered


stores_handlers = [list_stores, create_store, update_store, get_store_sections, set_store_sections]
