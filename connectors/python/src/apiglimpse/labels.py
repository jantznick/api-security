"""Labels a caller can fill in freely, only sent in a safe format — mirrors packages/shared/src/labels.js."""

from __future__ import annotations

import re
from typing import Any, Iterable

_SERVICE_NAME = re.compile(r"[A-Za-z][A-Za-z0-9._/-]{0,63}")
_CONTENT_TYPE = re.compile(
    r"(application|audio|font|image|message|model|multipart|text|video)/[a-z][a-z0-9.+_-]{0,79}"
)
_HEADER_NAME = re.compile(r"[a-z][a-z0-9_-]{0,63}")
_MAX_HEADER_NAMES = 60


def _fits(pattern: re.Pattern[str], text: str) -> bool:
    """More than four digits is an ID, a phone number or a code, not a version."""
    return bool(pattern.fullmatch(text)) and sum(c in "0123456789" for c in text) <= 4


def _first(value: Any) -> str:
    if isinstance(value, (list, tuple)):
        value = value[0] if value else None
    return "" if value is None else str(value).strip()


def service_name_to_send(value: Any) -> str | None:
    name = _first(value)
    return name if _fits(_SERVICE_NAME, name) else None


def content_type_to_send(value: Any) -> str | None:
    kind = _first(value).split(";")[0].strip().lower()
    return kind if _fits(_CONTENT_TYPE, kind) else None


def header_names_to_send(names: Iterable[Any]) -> list[str]:
    lower = (str(name).lower() for name in names)
    return [name for name in lower if _fits(_HEADER_NAME, name)][:_MAX_HEADER_NAMES]
