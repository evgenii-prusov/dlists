"""Product catalog helpers: matching text to products, and display names (R12, R13, R18).

Matching is exact on the normalized text for now. Prefix, typo and keyboard-layout
matching are client-side in the catalog bead (dlists-23l.3).
"""

from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import LANGUAGES, Product, ProductAlias

# Unit words as people type them, mapped to the stored unit codes (R11).
_UNIT_WORDS = {
    "pcs": "pcs",
    "pc": "pcs",
    "x": "pcs",
    "шт": "pcs",
    "штук": "pcs",
    "штуки": "pcs",
    "штука": "pcs",
    "stk": "pcs",
    "stück": "pcs",
    "stueck": "pcs",
    "kg": "kg",
    "кг": "kg",
    "g": "g",
    "gr": "g",
    "г": "g",
    "гр": "g",
    "l": "l",
    "л": "l",
}
_UNIT_RE = "|".join(sorted((re.escape(w) for w in _UNIT_WORDS), key=len, reverse=True))
_NUMBER = r"(\d{1,4}(?:[.,]\d{1,3})?)"
# "Яйца 10шт", "Мука 1,5 кг", "Eggs x2", "Яблоки 4": a quantity at the end of the text.
_TRAILING = re.compile(rf"^(?P<name>.*?\S)\s+(?:x\s*)?{_NUMBER}\s*(?P<unit>{_UNIT_RE})?\.?$", re.IGNORECASE)
# "2 шт молока", "10 Eier": a quantity at the start.
_LEADING = re.compile(rf"^{_NUMBER}\s*(?P<unit>{_UNIT_RE})?\.?\s+(?P<name>\S.*)$", re.IGNORECASE)

DEFAULT_STORE_NAME = "EDEKA"
_SPACES = re.compile(r"\s+")


def clean_text(text: str) -> str:
    """Trim and collapse spaces, keeping the letters as typed (names are shown as entered)."""
    return _SPACES.sub(" ", text.strip())


def normalize(text: str) -> str:
    """Lower case, ё → е, trimmed, runs of spaces collapsed (docs/design.md)."""
    return _SPACES.sub(" ", text.strip().lower().replace("ё", "е"))


def split_quantity(text: str) -> tuple[str, float | None, str | None]:
    """Split "Яйца 10шт" into ("Яйца", 10.0, "pcs"). Text without a quantity comes back unchanged.

    The quantity belongs on the list item, not in the product name, so "Яйца 4" and
    "Яйца 10" are the same product.
    """
    clean = clean_text(text)
    for pattern, number_group in ((_TRAILING, 2), (_LEADING, 1)):
        match = pattern.match(clean)
        if match:
            quantity = float(match.group(number_group).replace(",", "."))
            if quantity <= 0:
                return clean, None, None
            unit = match.group("unit")
            return match.group("name"), quantity, _UNIT_WORDS[unit.lower()] if unit else None
    return clean, None, None


def display_name(product: Product, item_language: str) -> tuple[str, str]:
    """The product's name in the viewer's item language.

    Returns (name, language). A missing name falls back to the language the
    product was first added in (R12), then to any other language that has a name.
    The returned language says which one was used.
    """
    own = getattr(product, f"name_{item_language}")
    if own:
        return own, item_language
    for language in (product.first_language, *LANGUAGES):
        name = getattr(product, f"name_{language}")
        if name:
            return name, language
    return "", item_language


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
    clean = clean_text(text)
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
