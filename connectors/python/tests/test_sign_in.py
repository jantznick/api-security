"""The shared words for a sign-in: packages/shared/fixtures/sign-in.json."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from apiglimpse.sign_in import observe_sign_in

CASES = json.loads((Path(__file__).parents[3] / "packages/shared/fixtures/sign-in.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=str)
def test_gives_the_shared_word(case):
    user = SimpleNamespace(is_authenticated=True) if case.get("user") else None
    assert observe_sign_in(case["headers"], case.get("query", ""), user) == case["word"]


def test_a_visitor_object_is_not_a_user():
    assert observe_sign_in({}, "", SimpleNamespace(is_authenticated=False)) == "none"
