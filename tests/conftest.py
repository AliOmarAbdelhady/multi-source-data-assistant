"""Reusable scripted completions for offline tests."""

from unittest.mock import Mock

import pytest


@pytest.fixture
def fake():
    def scripted(*replies):
        return Mock(side_effect=replies)
    return scripted


@pytest.fixture
def verdict():
    import json

    def make(target="none", score=8, decision=None, sufficient=True, feedback="check the date",
             review="The evidence was checked."):
        return json.dumps(dict(
            evidence_review=review, evidence_sufficient=sufficient,
            relevance=8, correctness=8, completeness=8, evidence_support=8, score=score,
            decision=decision or ("Approved" if target == "none" else "Rejected"),
            feedback=feedback, suggestions=["include dates"], retry_target=target,
        ))
    return make


def pytest_addoption(parser):
    parser.addoption("--live", action="store_true", help="allow the live NovaCart provider checks")
