"""GET /api/catalog: every product with its names, aliases and purchase counts, for autocomplete (R18).

The client searches this list itself, so suggestions appear at once. The response
carries an ETag: the client sends If-None-Match and gets 304 when nothing changed.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any

from litestar import Request, Response, get, patch
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .catalog import clean_text, normalize
from .models import LANGUAGES, ListItem, Product, ProductAlias, Purchase, Section, User
from .schemas import ProductPatchIn

PURCHASE_WINDOW_DAYS = 90  # R18: "bought 12×" counts purchases in the last 90 days


@get("/api/catalog")
async def get_catalog(request: Request, session: AsyncSession, user: User) -> Response[Any]:
    products = (
        (
            await session.execute(
                select(Product).where(Product.household_id == user.household_id).order_by(Product.id)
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
    for language in LANGUAGES:
        value = getattr(data, f"name_{language}")
        if value is not None:
            setattr(product, f"name_{language}", clean_text(value) or None)
    if not any(getattr(product, f"name_{language}") for language in LANGUAGES):
        raise ClientException(detail="A product needs a name in at least one language")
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
        clean = clean_text(text)
        if not clean:
            continue
        taken = await session.execute(
            select(ProductAlias.product_id).where(
                ProductAlias.household_id == user.household_id, ProductAlias.normalized == normalize(clean)
            )
        )
        owner = taken.scalar()
        if owner is not None and owner != product.id:
            raise ClientException(detail=f"«{clean}» already belongs to another product", status_code=409)
        if owner is None:
            session.add(
                ProductAlias(
                    household_id=user.household_id,
                    product_id=product.id,
                    text=clean,
                    normalized=normalize(clean),
                )
            )
    await session.commit()
    return await get_product.fn(product.id, session, user)  # type: ignore[attr-defined]


async def _own_product(session: AsyncSession, user: User, product_id: int) -> Product:
    product = await session.get(Product, product_id)
    if product is None or product.household_id != user.household_id:
        raise NotFoundException(detail="Product not found")
    return product


catalog_handlers.extend([get_product, update_product])
