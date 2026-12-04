from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from litestar import Litestar, Request, Response, get
from litestar.config.cors import CORSConfig
from litestar.exceptions import NotFoundException
from litestar.static_files import create_static_files_router
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from . import db
from .auth import auth_router, session_auth, session_store
from .caching import cache_headers
from .catalog_api import catalog_handlers
from .lists import add_item, get_list, list_handlers, remove_item, update_item
from .models import Base, User
from .photos import photo_handlers
from .schemas import HealthOut
from .sections import section_handlers
from .settings import settings_handlers
from .stores import stores_handlers
from .trips import trip_handlers, trip_janitor


@asynccontextmanager
async def lifespan(app: Litestar) -> AsyncGenerator[None]:
    # Prod schema comes from `alembic upgrade head` (run before the app starts,
    # see the Docker entrypoint); create_all is only for tests, which opt in
    # via this flag since they have no migration step of their own.
    if os.environ.get("DLISTS_AUTO_CREATE_SCHEMA") == "1":
        async with db.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    # Idle shopping trips close on their own (R26). Tests switch this off and call the logic directly.
    janitor = None
    if os.environ.get("DLISTS_TRIP_JANITOR", "1") == "1":
        janitor = asyncio.create_task(trip_janitor(db.session_factory))
    yield
    if janitor is not None:
        janitor.cancel()
    await db.engine.dispose()


def provide_user(request: Request[User, Any, Any]) -> User:
    return request.user


@get("/api/health", exclude_from_auth=True)
async def health(session: AsyncSession) -> Response[HealthOut]:
    """Deploy check: the app is up and can reach its database."""
    try:
        await session.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return Response(HealthOut(status="db_unavailable"), status_code=503)
    return Response(HealthOut(status="ok"), status_code=200)


FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"


def create_app(frontend_dist: Path = FRONTEND_DIST) -> Litestar:
    def not_found_handler(request: Request, exc: NotFoundException) -> Response:
        """Serve the SPA entry point for client-side routes."""
        index = frontend_dist / "index.html"
        # A missing /assets file (an old page asking for a replaced bundle) is a real 404, not the app shell.
        if not request.url.path.startswith(("/api", "/assets/")) and index.is_file():
            return Response(content=index.read_bytes(), media_type="text/html")
        return Response(
            content={"status_code": 404, "detail": exc.detail},
            media_type="application/json",
            status_code=404,
        )

    route_handlers: list = [
        auth_router,
        health,
        get_list,
        add_item,
        update_item,
        remove_item,
        *list_handlers,
        *section_handlers,
        *trip_handlers,
        *settings_handlers,
        *catalog_handlers,
        *stores_handlers,
        *photo_handlers,
    ]
    if frontend_dist.is_dir():
        # The SPA shell and its assets load before anyone logs in. Unmatched paths
        # (SPA routes) also land here and fall through to not_found_handler.
        route_handlers.append(
            create_static_files_router(
                path="/", directories=[frontend_dist], html_mode=True, opt={"exclude_from_auth": True}
            )
        )

    return Litestar(
        route_handlers=route_handlers,
        dependencies={"session": db.provide_session, "user": provide_user},
        lifespan=[lifespan],
        on_app_init=[session_auth.on_app_init],
        stores={"sessions": session_store()},
        cors_config=CORSConfig(allow_origins=["http://localhost:5173"]),
        exception_handlers={NotFoundException: not_found_handler},
        middleware=[cache_headers],
    )


app = create_app()
