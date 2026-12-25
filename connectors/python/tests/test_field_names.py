"""Data used as a field name: packages/shared/fixtures/field-names.json."""

import json
from pathlib import Path

import pytest

from apiglimpse.redaction import shape_body
from apiglimpse.words import FIELD_WORDS

FIXTURE = json.loads((Path(__file__).parents[3] / "packages/shared/fixtures/field-names.json").read_text())


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=lambda case: ",".join(case["object"]))
def test_data_used_as_a_field_name_never_leaves_the_app(case):
    assert set(shape_body(dict.fromkeys(case["object"], 1))["properties"]) == set(case["sent"])


def test_the_word_list_is_the_shared_one():
    assert FIELD_WORDS.split() == FIXTURE["words"].split()
