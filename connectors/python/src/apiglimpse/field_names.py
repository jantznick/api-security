"""Data used as a field name must not leave the app — mirrors packages/shared/src/fieldNames.js."""

from __future__ import annotations

import re
import threading
from typing import Any, Callable

from .words import FIELD_WORDS, PATH_WORDS

Look = Callable[[str], Callable[[str], bool]]

_WORDS = frozenset((PATH_WORDS + FIELD_WORDS).split())
# gizmoId, gizmo_count, isGizmo: likely a field name, whatever a gizmo is. But so is ann_id.
_ENDINGS = frozenset(
    "id ids at by on code count type date time url uri key ref number no name amount total status flag"
    " enabled index size".split()
)
_BEGINNINGS = frozenset("is has can num min max total".split())
_NUMBER_WORDS = re.compile(r"(sha|iso|[reh]s)[0-9]{3,4}", re.I)
_IDENTIFIER = re.compile(r"[$@_]*[A-Za-z][A-Za-z0-9_]*")


def _kind_of(key: str) -> str:
    """"ordinary" words, "likely" (gizmoId, or ann_id), "new" (an unknown field name, or a name such as "jane") or "data"."""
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
    return "likely" if is_field else "new"


class FieldMemory:
    """Which unknown names keep coming back in the same place of the same endpoint: a field does, a
    person's name used as a key mostly doesn't. Explained in packages/shared/src/fieldNames.js."""

    ENOUGH = 5
    HALVE_AT = 100
    MAX_PLACES = 2000
    MAX_NAMES = 50

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._places: dict[str, dict[str, Any]] = {}
        self._requests = 0

    def look(self, endpoint: str) -> Look:
        """Call once per request or answer; then ask per place in the body, and there per name."""
        with self._lock:
            self._requests += 1
            request = self._requests

        def at(where: str) -> Callable[[str], bool]:
            with self._lock:
                place = self._place(f"{endpoint} {where}")
                if place["last"] != request:
                    place["last"] = request
                    place["requests"] += 1
                    if place["requests"] >= self.HALVE_AT:
                        self._halve(place)
            return lambda name: self._is_field(place, name, request)

        return at

    def _is_field(self, place: dict[str, Any], name: str, request: int) -> bool:
        with self._lock:
            names = place["names"]
            count, last = names.get(name, (0, 0))
            if last != request:
                # Too many different names for one place: this is data. Forget them and start again.
                if count == 0 and len(names) >= self.MAX_NAMES:
                    names.clear()
                count += 1
                names[name] = (count, request)
            return count >= self.ENOUGH and count * 2 >= place["requests"]

    def _place(self, key: str) -> dict[str, Any]:
        if key not in self._places:
            if len(self._places) >= self.MAX_PLACES:
                self._places.clear()
            self._places[key] = {"requests": 0, "last": 0, "names": {}}
        return self._places[key]

    @staticmethod
    def _halve(place: dict[str, Any]) -> None:
        place["requests"] //= 2
        place["names"] = {n: (c // 2, last) for n, (c, last) in place["names"].items() if c >= 2}


def names_to_send(keys: list[str], is_field: Callable[[str], bool]) -> list[str]:
    """{"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know is only
    sent when it keeps coming back, no neighbour is data, and most are ordinary or likely names."""
    kinds = [_kind_of(key) for key in keys]
    is_map = "data" in kinds or kinds.count("new") >= kinds.count("ordinary") + kinds.count("likely")
    return [
        key if kind == "ordinary" or (kind != "data" and not is_map and is_field(key)) else "{key}"
        for key, kind in zip(keys, kinds)
    ]
