"""글에 쓴 숫자가 계산한 값에 있는지 본다 (RQ-AI-03). 사람이 쓴 글은 막지 않고 알려만 준다."""

import re
from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal

NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
STEPS = (Decimal(1), Decimal("0.1"), Decimal("0.01"))


def find_unknown(texts: Iterable[str | None], known: Iterable[Decimal | int | None]) -> list[str]:
    """known 에 없는 숫자를 글에 나온 순서로 돌려준다. 반올림해서 쓴 것은 봐준다."""
    values = {
        abs(Decimal(value)).quantize(step, ROUND_HALF_UP)
        for value in known
        if value is not None
        for step in STEPS
    }
    found = [word.rstrip(",") for text in texts if text for word in NUMBER.findall(text)]
    return [word for word in dict.fromkeys(found) if Decimal(word.replace(",", "")) not in values]
