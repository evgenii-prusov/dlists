#!/usr/bin/env python3
"""One-off seed of the EDEKA sections, their walking order and keyword rules (dlists-23l.11).

Safe to run again: sections are found by their current or earlier Russian name,
and rules that already exist are skipped. Products in «Другое» or in a renamed
section are sorted again with the new rules.

Usage (prod): ssh -t oci 'cd ~/dlists && docker compose exec app python /app/scripts/seed_edeka.py'
"""

from __future__ import annotations

import asyncio
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from sqlalchemy import delete, select, update  # noqa: E402

from app import db  # noqa: E402
from app.catalog import normalize  # noqa: E402
from app.models import Household, Product, Section, SectionRule, StoreSection  # noqa: E402
from app.sections import ensure_default_store, pick_section  # noqa: E402


@dataclass
class Seed:
    ru: str
    de: str
    en: str
    rules: list[str]
    priority: int = 0


@dataclass
class Group:
    """One section on the shopping screen. Neighbouring shelves share one, to keep the list short."""

    ru: str
    de: str
    en: str
    parts: list[str]  # the shelves (Seed.ru) it holds, in walking order
    # Earlier Russian names: the first one found is renamed, any others are folded into it.
    was: list[str] = field(default_factory=list)


# The sections, in the order of the walk through EDEKA. «Другое» stays last on its own.
GROUPS: list[Group] = [
    Group(
        "Фрукты и овощи", "Obst und Gemüse", "Fruit and vegetables", ["Фрукты и овощи"], ["Овощи и фрукты"]
    ),
    Group(
        "Бакалея",
        "Trockenwaren",
        "Dry goods",
        ["Яйца", "Орехи и сухофрукты", "Чай, кофе и джемы", "Мука и сахар", "Крупы и макароны"],
        ["Орехи", "Чай, кофе, какао"],
    ),
    Group(
        "Мясо, рыба, колбасы",
        "Fleisch, Fisch, Wurst",
        "Meat, fish, sausages",
        ["Колбасы и сосиски", "Мясо и рыба", "Соусы"],
    ),
    Group("Бытовая химия", "Drogerie und Haushalt", "Household and toiletries", ["Бытовая химия"]),
    Group(
        "Молочка и заморозка",
        "Milchprodukte und Tiefkühl",
        "Dairy and frozen",
        ["Молочка и сыры", "Заморозка"],
        ["Молочка и яйца"],
    ),
    Group(
        "Консервы, сладости, снеки",
        "Konserven, Süßes, Snacks",
        "Canned food, sweets, snacks",
        ["Консервы", "Сладости", "Снеки"],
    ),
    # Not placed in the walk yet; kept before «Другое» until its place is known.
    Group("Хлеб", "Brot", "Bread", ["Хлеб"]),
]

# Shelves: keyword rules, each sent to the section of its group. Walking order inside a group.
EDEKA: list[Seed] = [
    Seed(
        "Фрукты и овощи",
        "Obst und Gemüse",
        "Fruit and vegetables",
        "яблок* банан* апельсин* мандарин* лимон* лайм* груш* виноград* киви* персик* слив* ягод* клубник* "
        "малин* черник* огур* помидор* томат* картоф* картош* морков* лук чеснок* капуст* брокколи* перец* "
        "перц* кабач* баклажан* салат* зелен* укроп* петрушк* кинз* авокадо* шампиньон* грибы свекл* редис* "
        "*apfel *äpfel banane* orange* zitrone* birne* trauben* beere* erdbeer* *gurke *gurken tomate* "
        "kartoffel* möhre* karotte* zwiebel* knoblauch* salat paprika* zucchini* pilze* "
        "apple* banana* lemon* tomato* potato* carrot* onion* cucumber* garlic* berries".split(),
    ),
    Seed("Яйца", "Eier", "Eggs", "яйц* яичк* eier ei eggs egg".split()),
    Seed(
        "Орехи и сухофрукты",
        "Nüsse und Trockenobst",
        "Nuts and dried fruit",
        "орех* миндал* фундук* кешью* арахис* фисташ* изюм* курага* чернослив* финик* сухофрукт* семечк* "
        "*nüsse *nuss mandel* rosinen* datteln* trockenobst* nuts almond* raisin* dates".split(),
    ),
    Seed(
        "Чай, кофе и джемы",
        "Tee, Kaffee und Aufstriche",
        "Tea, coffee and spreads",
        "чай кофе* какао* варенье* джем* конфитюр* мед нутелл* tee *tee kaffee* *kaffee kakao* marmelade* "
        "konfitüre* honig* nutella* aufstrich* tea coffee* cocoa jam honey".split(),
    ),
    Seed(
        "Мука и сахар",
        "Mehl und Zucker",
        "Flour and sugar",
        "сахар* мука муки разрыхлител* дрожж* ванилин* крахмал* соль zucker* mehl backpulver* hefe* "
        "salz sugar flour yeast salt".split(),
    ),
    Seed(
        "Крупы и макароны",
        "Nudeln, Reis und Getreide",
        "Pasta, rice and grains",
        "круп* греч* рис овсян* каш* макарон* спагетти* паста пшен* булгур* кускус* киноа* хлопь* мюсли* "
        "nudeln* *nudeln spaghetti* reis haferflocken* müsli* couscous* pasta rice oat* cereal*".split(),
    ),
    Seed(
        "Колбасы и сосиски",
        "Wurst",
        "Sausages and cold cuts",
        "колбас* сосиск* сардельк* ветчин* салями* бекон* буженин* wurst* *wurst würstchen* schinken* "
        "salami* sausage* ham bacon".split(),
    ),
    Seed(
        "Мясо и рыба",
        "Fleisch und Fisch",
        "Meat and fish",
        "мяс* фарш* куриц* курин* куриные бедр* филе* индейк* свинин* говядин* стейк* рыб* лосос* семг* "
        "форел* треск* креветк* fleisch* *fleisch hähnchen* pute* lachs* fisch* *fisch garnelen* "
        "chicken* beef* pork* steak* fish* salmon* shrimp*".split(),
    ),
    Seed(
        "Соусы",
        "Soßen",
        "Sauces",
        "соус* кетчуп* майонез* песто* горчиц* *soße *sauce "
        "ketchup* mayo* pesto* senf* sauce* mustard*".split(),
        priority=10,  # «томатный соус» is a sauce, not a tomato
    ),
    Seed(
        "Бытовая химия",
        "Drogerie und Haushalt",
        "Household and toiletries",
        "туалетн* бумажн* полотенц* салфетк* мыл* шампун* гель* порошок* стирк* стирал* моющ* средств* "
        "губк* зубн* дезодорант* пакеты *papier küchenrolle* spülmittel* waschmittel* seife* shampoo* "
        "duschgel* zahnpasta* zahnbürste* toilet* soap* detergent* toothpaste* shampoo*".split(),
        priority=10,  # «зубная паста» is not pasta
    ),
    Seed(
        "Молочка и сыры",
        "Milchprodukte und Käse",
        "Dairy and cheese",
        "молок* кефир* йогурт* сыр сыры сырок* творог* сметан* сливк* сливочн* масло ряженк* моцарел* "
        "пармезан* milch* *milch joghurt* käse* *käse quark* sahne* butter* "
        "milk* yogurt* yoghurt* cheese* cream* mozzarella*".split(),
    ),
    Seed(
        "Заморозка",
        "Tiefkühl",
        "Frozen",
        "заморож* морожен* пицц* пельмен* вареник* tiefkühl* *tk pizza* eis frozen* ice cream".split(),
        priority=15,  # «замороженные креветки» go to the freezer, not to fish
    ),
    Seed(
        "Консервы",
        "Konserven",
        "Canned food",
        "консерв* горошек* кукуруз* маринован* лапш* доширак* тушенк* шпрот* сайр* тунец* оливк* маслин* "
        "dose* *dose konserve* mais* thunfisch* oliven* canned* tuna* corn* olives*".split(),
        priority=10,  # «рыба консервированная», «огурцы маринованные»
    ),
    Seed(
        "Сладости",
        "Süßwaren",
        "Sweets",
        "конфет* вафл* шоколад* мармелад* печенье пряник* зефир* халв* торт* пирожн* "
        "schokolade* *schokolade bonbon* keks* *kekse gummibärchen* waffel* "
        "chocolate* candy* cookie* sweets".split(),
    ),
    Seed(
        "Снеки",
        "Knabberzeug",
        "Snacks",
        "чипс* бретцел* брецел* крекер* сухарик* попкорн* snack* chips* brezel* *brezel cracker* popcorn* "
        "erdnussflips* salzstangen* pretzel* crisps*".split()
        + ["солен* орех*", "солён* орех*"],
        priority=20,  # «соленые орехи» are snacks, not nuts
    ),
    # Not in the walk yet; kept before «Другое» until its place is known.
    Seed(
        "Хлеб",
        "Brot",
        "Bread",
        "хлеб* батон* булк* булочк* багет* лаваш* brot* *brot brötchen* toast* baguette* bread* bun*".split(),
    ),
]
# More specific rules first: «шоколадная паста» is a spread, not sweets or pasta.
EXTRA_RULES = [("шоколадн* паст*", "Чай, кофе и джемы", 30), ("шоко* паст*", "Чай, кофе и джемы", 30)]


async def seed(household_id: int | None = None) -> dict[str, int]:
    stats = {
        "sections_created": 0,
        "sections_renamed": 0,
        "sections_folded": 0,
        "rules_added": 0,
        "products_sorted": 0,
    }
    async with db.session_factory() as session:
        query = select(Household).order_by(Household.id).limit(1)
        if household_id is not None:
            query = select(Household).where(Household.id == household_id)
        household = (await session.execute(query)).scalar_one()
        store = await ensure_default_store(session, household)

        sections = (
            (await session.execute(select(Section).where(Section.household_id == household.id)))
            .scalars()
            .all()
        )
        ordered: list[Section] = []
        gone: list[Section] = []
        resort: set[int] = set()  # sections whose meaning changed: their products are sorted again
        for group in GROUPS:
            names = [group.ru, *group.was]
            found = sorted(
                (s for s in sections if s.name_ru in names and not s.is_other),
                key=lambda s: (names.index(s.name_ru), s.id),
            )
            if not found:
                section = Section(household_id=household.id)
                session.add(section)
                stats["sections_created"] += 1
            else:
                section, folded = found[0], found[1:]
                if (section.name_ru, section.name_de, section.name_en) != (group.ru, group.de, group.en):
                    stats["sections_renamed"] += 1
                    resort.add(section.id)
                for old in folded:  # e.g. «Чай, кофе, какао» goes into «Бакалея»
                    await session.execute(
                        update(Product).where(Product.section_id == old.id).values(section_id=section.id)
                    )
                    await session.execute(
                        update(SectionRule)
                        .where(SectionRule.section_id == old.id)
                        .values(section_id=section.id)
                    )
                    await session.execute(delete(StoreSection).where(StoreSection.section_id == old.id))
                    await session.delete(old)
                    gone.append(old)
                    stats["sections_folded"] += 1
            section.name_ru, section.name_de, section.name_en = group.ru, group.de, group.en
            ordered.append(section)
        await session.flush()
        sections = [s for s in sections if s not in gone]

        other = next(s for s in sections if s.is_other)
        await session.execute(delete(StoreSection).where(StoreSection.store_id == store.id))
        for position, section in enumerate([*ordered, other]):
            session.add(StoreSection(store_id=store.id, section_id=section.id, position=position))
        # Sections the household made by hand keep a place before «Другое».
        extra = [s for s in sections if s not in ordered and s is not other]
        for offset, section in enumerate(extra):
            session.add(
                StoreSection(store_id=store.id, section_id=section.id, position=len(ordered) + offset)
            )
        if extra:
            await session.flush()
            other_row = (
                await session.execute(
                    select(StoreSection).where(
                        StoreSection.store_id == store.id, StoreSection.section_id == other.id
                    )
                )
            ).scalar_one()
            other_row.position = len(ordered) + len(extra)

        existing = {
            (normalize(r.pattern), r.section_id)
            for r in (
                await session.execute(select(SectionRule).where(SectionRule.household_id == household.id))
            ).scalars()
        }
        group_of = {
            part: section for group, section in zip(GROUPS, ordered, strict=True) for part in group.parts
        }
        wanted = [(p, group_of[i.ru], i.priority) for i in EDEKA for p in i.rules]
        wanted += [(p, group_of[ru], priority) for p, ru, priority in EXTRA_RULES]
        for pattern, section, priority in wanted:
            if (normalize(pattern), section.id) in existing:
                continue
            existing.add((normalize(pattern), section.id))
            session.add(
                SectionRule(
                    household_id=household.id, pattern=pattern, section_id=section.id, priority=priority
                )
            )
            stats["rules_added"] += 1
        await session.flush()

        # Products waiting in «Другое», or in a section that was renamed, get a section from the rules.
        resort.add(other.id)
        for product in (
            await session.execute(
                select(Product).where(
                    Product.household_id == household.id,
                    Product.section_id.in_(resort) | Product.section_id.is_(None),
                )
            )
        ).scalars():
            section = await pick_section(session, household, product)
            if section.id != product.section_id and not section.is_other:
                product.section_id = section.id
                stats["products_sorted"] += 1
        await session.commit()
    return stats


if __name__ == "__main__":
    print(asyncio.run(seed()))
