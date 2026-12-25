"""Data used as a field name: packages/shared/fixtures/field-names.json."""

import json
from pathlib import Path

import pytest

from apiglimpse._common import resolve_caller
from apiglimpse.envelope import create_sample
from apiglimpse.redaction import shape_body
from apiglimpse.words import CONTENT_TYPES, FIELD_WORDS, HEADER_WORDS, METHODS

FIXTURES = Path(__file__).parents[3] / "packages/shared/fixtures"
FIXTURE = json.loads((FIXTURES / "field-names.json").read_text())
LABELS = json.loads((FIXTURES / "labels.json").read_text())


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=lambda case: ",".join(case["object"]))
def test_data_used_as_a_field_name_never_leaves_the_app(case):
    assert set(shape_body(dict.fromkeys(case["object"], 1))["properties"]) == set(case["sent"])


def test_the_word_list_is_the_shared_one():
    assert FIELD_WORDS.split() == FIXTURE["words"].split()


def test_a_name_we_do_not_know_is_sent_once_it_keeps_coming_back():
    for step in FIXTURE["requests"]:
        for _ in range(step["times"]):
            sample = create_sample(route=step["endpoint"], status_code=200, response_body=step["body"])
        shape = sample["response"]["bodyShape"]
        properties = shape.get("items", [shape])[0]["properties"]
        assert set(properties) == set(step["sent"]), step["why"]
        if "format" in step:
            assert properties["{key}"]["format"] == step["format"], step["why"]


def test_of_what_a_caller_can_write_in_headers_only_labels_on_a_list_are_sent():
    for ours, theirs in ((METHODS, "methods"), (CONTENT_TYPES, "contentTypeList"), (HEADER_WORDS, "headerWords")):
        assert ours.split() == LABELS[theirs].split()
    for case in LABELS["methodCases"]:
        assert create_sample(method=case["value"])["method"] == case["sent"], case
    for case in LABELS["serviceNames"]:
        headers = {"X-Service-Name": case["value"], "X-Client-Name": "checkout"}
        assert resolve_caller(headers, None, LABELS["callers"])["serviceName"] == case["sent"], case
        assert resolve_caller(headers, None)["serviceName"] is None, case
    for case in LABELS["contentTypes"]:
        request = create_sample(request_headers={"Content-Type": case["value"]})["request"]
        assert request["contentType"] == request["headers"].get("content-type") == case["sent"], case
    for case in LABELS["headerNames"]:
        names = create_sample(request_headers={case["value"]: "1"})["request"]["headerNames"]
        assert names == ([case["sent"]] if case["sent"] else []), case
