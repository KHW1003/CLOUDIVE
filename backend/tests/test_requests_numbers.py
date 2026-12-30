from decimal import Decimal

from app.requests.numbers import find_unknown

KNOWN = [Decimal("1284.4"), Decimal("60.1"), 7, None]


def test_known_numbers_can_be_rounded() -> None:
    assert find_unknown(["1,284 가운데 1284.4, 60%와 60.1%, 7일"], KNOWN) == []


def test_unknown_numbers_in_order() -> None:
    assert find_unknown(["서버 41대, 1,300원", None, "41대 3.5"], KNOWN) == ["41", "1,300", "3.5"]
