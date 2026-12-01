from __future__ import annotations

import os

import pytest
from conftest import DEFAULT_EMAIL, DEFAULT_PASSWORD, signup
from litestar.testing import AsyncTestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import Household

pytestmark = pytest.mark.anyio

INVITE = os.environ["DLISTS_INVITE_CODE"]


async def test_anonymous_api_request_gets_401(anon_client: AsyncTestClient) -> None:
    resp = await anon_client.get("/api/auth/me")
    assert resp.status_code == 401


async def test_signup_creates_account_and_logs_in(anon_client: AsyncTestClient) -> None:
    resp = await anon_client.post(
        "/api/auth/signup",
        json={"email": " Alice@Example.com ", "password": "password123", "invite_code": INVITE},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["email"] == "alice@example.com"
    assert isinstance(body["id"], int)

    me = await anon_client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json() == body


async def test_both_users_share_the_one_household(
    anon_client: AsyncTestClient, db: async_sessionmaker
) -> None:
    first = await signup(anon_client, "first@example.com")
    await anon_client.post("/api/auth/logout")
    second = await signup(anon_client, "second@example.com")

    assert first["household_id"] == second["household_id"]
    async with db() as session:
        households = (await session.execute(select(Household))).scalars().all()
    assert [h.id for h in households] == [first["household_id"]]


async def test_signup_rejects_wrong_invite_code(anon_client: AsyncTestClient) -> None:
    resp = await anon_client.post(
        "/api/auth/signup",
        json={"email": "x@y.com", "password": "password123", "invite_code": "wrong-code"},
    )
    assert resp.status_code == 403
    # No session was created.
    assert (await anon_client.get("/api/auth/me")).status_code == 401


async def test_signup_rejects_missing_invite_code_config(
    anon_client: AsyncTestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """With no invite code configured, nobody can sign up, not even with an empty code."""
    monkeypatch.delenv("DLISTS_INVITE_CODE")
    resp = await anon_client.post(
        "/api/auth/signup",
        json={"email": "x@y.com", "password": "password123", "invite_code": ""},
    )
    assert resp.status_code == 403


async def test_signup_rejects_duplicate_email_case_insensitive(
    anon_client: AsyncTestClient,
) -> None:
    first = await anon_client.post(
        "/api/auth/signup",
        json={"email": "foo@x.com", "password": "password123", "invite_code": INVITE},
    )
    assert first.status_code == 201
    second = await anon_client.post(
        "/api/auth/signup",
        json={"email": "FOO@X.COM", "password": "password456", "invite_code": INVITE},
    )
    assert second.status_code == 409


async def test_signup_rejects_short_password(anon_client: AsyncTestClient) -> None:
    resp = await anon_client.post(
        "/api/auth/signup",
        json={"email": "short@x.com", "password": "1234567", "invite_code": INVITE},
    )
    assert resp.status_code == 400


async def test_login_logout_roundtrip(client: AsyncTestClient) -> None:
    assert (await client.get("/api/auth/me")).status_code == 200

    assert (await client.post("/api/auth/logout")).status_code == 204
    assert (await client.get("/api/auth/me")).status_code == 401

    resp = await client.post("/api/auth/login", json={"email": DEFAULT_EMAIL, "password": DEFAULT_PASSWORD})
    assert resp.status_code == 200
    assert resp.json()["email"] == DEFAULT_EMAIL
    me = await client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == DEFAULT_EMAIL


async def test_login_failures_are_indistinguishable(client: AsyncTestClient) -> None:
    await client.post("/api/auth/logout")

    wrong_password = await client.post(
        "/api/auth/login", json={"email": DEFAULT_EMAIL, "password": "wrong-password"}
    )
    unknown_email = await client.post(
        "/api/auth/login", json={"email": "nobody@example.com", "password": DEFAULT_PASSWORD}
    )
    assert wrong_password.status_code == 401
    assert unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()
    # A failed login creates no session.
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_spa_routes_stay_public(anon_client: AsyncTestClient) -> None:
    # 404 (no built dist in test env) or 200 (dist present) — but never an auth rejection.
    resp = await anon_client.get("/list")
    assert resp.status_code != 401
