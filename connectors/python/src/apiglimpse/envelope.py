"""Sample + envelope builders — mirrors packages/shared/src/envelope.js."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .field_names import FieldMemory
from .labels import content_type_to_send, header_names_to_send, method_to_send
from .paths import UNKNOWN, path_to_send
from .redaction import ENVELOPE_VERSION, redact_headers, shape_body, values_in


# One for the whole process.
_fields = FieldMemory()


def _iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _content_type(headers: dict[str, Any]) -> str | None:
    raw = headers.get("content-type")
    if raw is None:
        raw = headers.get("Content-Type")
    return content_type_to_send(raw)


def create_sample(
    *,
    method: str = "GET",
    path: str = "/",
    route: str | None = UNKNOWN,
    status_code: int = 0,
    latency_ms: float = 0,
    request_headers: dict[str, Any] | None = None,
    response_headers: dict[str, Any] | None = None,
    request_body: Any = ...,
    response_body: Any = ...,
    response_body_captured: bool | None = None,
    caller: dict[str, Any] | None = None,
    auth_observed: str = "unsure",
    timestamp: str | None = None,
) -> dict[str, Any]:
    """Build one traffic sample for the agent (bodies are shape-only).

    ``route`` is the app's own route like ``/users/{id}``, None if it has none for this path.
    The path itself is never sent, see ``paths.py``.

    ``response_body_captured`` is optional wire metadata (omitted when None)
    so inventory can tell whether a response schema came from a captured body.
    """
    req_headers = request_headers or {}
    res_headers = response_headers or {}

    verb = method_to_send(method)
    sent_path = path_to_send(route, path, status_code)

    def shape(side: str, body: Any, sent: Any = ()) -> dict[str, Any] | None:
        return None if body is ... else shape_body(body, _fields.look(f"{verb} {sent_path} {side}"), sent)

    both = request_body not in (..., None) and response_body not in (..., None)
    sent = values_in(request_body) if both else ()

    sample = {
        "method": verb,
        "path": sent_path,
        "statusCode": int(status_code) if status_code else 0,
        "latencyMs": float(latency_ms) if latency_ms else 0,
        "authObserved": auth_observed,
        "timestamp": timestamp or _iso_now(),
        "request": {
            "contentType": _content_type(req_headers),
            "headerNames": header_names_to_send(req_headers),
            "headers": redact_headers(req_headers),
            "bodyShape": shape("request", request_body),
        },
        "response": {
            "contentType": _content_type(res_headers),
            "headerNames": header_names_to_send(res_headers),
            "headers": redact_headers(res_headers),
            "bodyShape": shape("error" if (status_code or 0) >= 400 else "response", response_body, sent),
        },
    }
    if response_body_captured is not None:
        sample["responseBodyCaptured"] = bool(response_body_captured)
    if caller:
        sample["caller"] = caller
    return sample


def create_envelope(*, api_key: str, samples: list[dict[str, Any]] | None) -> dict[str, Any]:
    return {
        "version": ENVELOPE_VERSION,
        "apiKey": api_key,
        "samples": list(samples) if samples is not None else [],
        "sentAt": _iso_now(),
    }


def validate_envelope(body: Any) -> dict[str, Any]:
    if not isinstance(body, dict):
        return {"ok": False, "error": "Body must be an object"}
    if body.get("version") != ENVELOPE_VERSION:
        return {"ok": False, "error": f"Unsupported envelope version: {body.get('version')}"}
    if not isinstance(body.get("samples"), list):
        return {"ok": False, "error": "samples must be an array"}
    return {"ok": True}
