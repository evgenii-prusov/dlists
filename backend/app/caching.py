"""Cache headers for the built frontend, so a Home Screen app picks up a deploy.

Without them Safari caches index.html by heuristic and the Home Screen app keeps
showing the old UI. index.html (and every non-asset path) must be revalidated on
each load; files under /assets carry a content hash in their name, so they never change.
"""

from __future__ import annotations

from litestar.types import ASGIApp, Message, Receive, Scope, Send

ASSETS = "public, max-age=31536000, immutable"
REVALIDATE = "no-cache"


def cache_headers(app: ASGIApp) -> ASGIApp:
    async def middleware(scope: Scope, receive: Receive, send: Send) -> None:
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if not path or path.startswith("/api"):
            await app(scope, receive, send)
            return
        value = ASSETS if path.startswith("/assets/") else REVALIDATE

        async def send_with_header(message: Message) -> None:
            if message["type"] == "http.response.start" and message.get("status", 200) < 400:
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"cache-control"]
                headers.append((b"cache-control", value.encode()))
                message = {**message, "headers": headers}
            await send(message)

        await app(scope, receive, send_with_header)

    return middleware
