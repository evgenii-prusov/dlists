from __future__ import annotations

import pytest
from litestar.testing import AsyncTestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import ProductPhoto

pytestmark = pytest.mark.anyio

JPEG = b"\xff\xd8\xff\xe0" + b"fake jpeg body" * 10
OTHER_JPEG = b"\xff\xd8\xff\xe1" + b"another picture" * 10
PNG = b"\x89PNG\r\n\x1a\n" + b"png body"


@pytest.fixture(autouse=True)
def photo_dir(monkeypatch: pytest.MonkeyPatch, tmp_path):
    folder = tmp_path / "photos"
    monkeypatch.setenv("DLISTS_PHOTO_DIR", str(folder))
    return folder


async def _product_id(client: AsyncTestClient, text: str = "Масло") -> int:
    return (await client.post("/api/list/items", json={"text": text})).json()["product_id"]


async def _put(client: AsyncTestClient, product_id: int, body: bytes):
    return await client.put(
        f"/api/products/{product_id}/photo", content=body, headers={"Content-Type": "image/jpeg"}
    )


async def test_a_photo_is_shown_on_the_product_page_and_the_list(client: AsyncTestClient, photo_dir) -> None:
    product_id = await _product_id(client)
    resp = await _put(client, product_id, JPEG)
    assert resp.status_code == 200
    url = resp.json()["photo_url"]
    assert url.startswith("/api/photos/") and url.endswith(".jpg")

    assert (await client.get(f"/api/products/{product_id}")).json()["photo_url"] == url
    items = [i for g in (await client.get("/api/list")).json()["groups"] for i in g["items"]]
    assert items[0]["photo_url"] == url

    served = await client.get(url)
    assert served.status_code == 200
    assert served.content == JPEG
    assert served.headers["content-type"].startswith("image/jpeg")
    assert "immutable" in served.headers["cache-control"]
    assert len(list(photo_dir.iterdir())) == 1


async def test_a_product_without_a_photo_has_no_url(client: AsyncTestClient) -> None:
    product_id = await _product_id(client)
    assert (await client.get(f"/api/products/{product_id}")).json()["photo_url"] is None


async def test_a_new_photo_replaces_the_old_one_and_both_are_kept(
    client: AsyncTestClient, db: async_sessionmaker, photo_dir
) -> None:
    product_id = await _product_id(client)
    first = (await _put(client, product_id, JPEG)).json()["photo_url"]
    second = (await _put(client, product_id, PNG)).json()["photo_url"]
    assert second != first and second.endswith(".png")
    assert (await client.get(f"/api/products/{product_id}")).json()["photo_url"] == second
    assert len(list(photo_dir.iterdir())) == 2
    async with db() as session:
        rows = (await session.execute(select(ProductPhoto).order_by(ProductPhoto.id))).scalars().all()
    assert [r.removed_at is not None for r in rows] == [True, False]


async def test_removing_a_photo_keeps_its_file_and_record(
    client: AsyncTestClient, db: async_sessionmaker, photo_dir
) -> None:
    product_id = await _product_id(client)
    await _put(client, product_id, JPEG)
    assert (await client.delete(f"/api/products/{product_id}/photo")).status_code == 204
    assert (await client.get(f"/api/products/{product_id}")).json()["photo_url"] is None
    assert len(list(photo_dir.iterdir())) == 1
    async with db() as session:
        row = (await session.execute(select(ProductPhoto))).scalar_one()
    assert row.removed_at is not None


async def test_uploading_the_same_picture_twice_changes_nothing(
    client: AsyncTestClient, db: async_sessionmaker
) -> None:
    product_id = await _product_id(client)
    await _put(client, product_id, JPEG)
    await _put(client, product_id, JPEG)
    async with db() as session:
        assert len((await session.execute(select(ProductPhoto))).scalars().all()) == 1


async def test_only_images_are_accepted(client: AsyncTestClient) -> None:
    product_id = await _product_id(client)
    assert (await _put(client, product_id, b"<html>not a picture</html>")).status_code == 415
    assert (await _put(client, product_id, b"")).status_code == 400


async def test_a_photo_over_5_mb_is_refused(client: AsyncTestClient) -> None:
    product_id = await _product_id(client)
    resp = await _put(client, product_id, b"\xff\xd8\xff" + b"0" * (5 * 1024 * 1024))
    assert resp.status_code == 413


async def test_photos_need_a_session_and_a_known_file(
    anon_client: AsyncTestClient, client: AsyncTestClient
) -> None:
    product_id = await _product_id(client)
    url = (await _put(client, product_id, JPEG)).json()["photo_url"]
    assert (await anon_client.get(url)).status_code == 401
    assert (await anon_client.put(f"/api/products/{product_id}/photo", content=JPEG)).status_code == 401
    assert (await client.get("/api/photos/" + "0" * 64 + ".jpg")).status_code == 404
    assert (await client.get("/api/photos/../dlists.sqlite")).status_code == 404
    assert (await _put(client, 99999, JPEG)).status_code == 404


async def test_merging_keeps_the_targets_photo_or_takes_the_duplicates(client: AsyncTestClient) -> None:
    butter = await _product_id(client, "Масло")
    twin = await _product_id(client, "Butter")
    url = (await _put(client, twin, JPEG)).json()["photo_url"]
    merged = (await client.post(f"/api/products/{twin}/merge", json={"into_id": butter})).json()
    assert merged["photo_url"] == url

    soap = await _product_id(client, "Мыло")
    soap_url = (await _put(client, soap, PNG)).json()["photo_url"]
    other = await _product_id(client, "Seife")
    await _put(client, other, OTHER_JPEG)
    merged = (await client.post(f"/api/products/{other}/merge", json={"into_id": soap})).json()
    assert merged["photo_url"] == soap_url
