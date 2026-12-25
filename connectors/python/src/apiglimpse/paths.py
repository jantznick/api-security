"""What leaves the app for a path — mirrors packages/shared/src/paths.js. Never the path itself."""

from __future__ import annotations

import re
from typing import Any, Callable
from urllib.parse import unquote

from .words import PATH_WORDS

UNMATCHED = "unmatched"
#: Means "we can't know the route", next to None, which means "the app has no route for this".
UNKNOWN = "?"

_WORDS = frozenset(PATH_WORDS.split())
_UUID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)


def _clean_segment(raw: str, previous: str) -> str:
    segment = unquote(raw.split(";")[0])
    if not segment:
        return ""
    if re.fullmatch(r"[0-9]+", segment):
        return "{id}"
    if _UUID.fullmatch(segment):
        return "{uuid}"
    if "@" in segment:
        return "{email}"
    parts = re.split(r"[-_.]", re.sub(r"([a-z])([A-Z])", r"\1-\2", segment).lower())
    words = all(p == "" or p in _WORDS or re.fullmatch(r"v[0-9]{1,3}", p) for p in parts)
    # After a collection comes one of its items: in /shops/city-store the second part is a name.
    is_name = len(parts) > 1 and previous.lower().endswith("s")
    return segment if words and re.search(r"[a-z]", segment, re.I) and not is_name else "{value}"


def clean_path(path: str | None) -> str:
    """Only ordinary words stay: /reset/jane@example.com/tok_1 becomes /reset/{email}/{value}."""
    out: list[str] = []
    for segment in re.split(r"[?#]", path or "")[0].split("/"):
        cleaned = _clean_segment(segment, out[-1] if out else "")
        if cleaned:
            out.append(cleaned)
    return "/" + "/".join(out)


def _join(text: str) -> str:
    return "/" + "/".join(part for part in text.split("/") if part)


def route_template(route: str) -> str:
    """/users/{id:int} (Starlette) and /users/<int:id> (Flask, Django) become /users/{id}."""
    text = re.sub(r"\{(\w+):path\}|<path(?:\([^>]*\))?:\w+>", "{rest}", route)
    text = re.sub(r"\{(\w+)(?::[^{}]*)?\}", r"{\1}", text)
    return _join(re.sub(r"<(?:[^<>]*:)?(\w+)>", r"{\1}", text))


def regex_template(route: str) -> str:
    """Django's re_path: ^users/(?P<id>[0-9]+)/$ becomes /users/{id}."""
    out, i, unescaped = "", 0, {"\\/": "/", "\\.": ".", "\\-": "-"}
    while i < len(route):
        if route[i] == "(":
            depth, start = 0, i
            while i < len(route):
                if route[i] == "\\":
                    i += 1
                elif route[i] == "(":
                    depth += 1
                elif route[i] == ")":
                    depth -= 1
                    if depth == 0:
                        break
                i += 1
            name = re.match(r"\(\?P<(\w+)>", route[start:])
            out += "{" + name.group(1) + "}" if name else "{value}"
        elif route[i] not in "^$?":
            pair = route[i : i + 2]
            out += unescaped.get(pair, route[i])
            i += pair in unescaped
        i += 1
    parts = [p if not re.search(r"[\\\[\]*+|]", p) else "{value}" for p in out.split("/")]
    return _join("/".join(parts))


def find_route(find: Callable[[], str | None]) -> str | None:
    """Run a framework lookup; when it fails we can't know the route."""
    try:
        return find()
    except Exception:
        return UNKNOWN


def path_to_send(route: str | None, path: Any, status_code: int) -> str:
    """The one place that decides what leaves the app for a path."""
    refused = (status_code or 0) >= 400
    # A route for everything (a web app's index page) says nothing about a path that failed.
    if route and route != UNKNOWN and not (route == "/{rest}" and refused):
        return route
    return UNMATCHED if refused and route != UNKNOWN else clean_path(path)
