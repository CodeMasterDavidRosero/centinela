"""Regression test for the fail-closed local classifier adapter."""

from pathlib import Path
import sys


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps" / "client-agent"))
from local_classifier import LocalEnvironmentalClassifier  # noqa: E402


classifier = LocalEnvironmentalClassifier(model_path="", labels=("AULA",))
assert not classifier.ready
assert classifier.classify(None) == {
    "classification": "INDETERMINADO",
    "confidence": 0.0,
    "evidenceAuthorized": False,
}
assert classifier.aggregate([{"classification": "AULA", "confidence": 0.95}])["classification"] == "INDETERMINADO"
assert classifier.aggregate([
    {"classification": "AULA", "confidence": 0.80},
    {"classification": "AULA", "confidence": 0.90},
])["classification"] == "INDETERMINADO"

print("LOCAL_CLASSIFIER_FAIL_CLOSED_TEST_OK")
