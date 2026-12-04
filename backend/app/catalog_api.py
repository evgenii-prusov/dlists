"""GET /api/catalog: every product with its names, aliases and purchase counts, for autocomplete (R18).

The client searches this list itself, so suggestions appear at once. The response
carries an ETag: the client sends If-None-Match and gets 304 when nothing changed.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any

from litestar import Request, Response, get, patch, post
from litestar import delete as delete_route
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .catalog import clean_text, normalize
from .models import LANGUAGES, ListItem, Product, ProductAlias, ProductPhoto, Purchase, Section, User
from .photos import photo_url
from .schemas import ProductMergeIn, ProductPatchIn

PURCHASE_WINDOW_DAYS = 90  # R18: "bought 12×" counts purchases in the last 90 days


@get("/api/catalog")
async def get_catalog(request: Request, session: AsyncSession, user: User) -> Response[Any]:
    products = (
        (
            await session.execute(
                select(Product)
                .where(Product.household_id == user.household_id, Product.deleted_at.is_(None))
                .order_by(Product.id)
            )
        )
        .scalars()
        .all()
    )
    aliases: dict[int, list[str]] = {}
    for alias in (
        await session.execute(
            select(ProductAlias)
            .where(ProductAlias.household_id == user.household_id)
            .order_by(ProductAlias.id)
        )
    ).scalars():
        aliases.setdefault(alias.product_id, []).append(alias.text)
    since = datetime.now(UTC).replace(tzinfo=None) - timedelta(days=PURCHASE_WINDOW_DAYS)
    counts = dict(
        (
            await session.execute(
                select(Purchase.product_id, func.count(Purchase.id))
                .where(Purchase.household_id == user.household_id, Purchase.purchased_at >= since)
                .group_by(Purchase.product_id)
            )
        ).all()
    )
    last = dict(
        (
            await session.execute(
                select(Purchase.product_id, func.max(Purchase.purchased_at))
                .where(Purchase.household_id == user.household_id)
                .group_by(Purchase.product_id)
            )
        ).all()
    )
    body = {
        "products": [
            {
                "id": p.id,
                "name_ru": p.name_ru,
                "name_de": p.name_de,
                "name_en": p.name_en,
                "first_language": p.first_language,
                "section_id": p.section_id,
                "aliases": aliases.get(p.id, []),
                "purchases_90d": counts.get(p.id, 0),
                "last_bought_at": last[p.id].isoformat() if last.get(p.id) else None,
            }
            for p in products
        ]
    }
    payload = json.dumps(body, ensure_ascii=False, sort_keys=True).encode()
    etag = '"' + hashlib.sha256(payload).hexdigest()[:32] + '"'
    if request.headers.get("if-none-match") == etag:
        return Response(content=None, status_code=304, headers={"ETag": etag})
    return Response(content=body, status_code=200, headers={"ETag": etag})


catalog_handlers = [get_catalog]


@get("/api/products/{product_id:int}")
async def get_product(product_id: int, session: AsyncSession, user: User) -> dict[str, Any]:
    """One product for its page: names, section, aliases, and the history of adds and purchases (R12, R16)."""
    product = await _own_product(session, user, product_id)
    aliases = (
        (
            await session.execute(
                select(ProductAlias.text)
                .where(ProductAlias.product_id == product.id)
                .order_by(ProductAlias.id)
            )
        )
        .scalars()
        .all()
    )
    first_added = await session.scalar(
        select(func.min(ListItem.added_at)).where(ListItem.product_id == product.id)
    )
    purchases = (
        await session.execute(
            select(func.count(Purchase.id), func.max(Purchase.purchased_at)).where(
                Purchase.product_id == product.id
            )
        )
    ).one()
    return {
        "id": product.id,
        "names": {"ru": product.name_ru, "de": product.name_de, "en": product.name_en},
        "first_language": product.first_language,
        "section_id": product.section_id,
        "photo_url": photo_url(product.photo),
        "aliases": list(aliases),
        "first_added_at": first_added.isoformat() if first_added else None,
        "times_bought": purchases[0],
        "last_bought_at": purchases[1].isoformat() if purchases[1] else None,
    }


@patch("/api/products/{product_id:int}")
async def update_product(
    product_id: int, data: ProductPatchIn, session: AsyncSession, user: User
) -> dict[str, Any]:
    """Edit names, section and aliases by hand. A language may have no name, but not all of them (R12)."""
    product = await _own_product(session, user, product_id)
    new_names: list[tuple[str, str]] = []
    for language in LANGUAGES:
        value = getattr(data, f"name_{language}")
        if value is not None:
            clean = clean_text(value) or None
            if clean and clean != getattr(product, f"name_{language}"):
                new_names.append((clean, language))
            setattr(product, f"name_{language}", clean)
    if not any(getattr(product, f"name_{language}") for language in LANGUAGES):
        raise ClientException(detail="A product needs a name in at least one language")
    # A name is also a way to find the product: typing it later must not create a twin.
    for name, language in new_names:
        await _add_alias(session, user, product, name, language)
    if data.section_id is not None:
        section = await session.get(Section, data.section_id)
        if section is None or section.household_id != user.household_id:
            raise NotFoundException(detail="Section not found")
        product.section_id = section.id  # overwrites the section for good (R16)
    for text in data.aliases_remove:
        await session.execute(
            delete(ProductAlias).where(
                ProductAlias.household_id == user.household_id,
                ProductAlias.product_id == product.id,
                ProductAlias.normalized == normalize(text),
            )
        )
    for text in data.aliases_add:
        await _add_alias(session, user, product, text, None)
    await session.commit()
    return await get_product.fn(product.id, session, user)  # type: ignore[attr-defined]


async def _alias_owner(session: AsyncSession, household_id: int, text: str) -> int | None:
    return (
        await session.execute(
            select(ProductAlias.product_id).where(
                ProductAlias.household_id == household_id, ProductAlias.normalized == normalize(text)
            )
        )
    ).scalar()


async def _add_alias(
    session: AsyncSession, user: User, product: Product, text: str, language: str | None
) -> None:
    """Point `text` at `product`. A text that already names another product is a 409: merge them instead."""
    clean = clean_text(text)
    if not clean:
        return
    await session.flush()
    owner = await _alias_owner(session, user.household_id, clean)
    if owner is not None and owner != product.id:
        raise ClientException(
            detail=f"«{clean}» already belongs to another product. Merge the two instead.", status_code=409
        )
    if owner is None:
        session.add(
            ProductAlias(
                household_id=user.household_id,
                product_id=product.id,
                text=clean,
                normalized=normalize(clean),
                language=language,
            )
        )


@post("/api/products/{product_id:int}/merge", status_code=200)
async def merge_product(
    product_id: int, data: ProductMergeIn, session: AsyncSession, user: User
) -> dict[str, Any]:
    """Fold a duplicate into another product, then delete the duplicate.

    The target keeps its names; names it lacks are taken from the duplicate. Every
    name and alias of the duplicate becomes an alias of the target, and its list
    items and purchases move over, so history is kept. If both are open on the list,
    the target's line stays and the duplicate's is marked removed.
    """
    source = await _own_product(session, user, product_id)
    target = await _own_product(session, user, data.into_id)
    if source.id == target.id:
        raise ClientException(detail="A product cannot be merged into itself")

    for language in LANGUAGES:
        if not getattr(target, f"name_{language}") and getattr(source, f"name_{language}"):
            setattr(target, f"name_{language}", getattr(source, f"name_{language}"))
    if target.section_id is None:
        target.section_id = source.section_id
    if target.default_unit is None:
        target.default_unit = source.default_unit
    # The target keeps its own photo; without one it takes the duplicate's. Either way
    # the duplicate's photo records move over, so none is lost when its row goes.
    if target.photo is None:
        target.photo = source.photo
    elif source.photo is not None:
        await session.execute(
            update(ProductPhoto)
            .where(ProductPhoto.product_id == source.id, ProductPhoto.removed_at.is_(None))
            .values(removed_at=datetime.now(UTC), removed_by_id=user.id)
        )
    await session.execute(
        update(ProductPhoto).where(ProductPhoto.product_id == source.id).values(product_id=target.id)
    )

    # R19 holds per list: where both are open on the same list, the duplicate's line goes.
    target_open_lists = set(
        (
            await session.execute(
                select(ListItem.list_id).where(ListItem.product_id == target.id, ListItem.status == "open")
            )
        )
        .scalars()
        .all()
    )
    source_open = (
        (
            await session.execute(
                select(ListItem).where(ListItem.product_id == source.id, ListItem.status == "open")
            )
        )
        .scalars()
        .all()
    )
    for item in source_open:
        if item.list_id in target_open_lists:
            item.status = "removed"
            item.removed_by_id = user.id
            item.removed_at = datetime.now(UTC)
    await session.flush()
    await session.execute(
        update(ListItem).where(ListItem.product_id == source.id).values(product_id=target.id)
    )
    await session.execute(
        update(Purchase).where(Purchase.product_id == source.id).values(product_id=target.id)
    )
    await session.execute(
        update(ProductAlias).where(ProductAlias.product_id == source.id).values(product_id=target.id)
    )
    await session.flush()
    for language in LANGUAGES:
        name = getattr(source, f"name_{language}")
        if name:
            await _add_alias(session, user, target, name, language)
    await session.delete(source)
    await session.commit()
    return await get_product.fn(target.id, session, user)  # type: ignore[attr-defined]


@delete_route("/api/products/{product_id:int}", status_code=204)
async def delete_product(product_id: int, session: AsyncSession, user: User) -> None:
    """Drop a product from the catalog (a typo, a test entry). Nothing is hard-deleted.

    The product row stays, marked deleted, so old items and purchases keep their
    names. Its open list lines are marked removed. Its aliases go, so typing one of
    its names later creates a fresh product instead of finding this one.
    """
    product = await _own_product(session, user, product_id)
    now = datetime.now(UTC)
    product.deleted_at = now
    await session.execute(
        update(ListItem)
        .where(ListItem.product_id == product.id, ListItem.status == "open")
        .values(status="removed", removed_by_id=user.id, removed_at=now)
    )
    await session.execute(delete(ProductAlias).where(ProductAlias.product_id == product.id))
    await session.commit()


async def _own_product(session: AsyncSession, user: User, product_id: int) -> Product:
    product = await session.get(Product, product_id)
    if product is None or product.household_id != user.household_id or product.deleted_at is not None:
        raise NotFoundException(detail="Product not found")
    return product


catalog_handlers.extend([get_product, update_product, merge_product, delete_product])
