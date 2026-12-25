"""Labels a caller can fill in freely, only sent when they are on a list — mirrors packages/shared/src/labels.js."""

from __future__ import annotations

import re
from typing import Any, Iterable

from .words import CONTENT_TYPES, FIELD_WORDS, HEADER_WORDS, METHODS, PATH_WORDS

_METHODS = frozenset(METHODS.split())
_CONTENT_TYPES = frozenset(CONTENT_TYPES.split())
_HEADER_WORDS = frozenset((PATH_WORDS + FIELD_WORDS + HEADER_WORDS).split())
_MAX_HEADER_NAMES = 60


def _first(value: Any) -> str:
    if isinstance(value, (list, tuple)):
        value = value[0] if value else None
    return "" if value is None else str(value).strip()


def method_to_send(value: Any) -> str:
    method = str(value or "GET").upper()
    return method if method in _METHODS else "OTHER"


def content_type_to_send(value: Any) -> str | None:
    kind = _first(value).split(";")[0].strip().lower()
    if not kind:
        return None
    return kind if kind in _CONTENT_TYPES else "other"


def header_names_to_send(names: Iterable[Any]) -> list[str]:
    """Those made of words we know."""
    lower = (str(name).lower() for name in names)
    return [name for name in lower if _HEADER_WORDS.issuperset(re.split("[-_]", name))][:_MAX_HEADER_NAMES]


def caller_name_to_send(value: Any, callers: str | Iterable[str] | None) -> str | None:
    """The name as the customer wrote it in API_SENSOR_CALLERS, None when it isn't there."""
    name = _first(value).lower()
    for one in callers.split(",") if isinstance(callers, str) else callers or ():
        if name and str(one).strip().lower() == name:
            return str(one).strip()[:64]
    return None
