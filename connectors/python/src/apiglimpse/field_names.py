"""Data used as a field name must not leave the app — mirrors packages/shared/src/fieldNames.js."""

from __future__ import annotations

import re

from .words import FIELD_WORDS, PATH_WORDS

_WORDS = frozenset((PATH_WORDS + FIELD_WORDS).split())
# gizmoId, gizmo_count, isGizmo: a field name, whatever a gizmo is.
_ENDINGS = frozenset(
    "id ids at by on code count type date time url uri key ref number no name amount total status flag"
    " enabled index size".split()
)
_BEGINNINGS = frozenset("is has can num min max total".split())
_NUMBER_WORDS = re.compile(r"(sha|iso|[reh]s)[0-9]{3,4}", re.I)
_IDENTIFIER = re.compile(r"[$@_]*[A-Za-z][A-Za-z0-9_]*")


def _kind_of(key: str) -> str:
    """"ordinary" words, "new" (an unknown field name, or a name such as "jane") or "data"."""
    text = re.sub(r"([a-z])([A-Z])", r"\1_\2", re.sub(r"^[$@_]+", "", key)).lower()
    parts = re.split(r"[-_.:/ ]", text)
    if len(key) > 40:
        return "data"
    if all(p in _WORDS or re.sub(r"[0-9]{1,2}$", "", p) in _WORDS for p in parts):
        return "ordinary"
    if not _IDENTIFIER.fullmatch(key):
        return "data"
    digits = re.findall(r"[0-9]+", _NUMBER_WORDS.sub("", key))
    if len(digits) > 1 or len("".join(digits)) > 2:
        return "data"
    is_field = len(parts) > 1 and (parts[-1] in _ENDINGS or parts[0] in _BEGINNINGS)
    return "ordinary" if is_field else "new"


def names_to_send(keys: list[str]) -> list[str]:
    """{"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know stays
    only when most of its neighbours are ordinary field names and none of them is data."""
    kinds = [_kind_of(key) for key in keys]
    is_map = "data" in kinds or kinds.count("new") >= kinds.count("ordinary")
    return ["{key}" if kind == "data" or (kind == "new" and is_map) else key for key, kind in zip(keys, kinds)]
