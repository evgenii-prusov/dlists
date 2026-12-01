"""Personal and household settings (R10, R11, R26): languages per user, trip idle time, members."""

from __future__ import annotations

from litestar import get, patch
from litestar.exceptions import ClientException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import LANGUAGES, Household, User
from .schemas import HouseholdIn, HouseholdOut, MeIn, MemberOut, UserOut

IDLE_HOURS_CHOICES = (1, 2, 3)  # R26: a household setting, 1 to 3 hours


def _user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        household_id=user.household_id,
        ui_language=user.ui_language,
        item_language=user.item_language,
    )


@patch("/api/me")
async def update_me(data: MeIn, session: AsyncSession, user: User) -> UserOut:
    """Interface language and item language, chosen separately (R10, R11)."""
    # The request's `user` belongs to the auth layer's session; change the row in this one.
    user = await session.get(User, user.id)
    if data.ui_language is not None:
        if data.ui_language not in LANGUAGES:
            raise ClientException(detail=f"ui_language must be one of {', '.join(LANGUAGES)}")
        user.ui_language = data.ui_language
    if data.item_language is not None:
        if data.item_language not in LANGUAGES:
            raise ClientException(detail=f"item_language must be one of {', '.join(LANGUAGES)}")
        user.item_language = data.item_language
    await session.commit()
    return _user_out(user)


@get("/api/household")
async def get_household(session: AsyncSession, user: User) -> HouseholdOut:
    household = await session.get(Household, user.household_id)
    members = (
        (await session.execute(select(User).where(User.household_id == household.id).order_by(User.id)))
        .scalars()
        .all()
    )
    return HouseholdOut(
        trip_idle_hours=household.trip_idle_hours,
        members=[MemberOut(id=m.id, is_you=m.id == user.id) for m in members],
    )


@patch("/api/household")
async def update_household(data: HouseholdIn, session: AsyncSession, user: User) -> HouseholdOut:
    household = await session.get(Household, user.household_id)
    if data.trip_idle_hours is not None:
        if data.trip_idle_hours not in IDLE_HOURS_CHOICES:
            raise ClientException(detail="trip_idle_hours must be 1, 2 or 3")
        household.trip_idle_hours = data.trip_idle_hours
    await session.commit()
    return await get_household.fn(session, user)  # type: ignore[attr-defined]


settings_handlers = [update_me, get_household, update_household]
