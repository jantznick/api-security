"""What is sent for a path: packages/shared/fixtures/paths.json."""

import json
from pathlib import Path

import pytest

from apiglimpse.envelope import create_sample
from apiglimpse.paths import regex_template, route_template
from apiglimpse.words import PATH_WORDS

FIXTURE = json.loads((Path(__file__).parents[3] / "packages/shared/fixtures/paths.json").read_text())


def check(sample, sent):
    assert sample["path"] == sent
    assert not [v for v in FIXTURE["neverSent"] if v in json.dumps(sample)]


def test_cleans_a_path_down_to_ordinary_words():
    assert PATH_WORDS.split() == FIXTURE["words"].split()
    for case in FIXTURE["clean"]:
        check(create_sample(path=case["path"]), case["sent"])


def test_writes_every_kind_of_route_the_same_way():
    for route, sent in {
        "/users/{id:int}/": "/users/{id}",
        "/files/{name:path}": "/files/{rest}",
        "/users/<int:id>": "/users/{id}",
        "/files/<path:name>": "/files/{rest}",
        "/<any(a, b):kind>/<string(length=2):lang>": "/{kind}/{lang}",
        "": "/",
    }.items():
        assert route_template(route) == sent
    for route, sent in {
        r"^users/(?P<id>[0-9]{4})/$": "/users/{id}",
        r"^api/(v1|v2)/a\.json\Z": "/api/{value}/{value}",
        r"^shop-\w+/orders$": "/{value}/orders",
    }.items():
        assert regex_template(route) == sent


@pytest.mark.parametrize("refuse", [False, True])
def test_fastapi_sends_the_route(monkeypatch, refuse):
    from fastapi import APIRouter, FastAPI
    from fastapi.responses import JSONResponse
    from fastapi.testclient import TestClient

    from apiglimpse.middleware import ApiGlimpseMiddleware

    samples = []
    monkeypatch.setattr(ApiGlimpseMiddleware, "_enqueue", lambda _self, sample: samples.append(sample))
    app, shop, inner = FastAPI(), APIRouter(), FastAPI()

    def ok():
        return {"ok": True}

    app.get("/users/{id}")(ok)
    app.get("/reset/{email}/{code}")(ok)
    app.get("/health")(ok)
    shop.get("/orders/{order}")(ok)
    app.include_router(shop, prefix="/shops/{shop}")
    inner.get("/people/{person}")(ok)
    app.mount("/sub", inner)
    if refuse:

        @app.middleware("http")
        async def _refuse(_request, _call_next):
            return JSONResponse({"error": "sign in"}, status_code=401)

    app.add_middleware(ApiGlimpseMiddleware, api_key="ask_test", agent_url="http://agent.test")
    client = TestClient(app)
    for case in [*FIXTURE["routed"], {"path": "/sub/people/jane", "sent": "/sub/people/{person}"}, {"path": "/sub/jane", "sent": "unmatched"}]:
        client.get(case["path"])
        check(samples.pop(), case["sent"])


@pytest.mark.parametrize("refuse", [False, True])
def test_flask_sends_the_route(refuse):
    from flask import Blueprint, Flask

    from apiglimpse.flask import ApiGlimpse

    app, shop, samples = Flask(__name__), Blueprint("shop", __name__), []
    sensor = ApiGlimpse(app, api_key="ask_test", agent_url="http://agent.test")
    sensor._flusher.enqueue = samples.append
    if refuse:
        app.before_request(lambda: ({"error": "sign in"}, 401))
    for n, rule in enumerate(["/users/<id>", "/reset/<email>/<code>", "/health"]):
        app.add_url_rule(rule, str(n), lambda **_: {"ok": True})
    shop.add_url_rule("/orders/<int:order>", "order", lambda **_: {"ok": True})
    app.register_blueprint(shop, url_prefix="/shops/<shop>")
    for case in FIXTURE["routed"]:
        app.test_client().get(case["path"])
        check(samples.pop(), case["sent"])


def _refuse(_get_response):
    from django.http import JsonResponse

    return lambda _request: JsonResponse({"error": "sign in"}, status=401)


@pytest.mark.parametrize("refuse", [False, True])
def test_django_sends_the_route(monkeypatch, refuse):
    from test_django import _configure_django

    _configure_django()
    from django.http import JsonResponse
    from django.test import Client, override_settings
    from django.urls import include, path, re_path

    def ok(_request, **_):
        return JsonResponse({"ok": True})

    class urls:
        urlpatterns = [
            path("users/<id>", ok),
            re_path(r"^reset/(?P<email>[^/]+)/(?P<code>\w+)$", ok),
            path("health", ok),
            path("shops/<slug:shop>/", include([path("orders/<int:order>", ok)])),
        ]

    samples = []
    monkeypatch.setattr("apiglimpse.flush.SyncSampleFlusher.enqueue", lambda _self, sample: samples.append(sample))
    sensor = "apiglimpse.django.ApiGlimpseDjangoMiddleware"
    with override_settings(ROOT_URLCONF=urls, MIDDLEWARE=[sensor, "test_paths._refuse"][: 2 if refuse else 1]):
        for case in FIXTURE["routed"]:
            Client().get(case["path"])
            check(samples.pop(), case["sent"])
