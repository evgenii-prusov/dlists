"""The shared list: add, change and remove items (R17-R20, R29).

Items are never hard-deleted: removing sets status "removed" and keeps who and when.
Checking off and trips come in dlists-23l.5.
"""

from __future__ import annotations

from datetime import UTC, datetime

from litestar import Response, delete, get, patch, post
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .catalog import (
    create_product,
    display_name,
    ensure_default_store,
    find_product_by_text,
    normalize,
)
from .models import UNITS, Household, ListItem, Product, User
from .schemas import ListItemIn, ListItemOut, ListItemPatch, ListOut


def _now() -> datetime:
    return datetime.now(UTC)


def _item_out(item: ListItem, product: Product, viewer: User) -> ListItemOut:
    name, name_language = display_name(product, viewer.item_language)
    return ListItemOut(
        id=item.id,
        product_id=item.product_id,
        name=name,
        name_language=name_language,
        name_is_fallback=name_language != viewer.item_language,
        quantity=item.quantity,
        unit=item.unit,
        note=item.note,
        status=item.status,
        added_by_id=item.added_by_id,
        added_at=item.added_at.isoformat(),
    )


async def _household(session: AsyncSession, user: User) -> Household:
    return await session.get(Household, user.household_id)  # type: ignore[return-value]


async def _open_item_for(session: AsyncSession, household_id: int, product_id: int) -> ListItem | None:
    return (
        await session.execute(
            select(ListItem).where(
                ListItem.household_id == household_id,
                ListItem.product_id == product_id,
                ListItem.status == "open",
            )
        )
    ).scalar()


def _check_unit(unit: str | None) -> None:
    if unit is not None and unit not in UNITS:
        raise ClientException(detail=f"unit must be one of {', '.join(UNITS)}")


@get("/api/list")
async def get_list(session: AsyncSession, user: User) -> ListOut:
    """Open items for the household, oldest first. Grouping by section comes with dlists-23l.4."""
    household = await _household(session, user)
    await ensure_default_store(session, household)
    await session.commit()
    rows = (
        await session.execute(
            select(ListItem, Product)
            .join(Product, Product.id == ListItem.product_id)
            .where(ListItem.household_id == household.id, ListItem.status == "open")
            .order_by(ListItem.added_at, ListItem.id)
        )
    ).all()
    return ListOut(items=[_item_out(item, product, user) for item, product in rows])


@post("/api/list/items", status_code=201)
async def add_item(data: ListItemIn, session: AsyncSession, user: User) -> Response[ListItemOut]:
    """Add by product id or text. A product already on the list is updated, not duplicated (R19)."""
    _check_unit(data.unit)
    household = await _household(session, user)
    if (data.product_id is None) == (data.text is None):
        raise ClientException(detail="Send exactly one of product_id or text")

    if data.product_id is not None:
        product = await session.get(Product, data.product_id)
        if product is None or product.household_id != household.id:
            raise NotFoundException(detail="Product not found")
    else:
        assert data.text is not None
        if not normalize(data.text):
            raise ClientException(detail="Text must not be empty")
        product = await find_product_by_text(session, household.id, data.text)
        if product is None:
            product = await create_product(session, household.id, data.text, user.item_language)

    existing = await _open_item_for(session, household.id, product.id)
    if existing is not None:
        if data.quantity is not None:
            existing.quantity = data.quantity
        if data.unit is not None:
            existing.unit = data.unit
        if data.note is not None:
            existing.note = data.note
        await session.commit()
        return Response(_item_out(existing, product, user), status_code=200)

    item = ListItem(
        household_id=household.id,
        product_id=product.id,
        quantity=data.quantity,
        unit=data.unit,
        note=data.note,
        status="open",
        added_by_id=user.id,
        added_at=_now(),
    )
    session.add(item)
    await session.commit()
    return Response(_item_out(item, product, user), status_code=201)


async def _own_open_item(session: AsyncSession, user: User, item_id: int) -> ListItem:
    item = await session.get(ListItem, item_id)
    if item is None or item.household_id != user.household_id:
        raise NotFoundException(detail="Item not found")
    if item.status != "open":
        raise ClientException(detail=f"Item is {item.status}, not open", status_code=409)
    return item


@patch("/api/list/items/{item_id:int}")
async def update_item(item_id: int, data: ListItemPatch, session: AsyncSession, user: User) -> ListItemOut:
    _check_unit(data.unit)
    item = await _own_open_item(session, user, item_id)
    if data.quantity is not None:
        item.quantity = data.quantity
    if data.unit is not None:
        item.unit = data.unit
    if data.note is not None:
        item.note = data.note
    product = await session.get(Product, item.product_id)
    await session.commit()
    return _item_out(item, product, user)


@delete("/api/list/items/{item_id:int}", status_code=204)
async def remove_item(item_id: int, session: AsyncSession, user: User) -> None:
    """Remove an item by hand. Kept in history with status removed (R20)."""
    item = await _own_open_item(session, user, item_id)
    item.status = "removed"
    item.removed_by_id = user.id
    item.removed_at = _now()
    await session.commit()
