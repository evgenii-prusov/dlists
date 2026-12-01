"""Sections, the walking order per store, keyword rules and how a product gets its section (R14-R16).

A product's section is chosen when it is created: its own saved section, else the
first keyword rule that matches, else «Другое». Moving it by hand overwrites it for good.
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass

from litestar import delete, get, patch, post
from litestar.exceptions import ClientException, NotFoundException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .catalog import DEFAULT_STORE_NAME, normalize
from .models import LANGUAGES, Household, Product, Section, SectionRule, Store, StoreSection, User
from .schemas import ProductPatchIn, SectionIn, SectionOut, SectionRuleIn, SectionRuleOut


@dataclass(frozen=True)
class DefaultSection:
    """A starting section for EDEKA. Names are editable in the app; the order is a starting point only."""

    ru: str
    de: str
    en: str
    is_other: bool = False


# Starting sections from docs/design.md. Q2 (the EDEKA walking order from the
# real Reminders list) replaces this order once it is known.
DEFAULT_SECTIONS: tuple[DefaultSection, ...] = (
    DefaultSection("Овощи и фрукты", "Obst und Gemüse", "Vegetables and fruit"),
    DefaultSection("Хлеб", "Brot", "Bread"),
    DefaultSection("Молочка и яйца", "Milchprodukte und Eier", "Dairy and eggs"),
    DefaultSection("Орехи", "Nüsse", "Nuts"),
    DefaultSection("Чай, кофе, какао", "Tee, Kaffee, Kakao", "Tea, coffee, cocoa"),
    DefaultSection("Другое", "Sonstiges", "Other", is_other=True),
)


def section_name(section: Section, language: str) -> tuple[str, str]:
    """The section's name in `language`, falling back to the first language that has one."""
    own = getattr(section, f"name_{language}")
    if own:
        return own, language
    for other in LANGUAGES:
        name = getattr(section, f"name_{other}")
        if name:
            return name, other
    return "", language


# The app runs as one process, so one lock is enough to stop two first requests
# from seeding the same household twice (duplicate store or sections).
_seed_lock = asyncio.Lock()


async def seed_default_sections(session: AsyncSession, household: Household, store: Store) -> None:
    """Make the household's starting sections and this store's order complete. Safe to run again.

    A household with no sections gets the whole starting set. Otherwise only a
    missing «Другое» is added (a section created by hand earlier must not leave
    products without a fallback). Sections not yet in this store's order are
    appended, with «Другое» kept last.
    """
    existing = (
        await session.execute(select(Section.id).where(Section.household_id == household.id).limit(1))
    ).first()
    has_other = (
        await session.execute(
            select(Section.id)
            .where(Section.household_id == household.id, Section.is_other.is_(True))
            .limit(1)
        )
    ).first()
    for default in DEFAULT_SECTIONS:
        if existing is not None and not (default.is_other and has_other is None):
            continue
        session.add(
            Section(
                household_id=household.id,
                name_ru=default.ru,
                name_de=default.de,
                name_en=default.en,
                is_other=default.is_other,
            )
        )
    await session.flush()

    sections = (
        (
            await session.execute(
                select(Section).where(Section.household_id == household.id).order_by(Section.id)
            )
        )
        .scalars()
        .all()
    )
    placed = set(
        (
            await session.execute(select(StoreSection.section_id).where(StoreSection.store_id == store.id))
        ).scalars()
    )
    missing = [s for s in sections if s.id not in placed]
    if not missing:
        return
    last = (
        await session.execute(
            select(StoreSection.position)
            .where(StoreSection.store_id == store.id)
            .order_by(StoreSection.position.desc())
            .limit(1)
        )
    ).scalar()
    position = (last + 1) if last is not None else 0
    # Ordinary sections first (in creation order), «Другое» last.
    for section in sorted(missing, key=lambda s: (s.is_other, s.id)):
        session.add(StoreSection(store_id=store.id, section_id=section.id, position=position))
        position += 1
    await session.flush()


async def ensure_default_store(session: AsyncSession, household: Household) -> Store:
    """The household's default store (EDEKA, R23), with its sections in order. Created on first use."""
    async with _seed_lock:
        store = (
            await session.execute(
                select(Store).where(Store.household_id == household.id, Store.is_default.is_(True)).limit(1)
            )
        ).scalar()
        if store is None:
            store = Store(household_id=household.id, name=DEFAULT_STORE_NAME, is_default=True)
            session.add(store)
            await session.flush()
        await seed_default_sections(session, household, store)
        await session.commit()
    return store


def _rule_regex(pattern: str) -> re.Pattern[str]:
    """`молок*` matches any word that starts with «молок»; `kefir` matches the whole word."""
    parts = [re.escape(part) for part in normalize(pattern).split("*")]
    body = r"\S*".join(parts)
    return re.compile(rf"(?:^|\s){body}(?:\s|$)")


async def pick_section(session: AsyncSession, household: Household, product: Product) -> Section:
    """Section for a product without one: keyword rules by priority, else «Другое» (R15)."""
    names = [normalize(n) for n in (product.name_ru, product.name_de, product.name_en) if n]
    rules = (
        (
            await session.execute(
                select(SectionRule)
                .where(SectionRule.household_id == household.id)
                .order_by(SectionRule.priority.desc(), SectionRule.id)
            )
        )
        .scalars()
        .all()
    )
    for rule in rules:
        regex = _rule_regex(rule.pattern)
        if any(regex.search(name) for name in names):
            return await session.get(Section, rule.section_id)  # type: ignore[return-value]
    other = (
        await session.execute(
            select(Section).where(Section.household_id == household.id, Section.is_other.is_(True)).limit(1)
        )
    ).scalar()
    if other is None:
        raise RuntimeError("household has no «Другое» section")
    return other


def _section_out(section: Section, language: str) -> SectionOut:
    name, name_language = section_name(section, language)
    return SectionOut(
        id=section.id,
        name=name,
        name_language=name_language,
        names_ru=section.name_ru,
        names_de=section.name_de,
        names_en=section.name_en,
        is_other=section.is_other,
    )


def _check_names(data: SectionIn) -> None:
    if not any((data.name_ru, data.name_de, data.name_en)):
        raise ClientException(detail="A section needs a name in at least one language")


async def _own_section(session: AsyncSession, household_id: int, section_id: int) -> Section:
    section = await session.get(Section, section_id)
    if section is None or section.household_id != household_id:
        raise NotFoundException(detail="Section not found")
    return section


@get("/api/sections")
async def list_sections(session: AsyncSession, user: User) -> list[SectionOut]:
    household = await session.get(Household, user.household_id)
    await ensure_default_store(session, household)  # seeds the starting sections on first use
    await session.commit()
    rows = (
        (
            await session.execute(
                select(Section).where(Section.household_id == user.household_id).order_by(Section.id)
            )
        )
        .scalars()
        .all()
    )
    return [_section_out(s, user.item_language) for s in rows]


@post("/api/sections", status_code=201)
async def create_section(data: SectionIn, session: AsyncSession, user: User) -> SectionOut:
    _check_names(data)
    section = Section(
        household_id=user.household_id,
        name_ru=data.name_ru,
        name_de=data.name_de,
        name_en=data.name_en,
        is_other=False,
    )
    session.add(section)
    await session.flush()
    # New sections go to the end of every store's order, before «Другое».
    stores = (
        (await session.execute(select(Store).where(Store.household_id == user.household_id))).scalars().all()
    )
    for store in stores:
        last = (
            await session.execute(
                select(StoreSection.position)
                .where(StoreSection.store_id == store.id)
                .order_by(StoreSection.position.desc())
                .limit(1)
            )
        ).scalar()
        session.add(StoreSection(store_id=store.id, section_id=section.id, position=(last or 0) + 1))
    await session.commit()
    return _section_out(section, user.item_language)


@patch("/api/sections/{section_id:int}")
async def update_section(section_id: int, data: SectionIn, session: AsyncSession, user: User) -> SectionOut:
    _check_names(data)
    section = await _own_section(session, user.household_id, section_id)
    section.name_ru = data.name_ru
    section.name_de = data.name_de
    section.name_en = data.name_en
    await session.commit()
    return _section_out(section, user.item_language)


@get("/api/section-rules")
async def list_rules(session: AsyncSession, user: User) -> list[SectionRuleOut]:
    rows = (
        (
            await session.execute(
                select(SectionRule)
                .where(SectionRule.household_id == user.household_id)
                .order_by(SectionRule.priority.desc(), SectionRule.id)
            )
        )
        .scalars()
        .all()
    )
    return [
        SectionRuleOut(id=r.id, pattern=r.pattern, section_id=r.section_id, priority=r.priority) for r in rows
    ]


@post("/api/section-rules", status_code=201)
async def create_rule(data: SectionRuleIn, session: AsyncSession, user: User) -> SectionRuleOut:
    if not normalize(data.pattern):
        raise ClientException(detail="Pattern must not be empty")
    await _own_section(session, user.household_id, data.section_id)
    rule = SectionRule(
        household_id=user.household_id,
        pattern=normalize(data.pattern),
        section_id=data.section_id,
        priority=data.priority,
    )
    session.add(rule)
    await session.commit()
    return SectionRuleOut(
        id=rule.id, pattern=rule.pattern, section_id=rule.section_id, priority=rule.priority
    )


@delete("/api/section-rules/{rule_id:int}", status_code=204)
async def delete_rule(rule_id: int, session: AsyncSession, user: User) -> None:
    """Rules are settings, not history, so a rule can be deleted."""
    rule = await session.get(SectionRule, rule_id)
    if rule is None or rule.household_id != user.household_id:
        raise NotFoundException(detail="Rule not found")
    await session.delete(rule)
    await session.commit()


@patch("/api/products/{product_id:int}")
async def update_product_section(
    product_id: int, data: ProductPatchIn, session: AsyncSession, user: User
) -> SectionOut:
    """Move a product to another section. This overwrites its section for good (R16)."""
    product = await session.get(Product, product_id)
    if product is None or product.household_id != user.household_id:
        raise NotFoundException(detail="Product not found")
    section = await _own_section(session, user.household_id, data.section_id)
    product.section_id = section.id
    await session.commit()
    return _section_out(section, user.item_language)


section_handlers = [
    list_sections,
    create_section,
    update_section,
    list_rules,
    create_rule,
    delete_rule,
    update_product_section,
]
