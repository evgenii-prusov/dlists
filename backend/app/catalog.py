"""Product catalog helpers: matching text to products, and display names (R12, R13, R18).

Matching is exact on the normalized text for now. Prefix, typo and keyboard-layout
matching are client-side in the catalog bead (dlists-23l.3).
"""

from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import LANGUAGES, Household, Product, ProductAlias, Store

DEFAULT_STORE_NAME = "EDEKA"
_SPACES = re.compile(r"\s+")


def normalize(text: str) -> str:
    """Lower case, ё → е, trimmed, runs of spaces collapsed (docs/design.md)."""
    return _SPACES.sub(" ", text.strip().lower().replace("ё", "е"))


def display_name(product: Product, item_language: str) -> tuple[str, str]:
    """The product's name in the viewer's item language.

    Returns (name, language). A missing name falls back to the language the
    product was first added in (R12); the returned language says which one was used.
    """
    own = getattr(product, f"name_{item_language}")
    if own:
        return own, item_language
    fallback_language = product.first_language
    return getattr(product, f"name_{fallback_language}") or "", fallback_language


async def ensure_default_store(session: AsyncSession, household: Household) -> Store:
    """The household's default store, created on first use (EDEKA, R23)."""
    store = (
        await session.execute(
            select(Store).where(Store.household_id == household.id, Store.is_default.is_(True)).limit(1)
        )
    ).scalar()
    if store is None:
        store = Store(household_id=household.id, name=DEFAULT_STORE_NAME, is_default=True)
        session.add(store)
        await session.flush()
    return store


async def find_product_by_text(session: AsyncSession, household_id: int, text: str) -> Product | None:
    alias = (
        await session.execute(
            select(ProductAlias).where(
                ProductAlias.household_id == household_id,
                ProductAlias.normalized == normalize(text),
            )
        )
    ).scalar()
    if alias is None:
        return None
    return await session.get(Product, alias.product_id)


async def create_product(session: AsyncSession, household_id: int, text: str, language: str) -> Product:
    """A new product named `text` in `language`, with that text as its first alias."""
    if language not in LANGUAGES:
        raise ValueError(f"unsupported language {language!r}")
    clean = _SPACES.sub(" ", text.strip())
    product = Product(household_id=household_id, first_language=language, **{f"name_{language}": clean})
    session.add(product)
    await session.flush()
    session.add(
        ProductAlias(
            household_id=household_id,
            product_id=product.id,
            text=clean,
            normalized=normalize(clean),
            language=language,
        )
    )
    await session.flush()
    return product
