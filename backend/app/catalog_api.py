"""GET /api/catalog: every product with its names, aliases and purchase counts, for autocomplete (R18).

The client searches this list itself, so suggestions appear at once. The response
carries an ETag: the client sends If-None-Match and gets 304 when nothing changed.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any

from litestar import Request, Response, get
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Product, ProductAlias, Purchase, User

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
