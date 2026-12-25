"""What leaves the app: field names, types and formats, never values.

Mirrors packages/shared/src/redaction.js; both are tested against fixtures/no-values.json.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Collection
from itertools import islice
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

# Deep enough for JSON:API and GraphQL answers.
_MAX_DEPTH = 12
_MAX_KEYS = 200
# Things described per body, however it is nested. The rest is cut off, so a big answer can't cost much.
_MAX_NODES = 2000

_RE_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
# A mailbox of a company, not of a person (RFC 2142 and the usual others).
_RE_OFFICE_MAIL = re.compile(
    r"(info|contact|hello|help|support|sales|marketing|office|team|service|billing|press|jobs|privacy|legal"
    r"|security|abuse|admin|postmaster|webmaster|feedback|no-?reply|do-?not-?reply)@",
    re.IGNORECASE,
)
_RE_JWT = re.compile(r"(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
_RE_SSN = re.compile(r"(?!000|666|9)[0-9]{3}-(?!00)[0-9]{2}-(?!0000)[0-9]{4}")
# Hidden before it got here: ***-**-1234, xxxx.
_RE_MASKED = re.compile(r"(?:[\s().-]*[*xX.•●]){3}[\s().*xX•●-]*[A-Za-z0-9]{0,4}")
_RE_LONG_NUMBER = re.compile(r"[0-9][0-9 -]{11,29}[0-9]")
# How card numbers start, and how long they are then. Without this 1 in 10 long numbers looks like a card.
_CARDS = (
    (re.compile(r"4"), (16,)),  # Visa
    (re.compile(r"5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720"), (16,)),  # Mastercard
    (re.compile(r"3[47]"), (15,)),  # American Express
    (re.compile(r"6011|65|64[4-9]"), (16,)),  # Discover
    (re.compile(r"30[0-5]|36|3[89]"), (14, 16)),  # Diners
    (re.compile(r"35(2[89]|[3-8])"), (16,)),  # JCB
    (re.compile(r"62"), (16, 17, 18, 19)),  # UnionPay
)
_RE_PHONE = re.compile(r"\+?[0-9\s().-]{7,20}")
_RE_US_PHONE = re.compile(r"(1[ .-])?(\([0-9]{3}\) ?|[0-9]{3}[ .-])[0-9]{3}[ .-][0-9]{4}")
# Names that say a number is a phone.
_RE_PHONE_NAME = re.compile(
    r"phone|mobile|cell|whatsapp|fax|(^|[^a-z])(tel|sms|msisdn)([^a-z]|$)", re.IGNORECASE
)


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


def _long_number(v: str) -> str | None:
    """"card", or "digits" for another number that is as long: a field with both kinds holds no cards."""
    if not _RE_LONG_NUMBER.fullmatch(v):
        return None
    digits = v.replace(" ", "").replace("-", "")
    if not 14 <= len(digits) <= 19:
        return None
    if not any(start.match(digits) and len(digits) in lengths for start, lengths in _CARDS):
        return "digits"
    total = 0
    for i, c in enumerate(reversed(digits)):
        d = int(c) * (2 if i % 2 else 1)
        total += d - 9 if d > 9 else d
    return "card" if total % 10 == 0 else "digits"


def _is_phone(v: str, name: str) -> bool:
    """+1 612 555 0142 and (612) 555-0142 are phones. Other digits only when the name says so."""
    if not _RE_PHONE.fullmatch(v):
        return False
    digits = sum(c in "0123456789" for c in v)
    if digits > 15:
        return False
    if _RE_PHONE_NAME.search(name):
        return digits >= 7
    return (v.startswith("+") and digits >= 10) or bool(_RE_US_PHONE.fullmatch(v))


def detect_format(value: Any, name: str = "") -> str | None:
    """What kind of value this looks like, decided inside the customer's app: email, jwt, ssn, card,
    phone; "masked" and "empty" for nothing to protect; "digits" for a long number that is no card.

    ``name`` of its field: a bare number is only a phone when the name says so.
    """
    if not isinstance(value, str):
        return _long_number(str(value))
    if value == "":
        return "empty"
    if len(value) <= 40 and _RE_MASKED.fullmatch(value):
        return "masked"
    if len(value) <= 320 and _RE_EMAIL.fullmatch(value) and not _RE_OFFICE_MAIL.match(value):
        return "email"
    if _RE_JWT.match(value):
        return "jwt"
    if _RE_SSN.fullmatch(value):
        return "ssn"
    if _is_phone(value, name):
        return "phone"
    return _long_number(value)


def _is_sensitive(fmt: str | None) -> bool:
    return bool(fmt) and fmt not in ("empty", "masked", "digits")


def _plain(value: Any) -> str:
    """The same email or phone, also when it is written another way."""
    text = str(value).strip().lower()
    digits = "".join(c for c in text if c in "0123456789")
    return digits[-10:] if len(digits) >= 10 and re.fullmatch(r"\+?[0-9\s().-]+", text) else text


def values_in(body: Any, found: set[str] | None = None, depth: int = 0) -> set[str]:
    """Every text and long number in a request body, to recognize it in the answer. Stays in memory
    for one request."""
    found = set() if found is None else found
    if len(found) >= 200 or depth > _MAX_DEPTH or isinstance(body, bool):
        return found
    if isinstance(body, (str, int, float)):
        if len(str(body).strip()) >= 5:
            found.add(_plain(body))
    elif isinstance(body, (list, dict)):
        for one in islice(body.values() if isinstance(body, dict) else body, _MAX_KEYS):
            values_in(one, found, depth + 1)
    return found


def _no_memory(_where: str):
    return lambda _name: False


def shape_body(body: Any, look: Look = _no_memory, sent: Collection[str] = ()) -> dict[str, Any]:
    """Describe a JSON body: names, types and, for sensitive-looking values, a format such as
    "email". The values themselves are never part of the result. Without a memory (``look``) every
    field name we don't know becomes {key}. ``sent``: values_in(request body); what the caller sent
    and gets back is marked, because it tells them nothing new."""
    left = _MAX_NODES

    def scalar(type_name: str, value: Any, name: str) -> dict[str, Any]:
        shape: dict[str, Any] = {"type": type_name}
        if fmt := detect_format(value, name):
            shape["format"] = fmt
        if sent and _plain(value) in sent:
            shape["sent"] = True
        return shape

    def describe(value: Any, name: str, where: str, depth: int) -> dict[str, Any]:
        nonlocal left
        left -= 1
        if value is None:
            return {"type": "null"}
        if left < 0:
            return {"type": "truncated"}
        if isinstance(value, bool):  # before int: bool is a subclass of int
            return {"type": "boolean"}
        if isinstance(value, str):
            return scalar("string", value, name)
        if isinstance(value, int):
            return scalar("integer", value, name)
        if isinstance(value, float):
            if math.isfinite(value) and value.is_integer():
                return scalar("integer", int(value), name)
            return {"type": "number"}
        if not isinstance(value, (list, dict)):
            return {"type": "unknown"}
        if depth >= _MAX_DEPTH:
            return {"type": "truncated"}

        if isinstance(value, list):
            # Every row counts, but rows that look the same are described once.
            items: dict[str, dict[str, Any]] = {}
            for item in value:
                if left <= 0:
                    break
                shape = describe(item, name, f"{where}[]", depth + 1)
                items[json.dumps(shape)] = shape
            return {"type": "array", "length": len(value), "items": list(items.values())}

        properties: dict[str, Any] = {}
        keys = list(islice(value, _MAX_KEYS))
        for key, shown in zip(keys, names_to_send([str(key) for key in keys], look(where))):
            # Maps keyed by an email, a card number or a person: the key is a value too.
            fmt = detect_format(str(key))
            shown = f"{{{fmt}}}" if _is_sensitive(fmt) else shown
            shape = describe(value[key], str(key), f"{where}.{shown}", depth + 1)
            # Several keys can become one {key}: an email among them must not get lost.
            if not _is_sensitive(properties.get(shown, {}).get("format")) or _is_sensitive(shape.get("format")):
                properties[shown] = shape
        return {"type": "object", "properties": properties, "truncatedKeys": len(value) > _MAX_KEYS}

    return describe(body, "", "", 0)
