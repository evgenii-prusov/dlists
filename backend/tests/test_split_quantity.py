from __future__ import annotations

import pytest

from app.catalog import split_quantity


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Яйца 10шт", ("Яйца", 10.0, "pcs")),
        ("Яйца 1", ("Яйца", 1.0, None)),
        ("Мука 1,5 кг", ("Мука", 1.5, "kg")),
        ("2 шт молоко", ("молоко", 2.0, "pcs")),
        ("10 Eier", ("Eier", 10.0, None)),
        ("Wasser 1.5l", ("Wasser", 1.5, "l")),
        ("Äpfel 6 Stk.", ("Äpfel", 6.0, "pcs")),
        ("Молоко 3,5%", ("Молоко 3,5%", None, None)),
        ("Vitamin B12", ("Vitamin B12", None, None)),
        ("7up", ("7up", None, None)),
        ("Cola 0", ("Cola 0", None, None)),
        ("Milch", ("Milch", None, None)),
    ],
)
def test_split_quantity(text: str, expected: tuple) -> None:
    assert split_quantity(text) == expected
