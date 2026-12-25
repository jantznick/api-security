"""What may leave the app. The same fixture is used for every connector."""

import json
from pathlib import Path

import pytest

from apiglimpse.envelope import create_sample
from apiglimpse.redaction import (
    ENVELOPE_VERSION,
    SENSITIVE_HEADER_NAMES,
    detect_format,
    redact_headers,
    shape_body,
)

FIXTURES = Path(__file__).parents[3] / "packages" / "shared" / "fixtures"


def test_envelope_version():
    assert ENVELOPE_VERSION == 1


def test_sensitive_headers_set():
    expected = {
        "authorization",
        "cookie",
        "set-cookie",
        "x-api-key",
        "x-auth-token",
        "proxy-authorization",
    }
    assert set(SENSITIVE_HEADER_NAMES) == expected


def test_no_value_is_ever_in_a_sample():
    f = json.loads((FIXTURES / "no-values.json").read_text())
    sample = create_sample(
        method="POST",
        path="/x",
        status_code=200,
        request_headers=f["requestHeaders"],
        response_headers=f["responseHeaders"],
        request_body=f["body"],
        response_body=f["body"],
    )
    assert sample["request"]["headers"] == f["sentRequestHeaders"]
    assert sample["response"]["headers"] == f["sentResponseHeaders"]
    assert sample["request"]["bodyShape"] == f["bodyShape"]
    assert sample["response"]["bodyShape"] == f["bodyShape"]
    sample["timestamp"] = ""
    sent = json.dumps(sample)
    assert [v for v in f["neverSent"] if v in sent] == []
    assert "referer" in sample["request"]["headerNames"]


def test_matches_the_shared_sample():
    want = json.loads((FIXTURES / "sample-shaped.json").read_text())
    got = create_sample(
        method="post",
        path="/api/users",
        status_code=201,
        latency_ms=42,
        request_headers={
            "content-type": "application/json",
            "authorization": "Bearer secret",
            "x-request-id": "req-abc-123",
        },
        response_headers={"content-type": "application/json", "set-cookie": "sid=xyz"},
        request_body={
            "email": "user@example.com",
            "password": "hunter2",
            "profile": {"name": "Ada", "age": 36},
        },
        response_body={"id": "usr_01", "email": "user@example.com", "token": "tok_secret"},
        auth_observed="bearer",
        timestamp="2026-01-15T12:00:00.000Z",
    )
    assert got == want


def test_redact_headers():
    out = redact_headers(
        {"Authorization": "Bearer x", "Content-Type": ["application/json"], "X-Request-Id": "req-1"}
    )
    assert out == {"authorization": "[REDACTED]", "content-type": "application/json"}


@pytest.mark.parametrize(
    "value, want",
    [
        ("ada@example.com", "email"),
        ("ada@example.com\n", None),
        ("eyJhbGciOiJIUzI1NiJ9.payload.signature", "jwt"),
        ("123-45-6789", "ssn"),
        ("4111-1111-1111-1111", "card"),
        ("4111 1111 1111 1112", None),
        ("+1 (555) 010-4477", "phone"),
        ("2026-12-24", None),
        ("hello", None),
        (4111111111111111, "card"),
        (1735689600, None),
        (1735689600123, None),
    ],
)
def test_detect_format(value, want):
    assert detect_format(value) == want


def test_shape_body_primitives():
    assert shape_body(None) == {"type": "null"}
    assert shape_body("hi") == {"type": "string"}
    assert shape_body(True) == {"type": "boolean"}
    assert shape_body(42) == {"type": "integer"}
    assert shape_body(42.0) == {"type": "integer"}
    assert shape_body(3.14) == {"type": "number"}
    assert shape_body(float("nan")) == {"type": "number"}


def test_shape_body_caps():
    # depth truncate
    deep = {"x": {"y": {"z": {"id": {"name": "too deep"}}}}}
    shaped = shape_body(deep)
    leaf = shaped["properties"]["x"]["properties"]["y"]["properties"]["z"]["properties"]["id"]
    assert leaf == {"type": "truncated"}

    # array item cap
    arr = shape_body(list(range(10)))
    assert arr["length"] == 10
    assert len(arr["items"]) == 5

    # key cap
    many = {f"value{i}": i for i in range(50)}
    obj = shape_body(many)
    assert len(obj["properties"]) == 40
    assert obj["truncatedKeys"] is True
