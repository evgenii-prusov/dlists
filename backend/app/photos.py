"""Product photos (R13b): one current photo per product, to tell which soap or butter to buy.

The phone shrinks the picture before upload (about 1600 px, JPEG), so the server
only checks the type and size and stores the bytes as they came. Files live in a
folder next to the database (the `dlists-data` volume in prod), named by their
SHA-256, so the same picture is stored once and a file never changes: the browser
may cache it for good. Nothing is deleted: a replaced or removed photo keeps its
file and its row in `product_photos`.
"""

from __future__ import annotations

import hashlib
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from litestar import Request, Response, delete, get, put
from litestar.exceptions import ClientException, NotFoundException
from litestar.response import File
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from . import db
from .models import Product, ProductPhoto, User

MAX_PHOTO_BYTES = 5 * 1024 * 1024
# The first bytes of each accepted format, and the extension its file gets.
_FORMATS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
_FILE_RE = re.compile(r"^[0-9a-f]{64}\.(jpg|png|webp)$")
_CACHE = "private, max-age=31536000, immutable"


def photo_dir() -> Path:
    """Read at call time, so tests can point it at a temp folder."""
    override = os.environ.get("DLISTS_PHOTO_DIR")
    return Path(override) if override else db.DB_PATH.parent / "photos"


def photo_url(file: str | None) -> str | None:
    return f"/api/photos/{file}" if file else None


def sniff(data: bytes) -> str | None:
    """The image type from the file's first bytes; never trust the client's Content-Type."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


async def _own_product(session: AsyncSession, user: User, product_id: int) -> Product:
    product = await session.get(Product, product_id)
    if product is None or product.household_id != user.household_id or product.deleted_at is not None:
        raise NotFoundException(detail="Product not found")
    return product


async def _retire_current(session: AsyncSession, product: Product, user: User) -> None:
    await session.execute(
        update(ProductPhoto)
        .where(ProductPhoto.product_id == product.id, ProductPhoto.removed_at.is_(None))
        .values(removed_at=datetime.now(UTC), removed_by_id=user.id)
    )


@put("/api/products/{product_id:int}/photo", request_max_body_size=MAX_PHOTO_BYTES + 1)
async def put_photo(product_id: int, request: Request, session: AsyncSession, user: User) -> dict[str, Any]:
    """Set the product's photo. The body is the image itself (JPEG, PNG or WebP, at most 5 MB)."""
    product = await _own_product(session, user, product_id)
    data = await request.body()
    if not data:
        raise ClientException(detail="Send the image as the request body")
    if len(data) > MAX_PHOTO_BYTES:
        raise ClientException(detail="The photo is larger than 5 MB", status_code=413)
    content_type = sniff(data)
    if content_type is None:
        raise ClientException(detail="Send a JPEG, PNG or WebP image", status_code=415)

    file = f"{hashlib.sha256(data).hexdigest()}.{_FORMATS[content_type]}"
    folder = photo_dir()
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / file
    if not path.exists():
        # Write then rename, so a half-written file is never served under its final name.
        tmp = path.with_suffix(path.suffix + ".part")
        tmp.write_bytes(data)
        tmp.replace(path)

    if product.photo != file:
        await _retire_current(session, product, user)
        session.add(
            ProductPhoto(
                household_id=user.household_id,
                product_id=product.id,
                file=file,
                content_type=content_type,
                size_bytes=len(data),
                uploaded_by_id=user.id,
            )
        )
        product.photo = file
    await session.commit()
    return {"photo_url": photo_url(product.photo)}


@delete("/api/products/{product_id:int}/photo", status_code=204)
async def delete_photo(product_id: int, session: AsyncSession, user: User) -> None:
    """Take the photo off the product. Its file and record stay."""
    product = await _own_product(session, user, product_id)
    await _retire_current(session, product, user)
    product.photo = None
    await session.commit()


@get("/api/photos/{file:str}")
async def get_photo(file: str, session: AsyncSession, user: User) -> Response[Any]:
    """Serve a photo of this household. Its name is its hash, so it can be cached for good."""
    if not _FILE_RE.match(file):
        raise NotFoundException(detail="Photo not found")
    known = await session.scalar(
        select(ProductPhoto.id)
        .where(ProductPhoto.household_id == user.household_id, ProductPhoto.file == file)
        .limit(1)
    )
    path = photo_dir() / file
    if known is None or not path.is_file():
        raise NotFoundException(detail="Photo not found")
    content_type = next(t for t, ext in _FORMATS.items() if file.endswith("." + ext))
    return File(
        path=path,
        media_type=content_type,
        content_disposition_type="inline",
        headers={"Cache-Control": _CACHE},
    )


photo_handlers = [put_photo, delete_photo, get_photo]
