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
# Whole words in a header name, so x-design-version is not a signature.
_MAYBE_WORDS = frozenset(
    "sign signed signature key apikey jwt user userid username cert certificate principal license licence "
    "credential credentials identity sid".split()
)
# Also as a part of a word: x-authtoken, x-sessionid.
_MAYBE_PARTS = ("token", "auth", "session", "secret", "passw", "init-data", "dpop")
# Added by hosts to every request.
_HOST_HEADERS = ("x-vercel-", "sec-")
# Words in names of headers that are often long, but say nothing about who is calling.
_NOT_ABOUT_WHO = frozenset(
    "accept agent ua trace traceparent tracestate traceid baggage span b3 request correlation id etag "
    "match range referer origin url uri path host forwarded via version build content digest tree action "
    "rsc cookie sentry newrelic datadog fingerprint device client".split()
)
_UUID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.IGNORECASE)
_RUN = re.compile(r"[A-Za-z0-9+/_-]{32,}")
# What web apps send when there is no sign-in: "Bearer null", or a user name and password that are empty.
_NO_VALUE = ("null", "undefined", "none", "nil", "false", "nan", "[object", "og==")

# Sent by browsers and libraries whether or not anyone is signed in.
_NOT_A_SIGN_IN = (
    "csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url", "user-agent",
)
_EVERYDAY_COOKIES = (
    "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
    "mp_", "amp_", "ph_", "intercom", "hubspot", "messagesutk", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
)
_SESSION_COOKIE = ("session", "sessid", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies")
_VISITOR_COOKIE = ("anon", "guest", "visitor")


def _has(text: str, parts: tuple[str, ...]) -> bool:
    return any(part in text for part in parts)


def _is_value(text: str) -> bool:
    words = text.lower().split()
    return bool(words) and words[0] not in _NO_VALUE


def _without_author(name: str) -> str:
    """An author is not a sign-in, and "unauth" says there is none. "authorized" stays."""
    return name.replace("authoriz", "authz").replace("author", "").replace("unauth", "")


def _is_plain_id(name: str) -> bool:
    """An id of a visit, a device or an ad click. "user_id" could be a sign-in, "assessment_id" is not."""
    return bool(re.search(r"[._-]id$", name)) and not re.search(
        r"user|account|acct|member|customer|client|login|emp|person|uid", name
    )


def _maybe_header(name: str) -> bool:
    if _has(name, _NOT_A_SIGN_IN) or name.startswith(_HOST_HEADERS):
        return False
    plain = _without_author(name)
    return _has(plain, _MAYBE_PARTS) or any(word in _MAYBE_WORDS for word in re.split(r"[-_.]", plain))


def _maybe_value(name: str, value: str) -> bool:
    """A long value that was made by a computer, such as a signature, under a name that we don't know."""
    if len(value) < 32 or name.startswith(_HOST_HEADERS):
        return False
    if re.match(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.", value):
        return True
    if any(word in _NOT_ABOUT_WHO for word in re.split(r"[-_.]", name)):
        return False
    return any(
        len(re.findall("[0-9]", run)) >= 4 and len(re.findall("[A-Za-z]", run)) >= 4
        for run in _RUN.findall(_UUID.sub(" ", value))
    )


def _cookie_word(header: str) -> str:
    word = "none"
    for pair in re.split("[;,]", header):
        name, _, value = pair.partition("=")
        name = _without_author(re.sub(r"^__(host|secure)-", "", name.strip().lower()))
        if not name or not _is_value(value) or _has(name, _NOT_A_SIGN_IN) or name.startswith(_EVERYDAY_COOKIES):
            continue
        session = _has(name, _SESSION_COOKIE) or bool(re.search(r"(^|[._-])(sess|sid$)", name))
        if session and not _has(name, _VISITOR_COOKIE):
            return "cookie"
        # Names that start with _ belong to analytics and ads.
        if session or not (name.startswith("_") or _is_plain_id(name)):
            word = "unsure"
    return word


def _query_word(query: str) -> str:
    word = "none"
    for pair in query.split("&"):
        name, _, value = pair.partition("=")
        name = name.lower()
        if not _is_value(value) or _has(name, _NOT_A_SIGN_IN):
            continue
        if name in _API_KEY_QUERY:
            return "api_key"
        if name in _UNSURE_QUERY or name.endswith(("signature", "token")):
            word = "unsure"
    return word


def observe_sign_in(headers: dict[str, str], query: str = "", user: Any = None) -> str:
    """``query``: the part of the address after "?". ``user``: the user the app set, if any."""
    try:
        sent = {str(k).lower(): str(v).strip() for k, v in headers.items() if _is_value(str(v))}
        scheme, _, credentials = sent.get("authorization", "").lower().partition(" ")
        if credentials.strip() and not _is_value(credentials):
            del sent["authorization"]
        elif credentials.strip():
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
        maybe = any(_maybe_header(name) or _maybe_value(name, value) for name, value in sent.items())
        return "unsure" if maybe or "unsure" in (by_query, by_cookie) else "none"
    except Exception:
        return "unsure"
