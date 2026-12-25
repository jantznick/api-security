"""What leaves the app: field names, types and formats, never values.

Mirrors packages/shared/src/redaction.js; both are tested against fixtures/no-values.json.
"""

from __future__ import annotations

import math
import re
from typing import Any

from .field_names import Look, names_to_send
from .labels import content_type_to_send

ENVELOPE_VERSION = 1

# Headers that carry credentials (their values never leave the app; names do).
SENSITIVE_HEADER_NAMES = frozenset(
    {
        "authorization",
        "cookie",
        "set-cookie",
        "x-api-key",
        "x-auth-token",
        "proxy-authorization",
    }
)

_MAX_DEPTH = 4
_MAX_KEYS = 40
_MAX_ARRAY_ITEMS = 5

_RE_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_RE_JWT = re.compile(r"(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
_RE_SSN = re.compile(r"[0-9]{3}-[0-9]{2}-[0-9]{4}")
_RE_CARD = re.compile(r"[0-9 -]{13,30}")
_RE_CARD_DIGITS = re.compile(r"[2-6][0-9]{12,18}")
_RE_PHONE = re.compile(r"\+?[0-9\s().-]{10,20}")


def redact_headers(headers: dict[str, Any] | None = None) -> dict[str, str]:
    """The content type, credentials as "[REDACTED]" so it is clear they were there, no others."""
    out: dict[str, str] = {}
    for raw_key, raw_val in (headers or {}).items():
        key = str(raw_key).lower()
        if key in SENSITIVE_HEADER_NAMES:
            out[key] = "[REDACTED]"
        elif key == "content-type" and (kind := content_type_to_send(raw_val)):
            out[key] = kind
    return out


def _is_card(v: str) -> bool:
    """13 to 19 digits that start like a card and pass its check digit."""
    if not _RE_CARD.fullmatch(v):
        return False
    digits = v.replace(" ", "").replace("-", "")
    if not _RE_CARD_DIGITS.fullmatch(digits):
        return False
    total = 0
    for i, c in enumerate(reversed(digits)):
        d = int(c) * (2 if i % 2 else 1)
        total += d - 9 if d > 9 else d
    return total % 10 == 0


def _is_phone(v: str) -> bool:
    return bool(_RE_PHONE.fullmatch(v)) and 10 <= sum(c in "0123456789" for c in v) <= 15


def detect_format(value: Any) -> str | None:
    """What kind of sensitive value this looks like, decided inside the customer's app.

    A bare number is only ever a card: ten digits are more often a timestamp or an id than a phone.
    """
    if not isinstance(value, str):
        return "card" if _is_card(str(value)) else None
    if len(value) <= 320 and _RE_EMAIL.fullmatch(value):
        return "email"
    if _RE_JWT.match(value):
        return "jwt"
    if _RE_SSN.fullmatch(value):
        return "ssn"
    if _is_card(value):
        return "card"
    if _is_phone(value):
        return "phone"
    return None


def _scalar(type_name: str, value: Any) -> dict[str, Any]:
    fmt = detect_format(value)
    return {"type": type_name, "format": fmt} if fmt else {"type": type_name}


def _no_memory(_where: str):
    return lambda _name: False


def shape_body(body: Any, look: Look = _no_memory, where: str = "", depth: int = 0) -> dict[str, Any]:
    """Describe a JSON body: names, types and, for sensitive-looking values, a format such as
    "email". The values themselves are never part of the result. Without a memory (``look``) every
    field name we don't know becomes {key}."""
    if body is None:
        return {"type": "null"}
    if depth >= _MAX_DEPTH:
        return {"type": "truncated"}
    if isinstance(body, bool):  # before int: bool is a subclass of int
        return {"type": "boolean"}
    if isinstance(body, str):
        return _scalar("string", body)
    if isinstance(body, int):
        return _scalar("integer", body)
    if isinstance(body, float):
        if math.isfinite(body) and body.is_integer():
            return _scalar("integer", int(body))
        return {"type": "number"}

    if isinstance(body, list):
        return {
            "type": "array",
            "length": len(body),
            "items": [shape_body(item, look, f"{where}[]", depth + 1) for item in body[:_MAX_ARRAY_ITEMS]],
        }

    if isinstance(body, dict):
        properties: dict[str, Any] = {}
        keys = list(body)[:_MAX_KEYS]
        for key, name in zip(keys, names_to_send([str(key) for key in keys], look(where))):
            # Maps keyed by an email, a card number or a person: the key is a value too.
            fmt = detect_format(str(key))
            name = f"{{{fmt}}}" if fmt else name
            shape = shape_body(body[key], look, f"{where}.{name}", depth + 1)
            # Several keys can become one {key}: an email among them must not get lost.
            if "format" not in properties.get(name, {}) or "format" in shape:
                properties[name] = shape
        return {
            "type": "object",
            "properties": properties,
            "truncatedKeys": len(body) > _MAX_KEYS,
        }

    return {"type": "unknown"}
