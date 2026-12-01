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


class ListItemPatch(msgspec.Struct):
    quantity: float | None = None
    unit: str | None = None
    note: str | None = None


class ListItemOut(msgspec.Struct):
    id: int
    product_id: int
    name: str
    name_language: str
    name_is_fallback: bool
    quantity: float | None
    unit: str | None
    note: str | None
    status: str
    added_by_id: int
    added_at: str


class ListOut(msgspec.Struct):
    items: list[ListItemOut]
