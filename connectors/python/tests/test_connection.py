"""The shared rule for the address and the key: packages/shared/fixtures/connection.json."""

import json
import logging
from pathlib import Path

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from flask import Flask

from apiglimpse import _common
from apiglimpse.flask import ApiGlimpse
from apiglimpse.middleware import ApiGlimpseMiddleware

RULE = json.loads(
    (Path(__file__).parents[3] / "packages/shared/fixtures/connection.json").read_text()
)


def fastapi_request(kwargs):
    app = FastAPI()
    app.add_middleware(ApiGlimpseMiddleware, flush_interval_ms=50, max_batch_size=1, **kwargs)
    app.get("/x")(lambda: {"ok": True})
    with TestClient(app) as client:
        assert client.get("/x").status_code == 200
        client.portal.call(__import__("asyncio").sleep, 0.12)


def flask_request(kwargs):
    app = Flask("x")
    sensor = ApiGlimpse(app, flush_interval_ms=60_000, **kwargs)
    app.get("/x")(lambda: {"ok": True})
    assert app.test_client().get("/x").status_code == 200
    sensor._flusher.stop()
    sensor._flusher.flush()


def check(monkeypatch, caplog, one_request):
    sent = []

    def answer(request):
        sent.append((str(request.url), request.headers["X-API-Key"]))
        return httpx.Response(202, json={})

    # Nothing in this test may reach the network.
    transport = httpx.MockTransport(answer)
    real_async, real_sync = httpx.AsyncClient, httpx.Client
    monkeypatch.setattr("apiglimpse.middleware.httpx.AsyncClient", lambda **kw: real_async(transport=transport, **kw))
    monkeypatch.setattr("apiglimpse.flush.httpx.Client", lambda **kw: real_sync(transport=transport, **kw))
    monkeypatch.setattr(_common, "_said_no_key", False)
    names = {"agentUrl": ("API_SENSOR_AGENT_URL", "agent_url"), "apiKey": ("API_SENSOR_KEY", "api_key")}
    with caplog.at_level(logging.WARNING, logger="apiglimpse"):
        for case in RULE["cases"]:
            for name, (env, _) in names.items():
                if name in case["env"]:
                    monkeypatch.setenv(env, case["env"][name])
                else:
                    monkeypatch.delenv(env, raising=False)
            sent.clear()
            one_request({names[k][1]: v for k, v in case["options"].items()})
            assert sent == ([(case["sendsTo"], "ask_test")] if case["sendsTo"] else []), case["name"]
    assert [r.getMessage() for r in caplog.records if r.name == "apiglimpse"] == [RULE["noKeyMessage"]]


def test_fastapi(monkeypatch, caplog):
    check(monkeypatch, caplog, fastapi_request)


def test_flask_and_django_share_a_sender(monkeypatch, caplog):
    check(monkeypatch, caplog, flask_request)
