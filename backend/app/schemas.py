from __future__ import annotations

import msgspec


class UserOut(msgspec.Struct):
    id: int
    email: str
    household_id: int
    ui_language: str
    item_language: str


class SignupPayload(msgspec.Struct):
    email: str
    password: str
    invite_code: str


class LoginPayload(msgspec.Struct):
    email: str
    password: str


class HealthOut(msgspec.Struct):
    status: str


class ListItemIn(msgspec.Struct):
    """Add an item: exactly one of product_id or text."""

    product_id: int | None = None
    text: str | None = None
    quantity: float | None = None
    unit: str | None = None
    note: str | None = None
    url: str | None = None
    list_id: int | None = None  # the first list when omitted


class ListItemPatch(msgspec.Struct):
    """Only the fields sent change; null (or an empty note or link) clears one."""

    quantity: float | None | msgspec.UnsetType = msgspec.UNSET
    unit: str | None | msgspec.UnsetType = msgspec.UNSET
    note: str | None | msgspec.UnsetType = msgspec.UNSET
    url: str | None | msgspec.UnsetType = msgspec.UNSET
    list_id: int | msgspec.UnsetType = msgspec.UNSET


class ListItemOut(msgspec.Struct):
    id: int
    product_id: int
    list_id: int
    name: str
    name_language: str
    name_is_fallback: bool
    quantity: float | None
    unit: str | None
    note: str | None
    url: str | None
    status: str
    added_by_id: int
    photo_url: str | None
    added_at: str
    checked_at: str | None = None


class ShoppingListIn(msgspec.Struct):
    name: str


class ShoppingListPatch(msgspec.Struct):
    name: str | None = None
    store_id: int | None = None
    archived: bool | None = None


class ShoppingListOut(msgspec.Struct):
    id: int
    name: str
    store_id: int | None
    open_items: int


class ListOut(msgspec.Struct):
    list_id: int
    store_id: int
    groups: list[ListGroupOut]


class SectionIn(msgspec.Struct):
    name_ru: str | None = None
    name_de: str | None = None
    name_en: str | None = None


class SectionOut(msgspec.Struct):
    id: int
    name: str
    name_language: str
    names_ru: str | None
    names_de: str | None
    names_en: str | None
    is_other: bool


class SectionRuleIn(msgspec.Struct):
    pattern: str
    section_id: int
    priority: int = 0


class SectionRuleOut(msgspec.Struct):
    id: int
    pattern: str
    section_id: int
    priority: int


class ProductPatchIn(msgspec.Struct):
    name_ru: str | None = None
    name_de: str | None = None
    name_en: str | None = None
    section_id: int | None = None
    aliases_add: list[str] = []
    aliases_remove: list[str] = []


class ProductMergeIn(msgspec.Struct):
    into_id: int


class ListGroupOut(msgspec.Struct):
    section_id: int
    name: str
    name_language: str
    items: list[ListItemOut]


class ShoppingTripOut(msgspec.Struct):
    id: int
    store_id: int
    started_at: str
    started_via: str
    last_check_off_at: str | None
    finished_at: str | None
    closed_by: str | None


class MeIn(msgspec.Struct):
    ui_language: str | None = None
    item_language: str | None = None


class HouseholdIn(msgspec.Struct):
    trip_idle_hours: int | None = None


class MemberOut(msgspec.Struct):
    id: int
    is_you: bool


class HouseholdOut(msgspec.Struct):
    trip_idle_hours: int
    members: list[MemberOut]


class StoreIn(msgspec.Struct):
    name: str


class StorePatch(msgspec.Struct):
    name: str | None = None
    is_default: bool = False


class StoreOut(msgspec.Struct):
    id: int
    name: str
    is_default: bool


class StoreSectionsIn(msgspec.Struct):
    section_ids: list[int]
