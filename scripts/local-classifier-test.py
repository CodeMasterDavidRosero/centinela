"""Regression test for the fail-closed local classifier adapter."""

from pathlib import Path
import sys
import tempfile
from unittest.mock import Mock, patch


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

with tempfile.NamedTemporaryFile(mode="wb", delete=False) as model_file:
    model_file.write(b"approved-test-model")
    model_path = model_file.name

fake_net = Mock()
fake_net.forward.return_value.reshape.return_value.tolist.return_value = [0.10, 0.90]
fake_cv2 = Mock()
fake_cv2.dnn.readNetFromONNX.return_value = fake_net
fake_cv2.dnn.blobFromImage.return_value = object()
with patch("local_classifier.cv2", fake_cv2):
    approved = LocalEnvironmentalClassifier(
        model_path=model_path,
        expected_sha256=LocalEnvironmentalClassifier._sha256(model_path),
        labels=("AULA", "EXTERIOR"),
    )
    assert approved.ready
    assert approved.classify(object())["classification"] == "EXTERIOR"
    assert approved.aggregate([
        {"classification": "EXTERIOR", "confidence": 0.90},
        {"classification": "EXTERIOR", "confidence": 0.92},
    ])["classification"] == "EXTERIOR"
    rejected = LocalEnvironmentalClassifier(
        model_path=model_path,
        expected_sha256="0" * 64,
        labels=("AULA", "EXTERIOR"),
    )
    assert not rejected.ready

print("LOCAL_CLASSIFIER_FAIL_CLOSED_TEST_OK")
