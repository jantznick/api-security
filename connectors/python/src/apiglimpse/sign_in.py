"""How the caller of one request signed in, as one word. Only the word is ever sent.

Mirrors packages/shared/src/signIn.js, where the words are explained; both are tested against
fixtures/sign-in.json.
"""

from __future__ import annotations

import re
from typing import Any

_API_KEY_HEADERS = ("x-api-key", "x-apikey", "api-key", "apikey", "x-auth-token", "x-access-token")
_API_KEY_SCHEMES = ("apikey", "api-key", "token")
_API_KEY_QUERY = ("api_key", "api-key", "apikey", "access_token")
_UNSURE_QUERY = ("key", "token", "auth", "jwt", "sig", "signature")
_MAYBE_HEADER = ("sign", "token", "key", "auth", "jwt")

# Sent by browsers and libraries whether or not anyone is signed in.
_NOT_A_SIGN_IN = ("csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url")
_EVERYDAY_COOKIES = (
    "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
    "mp_", "amp_", "ph_", "intercom", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
)
_SESSION_COOKIE = ("sess", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies")
_VISITOR_COOKIE = ("anon", "guest", "visitor")


def _has(text: str, parts: tuple[str, ...]) -> bool:
    return any(part in text for part in parts)


def _cookie_word(header: str) -> str:
    word = "none"
    for pair in re.split("[;,]", header):
        name, _, value = pair.partition("=")
        name = name.strip().lower()
        if not name or not value.strip() or _has(name, _NOT_A_SIGN_IN) or name.startswith(_EVERYDAY_COOKIES):
            continue
        session = _has(name, _SESSION_COOKIE) or name == "sid" or name.endswith((".sid", "_sid", "-sid"))
        if session and not _has(name, _VISITOR_COOKIE):
            return "cookie"
        word = "unsure"
    return word


def _query_word(query: str) -> str:
    word = "none"
    for pair in query.split("&"):
        name, _, value = pair.partition("=")
        name = name.lower()
        if not value or _has(name, _NOT_A_SIGN_IN):
            continue
        if name in _API_KEY_QUERY:
            return "api_key"
        if name in _UNSURE_QUERY or name.endswith(("signature", "token")):
            word = "unsure"
    return word


def observe_sign_in(headers: dict[str, str], query: str = "", user: Any = None) -> str:
    """``query``: the part of the address after "?". ``user``: the user the app set, if any."""
    try:
        sent = {str(k).lower(): str(v).strip() for k, v in headers.items() if str(v).strip()}
        scheme, _, credentials = sent.get("authorization", "").lower().partition(" ")
        if credentials.strip():
            if scheme in ("bearer", "basic"):
                return scheme
            if scheme in _API_KEY_SCHEMES:
                return "api_key"
        if any(name in sent for name in _API_KEY_HEADERS):
            return "api_key"
        by_query = _query_word(query)
        if by_query == "api_key":
            return by_query
        by_cookie = _cookie_word(sent.get("cookie", ""))
        if by_cookie == "cookie":
            return by_cookie
        if user is not None and getattr(user, "is_authenticated", False):
            return "user"
        maybe = any(_has(name, _MAYBE_HEADER) and not _has(name, _NOT_A_SIGN_IN) for name in sent)
        return "unsure" if maybe or "unsure" in (by_query, by_cookie) else "none"
    except Exception:
        return "unsure"
