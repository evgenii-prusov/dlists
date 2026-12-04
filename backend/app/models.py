from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, String, UniqueConstraint, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator


class Base(DeclarativeBase):
    pass


def _now() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """A moment in UTC. SQLite keeps no zone, so times are stored as naive UTC and read back as aware UTC.

    Without this, a time read from the database went to the browser with no offset
    and was shown an hour early in Bavaria (it was taken as local time).
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect) -> datetime | None:
        if value is not None and value.tzinfo is not None:
            value = value.astimezone(UTC).replace(tzinfo=None)
        return value

    def process_result_value(self, value: datetime | None, dialect) -> datetime | None:
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value


# Languages for product names, section names and interface/item languages (R10-R12).
LANGUAGES = ("ru", "de", "en")
# Quantity units, stored as codes and shown in the item language (R11).
UNITS = ("pcs", "kg", "g", "l")


class Household(Base):
    """The shared space. Exactly one exists; every user belongs to it."""

    __tablename__ = "households"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    # Idle time after which an open shopping trip closes by itself (R26, 1-3 hours).
    trip_idle_hours: Mapped[int] = mapped_column(Integer, default=2, server_default="2")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True)  # stored lowercased
    password_hash: Mapped[str] = mapped_column(String(255))
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    # Interface and item languages are chosen separately per user (R10, R11).
    ui_language: Mapped[str] = mapped_column(String(2), default="en", server_default="en")
    item_language: Mapped[str] = mapped_column(String(2), default="ru", server_default="ru")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)


class Store(Base):
    __tablename__ = "stores"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)


class Section(Base):
    """A shelf group such as «Молочка и яйца», shared by all stores (R14).

    Each name may be missing; the API requires at least one. `is_other` marks
    «Другое», which always comes last in shopping order.
    """

    __tablename__ = "sections"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name_ru: Mapped[str | None] = mapped_column(String(100))
    name_de: Mapped[str | None] = mapped_column(String(100))
    name_en: Mapped[str | None] = mapped_column(String(100))
    is_other: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")


class StoreSection(Base):
    """Walking order of sections in one store (R14)."""

    __tablename__ = "store_sections"
    __table_args__ = (UniqueConstraint("store_id", "section_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id"), index=True)
    section_id: Mapped[int] = mapped_column(ForeignKey("sections.id"))
    position: Mapped[int] = mapped_column(Integer)


class Product(Base):
    """One real-world product with a display name per language (R12)."""

    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name_ru: Mapped[str | None] = mapped_column(String(200))
    name_de: Mapped[str | None] = mapped_column(String(200))
    name_en: Mapped[str | None] = mapped_column(String(200))
    first_language: Mapped[str] = mapped_column(String(2))
    # Set by us, by a keyword rule, or left empty for «Другое» (R15, R16).
    section_id: Mapped[int | None] = mapped_column(ForeignKey("sections.id"))
    default_unit: Mapped[str | None] = mapped_column(String(8))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    # Deleted by hand (a typo, a test entry): hidden from the catalog and suggestions,
    # but the row stays so old items and purchases keep their names.
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    # The current photo's file name in the photo folder (R13b); None when there is none.
    photo: Mapped[str | None] = mapped_column(String(80))


class ProductPhoto(Base):
    """Every photo ever uploaded for a product (R13b). Files are never deleted.

    `removed_at` is set when a newer photo replaces this one or it is removed by hand;
    the product's current photo is the one in `Product.photo`.
    """

    __tablename__ = "product_photos"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    file: Mapped[str] = mapped_column(String(80), index=True)
    content_type: Mapped[str] = mapped_column(String(32))
    size_bytes: Mapped[int] = mapped_column(Integer)
    uploaded_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    uploaded_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    removed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class ProductAlias(Base):
    """Another name that resolves to a product (R13).

    Unique per household on the normalized text, so one name maps to one product.
    """

    __tablename__ = "product_aliases"
    __table_args__ = (UniqueConstraint("household_id", "normalized"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    text: Mapped[str] = mapped_column(String(200))
    normalized: Mapped[str] = mapped_column(String(200))
    language: Mapped[str | None] = mapped_column(String(2))


class SectionRule(Base):
    """Keyword rule used when a product has no section yet (R15)."""

    __tablename__ = "section_rules"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    pattern: Mapped[str] = mapped_column(String(100))  # e.g. "молок*", "kefir"
    section_id: Mapped[int] = mapped_column(ForeignKey("sections.id"))
    priority: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class ShoppingTrip(Base):
    """One visit to one store (R25, R26). Groups the check-offs of that visit."""

    __tablename__ = "shopping_trips"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id"), index=True)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    started_via: Mapped[str] = mapped_column(String(16))  # "button" or "check_off"
    last_check_off_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    closed_by: Mapped[str | None] = mapped_column(String(8))  # "user" or "auto"


class ShoppingList(Base):
    """A named list (groceries, online…). Archived, never deleted (R17)."""

    __tablename__ = "shopping_lists"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # The store this list was last shopped in; the shopping view preselects it (R23).
    store_id: Mapped[int | None] = mapped_column(ForeignKey("stores.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    archived_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class ListItem(Base):
    """An entry on the shared list. Never hard-deleted; timestamps are kept (R20, R29)."""

    __tablename__ = "list_items"
    __table_args__ = (
        # R19: at most one open item per product on each list, enforced by the database.
        Index(
            "uq_list_items_one_open_per_product",
            "list_id",
            "product_id",
            unique=True,
            sqlite_where=text("status = 'open'"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    list_id: Mapped[int] = mapped_column(ForeignKey("shopping_lists.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    quantity: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(8))
    note: Mapped[str | None] = mapped_column(String(200))
    # A web page for the item (an Amazon offer). Only http(s); shown as a link icon, never in full.
    url: Mapped[str | None] = mapped_column(String(2000))
    # open -> checked (in the cart) -> bought (trip closed); open or checked -> removed.
    status: Mapped[str] = mapped_column(String(16), default="open", server_default="open")
    added_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    added_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    checked_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    checked_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    trip_id: Mapped[int | None] = mapped_column(ForeignKey("shopping_trips.id"), index=True)
    removed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class Purchase(Base):
    """One bought item, written when its trip closes (R27). History reads this."""

    __tablename__ = "purchases"

    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id"))
    trip_id: Mapped[int] = mapped_column(ForeignKey("shopping_trips.id"), index=True)
    list_item_id: Mapped[int] = mapped_column(ForeignKey("list_items.id"), unique=True)
    quantity: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(8))
    planned: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    purchased_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=_now)
    checked_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
