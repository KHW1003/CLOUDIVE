"""LLM 이 쓴 글의 숫자 확인 (RQ-AI-03). DB 와 LLM 을 쓰지 않는 계산만 둔다."""

import re
from collections.abc import Collection, Iterator
from decimal import Decimal

# vm-standard-4, 2026-11-20 처럼 글자나 이음표가 섞인 이름과 날짜
NAME = re.compile(r"[A-Za-z0-9]+(?:[-_./:][A-Za-z0-9]+)*", re.ASCII)
# "12만"은 12가 아니다. "12만큼"은 12다
NUMBER = re.compile(r"(\d+(?:,\d{3})*(?:\.\d+)?)(\s?(?:만(?!큼)|억|조|천|백))?")


def find_unknown_numbers(
    output: object, prompt: str, allowed_numbers: Collection[Decimal]
) -> list[str]:
    """답에 있는 숫자 가운데 allowed_numbers 에 없는 것. 부호는 보지 않는다.

    이름과 날짜는 보낸 글에 똑같이 있을 때만 숫자로 세지 않는다.
    shortcut: "두 배"처럼 한글로 쓴 수는 찾지 못한다. 프롬프트에서 숫자로만 쓰게 한다.
    """
    allowed = {abs(number) for number in allowed_numbers}
    sent = {name for name in NAME.findall(prompt) if not _is_number(name)}
    unknown = []
    for text in _texts(output):
        rest = NAME.sub(lambda found: " " if found[0] in sent else found[0], text)
        for number, unit in NUMBER.findall(rest):
            if unit or Decimal(number.replace(",", "")) not in allowed:
                unknown.append(number + unit)
    return unknown


def _is_number(name: str) -> bool:
    return re.fullmatch(r"\d+(?:\.\d+)?", name) is not None


def _texts(value: object) -> Iterator[str]:
    if isinstance(value, dict):
        for item in value.values():
            yield from _texts(item)
    elif isinstance(value, list):
        for item in value:
            yield from _texts(item)
    elif value is not None and not isinstance(value, bool):
        yield str(value)
