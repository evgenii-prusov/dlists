from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Base, Household, ListItem, Product, ProductAlias, ShoppingList, User


@pytest.fixture
def session(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'models.sqlite'}")

    @event.listens_for(engine, "connect")
    def _fk(dbapi_conn, _):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    with Session(engine) as s:
        household = Household(id=1, name="home")
        user = User(id=1, email="a@example.invalid", password_hash="x", household_id=1)
        product = Product(id=1, household_id=1, name_ru="Молоко", first_language="ru")
        lists = [
            ShoppingList(id=1, household_id=1, name="Groceries"),
            ShoppingList(id=2, household_id=1, name="Online"),
        ]
        s.add_all([household, user, product, *lists])
        s.commit()
        yield s
    engine.dispose()


def _item(status: str = "open", product_id: int = 1, user_id: int = 1, list_id: int = 1) -> ListItem:
    return ListItem(
        household_id=1,
        list_id=list_id,
        product_id=product_id,
        status=status,
        added_by_id=user_id,
        added_at=datetime.now(UTC),
    )


def test_one_open_item_per_product(session: Session) -> None:
    session.add(_item("open"))
    session.commit()
    session.add(_item("open"))
    with pytest.raises(IntegrityError):
        session.commit()


def test_the_same_product_can_be_open_on_two_lists(session: Session) -> None:
    session.add(_item("open", list_id=1))
    session.add(_item("open", list_id=2))
    session.commit()
    assert session.query(ListItem).count() == 2


def test_a_removed_item_does_not_block_a_new_open_one(session: Session) -> None:
    # History is kept: removed rows stay, and the product can be added again.
    session.add(_item("removed"))
    session.commit()
    session.add(_item("open"))
    session.commit()
    assert session.query(ListItem).count() == 2


def test_alias_is_unique_per_household(session: Session) -> None:
    session.add(ProductAlias(household_id=1, product_id=1, text="Milch", normalized="milch", language="de"))
    session.commit()
    session.add(ProductAlias(household_id=1, product_id=1, text="milch", normalized="milch", language="en"))
    with pytest.raises(IntegrityError):
        session.commit()


def test_product_names_may_be_missing_per_language(session: Session) -> None:
    session.add(Product(household_id=1, name_de="Milch", first_language="de"))
    session.commit()
    stored = session.query(Product).filter_by(name_de="Milch").one()
    assert stored.name_ru is None and stored.name_en is None
