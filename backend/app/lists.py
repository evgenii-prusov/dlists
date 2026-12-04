"""The shared lists: named lists, and adding, changing and removing items (R17-R20, R29).

Items are never hard-deleted: removing sets status "removed" and keeps who and when.
Lists are never deleted either: archiving hides an empty list. Checking off is in trips.py.
"""

from __future__ import annotations

from datetime import UTC, datetime
from urllib.parse import urlsplit

import msgspec
from litestar import Response, delete, get, patch, post
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .catalog import create_product, display_name, find_product_by_text, normalize, split_quantity
from .models import UNITS, Household, ListItem, Product, Section, ShoppingList, StoreSection, User
from .photos import photo_url
from .schemas import (
    ListGroupOut,
    ListItemIn,
    ListItemOut,
    ListItemPatch,
    ListOut,
    ShoppingListIn,
    ShoppingListOut,
    ShoppingListPatch,
)
from .sections import ensure_default_store, pick_section, section_name
from .stores import own_store, store_for


def _now() -> datetime:
    return datetime.now(UTC)


def item_out(item: ListItem, product: Product, viewer: User) -> ListItemOut:
    name, name_language = display_name(product, viewer.item_language)
    return ListItemOut(
        id=item.id,
        product_id=item.product_id,
        list_id=item.list_id,
        name=name,
        name_language=name_language,
        name_is_fallback=name_language != viewer.item_language,
        quantity=item.quantity,
        unit=item.unit,
        note=item.note,
        url=item.url,
        status=item.status,
        added_by_id=item.added_by_id,
        photo_url=photo_url(product.photo),
        added_at=item.added_at.isoformat(),
        checked_at=item.checked_at.isoformat() if item.checked_at else None,
    )


async def _household(session: AsyncSession, user: User) -> Household:
    return await session.get(Household, user.household_id)  # type: ignore[return-value]


FIRST_LIST_NAME = {"en": "Groceries", "de": "Lebensmittel", "ru": "Продукты"}


async def active_lists(session: AsyncSession, user: User) -> list[ShoppingList]:
    """The household's lists in order. The first one is made on first use, named in the user's language."""
    lists = list(
        (
            await session.execute(
                select(ShoppingList)
                .where(ShoppingList.household_id == user.household_id, ShoppingList.archived_at.is_(None))
                .order_by(ShoppingList.position, ShoppingList.id)
            )
        )
        .scalars()
        .all()
    )
    if not lists:
        first = ShoppingList(
            household_id=user.household_id,
            name=FIRST_LIST_NAME.get(user.ui_language, "Groceries"),
            position=0,
        )
        session.add(first)
        await session.flush()
        lists = [first]
    return lists


async def list_for(session: AsyncSession, user: User, list_id: int | None) -> ShoppingList:
    """The list a request means: the given one, or the household's first list."""
    if list_id is None:
        return (await active_lists(session, user))[0]
    shopping_list = await session.get(ShoppingList, list_id)
    if shopping_list is None or shopping_list.household_id != user.household_id:
        raise NotFoundException(detail="List not found")
    return shopping_list


def _list_out(shopping_list: ShoppingList, open_items: int) -> ShoppingListOut:
    return ShoppingListOut(
        id=shopping_list.id,
        name=shopping_list.name,
        store_id=shopping_list.store_id,
        open_items=open_items,
    )


async def _open_counts(session: AsyncSession, household_id: int) -> dict[int, int]:
    return dict(
        (
            await session.execute(
                select(ListItem.list_id, func.count(ListItem.id))
                .where(ListItem.household_id == household_id, ListItem.status == "open")
                .group_by(ListItem.list_id)
            )
        ).all()
    )


def _clean_name(name: str) -> str:
    name = name.strip()
    if not name:
        raise ClientException(detail="List name must not be empty")
    return name


@get("/api/lists")
async def get_lists(session: AsyncSession, user: User) -> list[ShoppingListOut]:
    """The household's lists, in order, with how many open items each has (R17)."""
    lists = await active_lists(session, user)
    await session.commit()
    counts = await _open_counts(session, user.household_id)
    return [_list_out(sl, counts.get(sl.id, 0)) for sl in lists]


@post("/api/lists", status_code=201)
async def create_list(data: ShoppingListIn, session: AsyncSession, user: User) -> ShoppingListOut:
    lists = await active_lists(session, user)
    shopping_list = ShoppingList(
        household_id=user.household_id,
        name=_clean_name(data.name),
        position=max(sl.position for sl in lists) + 1,
    )
    session.add(shopping_list)
    await session.commit()
    return _list_out(shopping_list, 0)


@patch("/api/lists/{list_id:int}")
async def update_list(
    list_id: int, data: ShoppingListPatch, session: AsyncSession, user: User
) -> ShoppingListOut:
    """Rename, set the remembered store, or archive. Only an empty list can be archived, never the last."""
    shopping_list = await list_for(session, user, list_id)
    if shopping_list.archived_at is not None:
        raise NotFoundException(detail="List not found")
    if data.name is not None:
        shopping_list.name = _clean_name(data.name)
    if data.store_id is not None:
        shopping_list.store_id = (await own_store(session, user, data.store_id)).id
    counts = await _open_counts(session, user.household_id)
    if data.archived:
        if counts.get(shopping_list.id, 0) or await _has_checked(session, shopping_list.id):
            raise ClientException(detail="Empty the list before archiving it", status_code=409)
        if len(await active_lists(session, user)) == 1:
            raise ClientException(detail="The last list cannot be archived", status_code=409)
        shopping_list.archived_at = _now()
    await session.commit()
    return _list_out(shopping_list, counts.get(shopping_list.id, 0))


async def _has_checked(session: AsyncSession, list_id: int) -> bool:
    return (
        await session.scalar(
            select(func.count(ListItem.id)).where(ListItem.list_id == list_id, ListItem.status == "checked")
        )
    ) > 0


async def _open_item_for(session: AsyncSession, list_id: int, product_id: int) -> ListItem | None:
    return (
        await session.execute(
            select(ListItem).where(
                ListItem.list_id == list_id,
                ListItem.product_id == product_id,
                ListItem.status == "open",
            )
        )
    ).scalar()


def clean_note(note: str | None) -> str | None:
    note = (note or "").strip()
    if len(note) > 200:
        raise ClientException(detail="A note is at most 200 characters")
    return note or None


def clean_url(url: str | None) -> str | None:
    """A web link or nothing. Only http(s), so a link can never run script in the app."""
    url = (url or "").strip()
    if not url:
        return None
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        raise ClientException(detail="A link must start with http:// or https://")
    if len(url) > 2000:
        raise ClientException(detail="A link is at most 2000 characters")
    return url


def _check_unit(unit: str | None) -> None:
    if unit is not None and unit not in UNITS:
        raise ClientException(detail=f"unit must be one of {', '.join(UNITS)}")


@get("/api/list")
async def get_list(
    session: AsyncSession,
    user: User,
    include_checked: bool = False,
    store_id: int | None = None,
    list_id: int | None = None,
) -> ListOut:
    """One list's open items grouped by section in a store's walking order, «Другое» last (R14, R17, R23).

    The store is the given one, else the one the list was last shopped in, else the default.
    With include_checked, items in the cart are included too, with status "checked" (the shopping view).
    """
    shopping_list = await list_for(session, user, list_id)
    store = await store_for(session, user, store_id if store_id is not None else shopping_list.store_id)
    await session.commit()
    rows = (
        await session.execute(
            select(ListItem, Product)
            .join(Product, Product.id == ListItem.product_id)
            .where(
                ListItem.list_id == shopping_list.id,
                ListItem.status.in_(("open", "checked")) if include_checked else ListItem.status == "open",
            )
            .order_by(ListItem.added_at, ListItem.id)
        )
    ).all()
    order = (
        await session.execute(
            select(StoreSection.section_id, Section)
            .join(Section, Section.id == StoreSection.section_id)
            .where(StoreSection.store_id == store.id)
            .order_by(StoreSection.position)
        )
    ).all()
    groups: dict[int, list[ListItemOut]] = {}
    for item, product in rows:
        section_id = product.section_id or _other_id(order)
        groups.setdefault(section_id, []).append(item_out(item, product, user))
    out: list[ListGroupOut] = []
    for section_id, section in order:
        if section_id in groups:
            name, name_language = section_name(section, user.item_language)
            out.append(
                ListGroupOut(
                    section_id=section_id,
                    name=name,
                    name_language=name_language,
                    items=groups.pop(section_id),
                )
            )
    return ListOut(list_id=shopping_list.id, store_id=store.id, groups=out)


def _other_id(order: list) -> int:
    for section_id, section in order:
        if section.is_other:
            return section_id
    raise RuntimeError("store has no «Другое» section")


@post("/api/list/items", status_code=201)
async def add_item(data: ListItemIn, session: AsyncSession, user: User) -> Response[ListItemOut]:
    """Add by product id or text. A product already on that list is updated, not duplicated (R19)."""
    _check_unit(data.unit)
    data.note = clean_note(data.note) if data.note is not None else None
    data.url = clean_url(data.url) if data.url is not None else None
    household = await _household(session, user)
    if (data.product_id is None) == (data.text is None):
        raise ClientException(detail="Send exactly one of product_id or text")
    shopping_list = await list_for(session, user, data.list_id)
    if shopping_list.archived_at is not None:
        raise ClientException(detail="This list is archived", status_code=409)

    await ensure_default_store(session, household)  # seeds the starting sections on first use
    if data.product_id is not None:
        product = await session.get(Product, data.product_id)
        if product is None or product.household_id != household.id or product.deleted_at is not None:
            raise NotFoundException(detail="Product not found")
    else:
        assert data.text is not None
        if not normalize(data.text):
            raise ClientException(detail="Text must not be empty")
        # An exact name wins; otherwise "Яйца 10шт" means the product «Яйца», 10 pcs.
        product = await find_product_by_text(session, household.id, data.text)
        name = data.text
        if product is None:
            name, quantity, unit = split_quantity(data.text)
            if quantity is not None and data.quantity is None:
                data.quantity, data.unit = quantity, data.unit or unit
            product = await find_product_by_text(session, household.id, name)
        if product is None:
            product = await create_product(session, household.id, name, user.item_language)
            product.section_id = (await pick_section(session, household, product)).id

    existing = await _open_item_for(session, shopping_list.id, product.id)
    if existing is not None:
        if data.quantity is not None:
            existing.quantity = data.quantity
        if data.unit is not None:
            existing.unit = data.unit
        if data.note is not None:
            existing.note = data.note
        if data.url is not None:
            existing.url = data.url
        await session.commit()
        return Response(item_out(existing, product, user), status_code=200)

    item = ListItem(
        household_id=household.id,
        list_id=shopping_list.id,
        product_id=product.id,
        quantity=data.quantity,
        unit=data.unit,
        note=data.note,
        url=data.url,
        status="open",
        added_by_id=user.id,
        added_at=_now(),
    )
    session.add(item)
    await session.commit()
    return Response(item_out(item, product, user), status_code=201)


async def _own_open_item(session: AsyncSession, user: User, item_id: int) -> ListItem:
    item = await session.get(ListItem, item_id)
    if item is None or item.household_id != user.household_id:
        raise NotFoundException(detail="Item not found")
    if item.status != "open":
        raise ClientException(detail=f"Item is {item.status}, not open", status_code=409)
    return item


@patch("/api/list/items/{item_id:int}")
async def update_item(item_id: int, data: ListItemPatch, session: AsyncSession, user: User) -> ListItemOut:
    if data.unit is not msgspec.UNSET:
        _check_unit(data.unit)
    if data.quantity is not msgspec.UNSET and data.quantity is not None and data.quantity <= 0:
        raise ClientException(detail="Quantity must be more than 0")
    note = clean_note(data.note) if data.note is not msgspec.UNSET else msgspec.UNSET
    url = clean_url(data.url) if data.url is not msgspec.UNSET else msgspec.UNSET

    item = await _own_open_item(session, user, item_id)
    target: ShoppingList | None = None
    if data.list_id is not msgspec.UNSET and data.list_id != item.list_id:
        target = await list_for(session, user, data.list_id)
        if target.archived_at is not None:
            raise ClientException(detail="This list is archived", status_code=409)

    existing = await _open_item_for(session, target.id, item.product_id) if target is not None else None
    if existing is not None:
        # R19: the target list already has an open line for this product — merge into it, keep history.
        eff_quantity = item.quantity if data.quantity is msgspec.UNSET else data.quantity
        eff_unit = item.unit if data.unit is msgspec.UNSET else data.unit
        eff_note = item.note if note is msgspec.UNSET else note
        eff_url = item.url if url is msgspec.UNSET else url
        if eff_quantity is not None:
            existing.quantity = eff_quantity
        if eff_unit is not None:
            existing.unit = eff_unit
        if eff_note is not None:
            existing.note = eff_note
        if eff_url is not None:
            existing.url = eff_url
        item.status = "removed"
        item.removed_by_id = user.id
        item.removed_at = _now()
        item = existing
    else:
        if data.quantity is not msgspec.UNSET:
            item.quantity = data.quantity
        if data.unit is not msgspec.UNSET:
            item.unit = data.unit
        if note is not msgspec.UNSET:
            item.note = note
        if url is not msgspec.UNSET:
            item.url = url
        if target is not None:
            item.list_id = target.id

    product = await session.get(Product, item.product_id)
    await session.commit()
    return item_out(item, product, user)


@delete("/api/list/items/{item_id:int}", status_code=204)
async def remove_item(item_id: int, session: AsyncSession, user: User) -> None:
    """Remove an item by hand. Kept in history with status removed (R20)."""
    item = await _own_open_item(session, user, item_id)
    item.status = "removed"
    item.removed_by_id = user.id
    item.removed_at = _now()
    await session.commit()


list_handlers = [get_lists, create_list, update_list]
