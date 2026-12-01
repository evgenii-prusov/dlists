from __future__ import annotations

import msgspec


class UserOut(msgspec.Struct):
    id: int
    email: str
    household_id: int


class SignupPayload(msgspec.Struct):
    email: str
    password: str
    invite_code: str


class LoginPayload(msgspec.Struct):
    email: str
    password: str


class HealthOut(msgspec.Struct):
    status: str
