"""Optional in-memory environmental classifier.

The adapter is deliberately fail-closed: without an approved ONNX model,
labels, or a sufficiently consistent prediction it returns INDETERMINADO.
Frames are never written to disk or returned from this module.
"""

from collections import defaultdict
import hashlib
from pathlib import Path
from typing import Iterable

try:
    import cv2  # type: ignore
except ImportError:  # pragma: no cover - optional until camera use is enabled
    cv2 = None


ALLOWED_CATEGORIES = {
    "AULA",
    "EXTERIOR",
    "INTERIOR_NO_CLASIFICADO",
    "INDETERMINADO",
}


class LocalEnvironmentalClassifier:
    def __init__(
        self,
        model_path: str = "",
        labels: Iterable[str] = (),
        min_confidence: float = 0.70,
        input_size: int = 224,
        expected_sha256: str = "",
    ):
        self.model_path = model_path
        self.labels = tuple(label.strip().upper() for label in labels if label.strip())
        self.min_confidence = max(0.0, min(1.0, float(min_confidence)))
        self.input_size = max(32, int(input_size))
        self.expected_sha256 = expected_sha256.strip().lower()
        self.net = None
        if cv2 is None or not model_path or not self.labels:
            return
        if not Path(model_path).is_file():
            return
        if self.expected_sha256 and self._sha256(model_path) != self.expected_sha256:
            return
        try:
            self.net = cv2.dnn.readNetFromONNX(model_path)
        except Exception:
            self.net = None

    @property
    def ready(self) -> bool:
        return self.net is not None and bool(self.labels)

    def classify(self, frame) -> dict:
        if not self.ready or frame is None:
            return self._unknown()
        try:
            blob = cv2.dnn.blobFromImage(
                frame,
                scalefactor=1 / 255.0,
                size=(self.input_size, self.input_size),
                swapRB=True,
                crop=False,
            )
            self.net.setInput(blob)
            scores = self.net.forward().reshape(-1).tolist()
            if not scores:
                return self._unknown()
            index = max(range(len(scores)), key=scores.__getitem__)
            confidence = max(0.0, min(1.0, float(scores[index])))
            if index >= len(self.labels) or confidence < self.min_confidence:
                return self._unknown()
            category = self.labels[index]
            if category not in ALLOWED_CATEGORIES or category == "INDETERMINADO":
                return self._unknown()
            return {
                "classification": category,
                "confidence": confidence,
                "evidenceAuthorized": False,
            }
        except Exception:
            return self._unknown()

    def aggregate(self, observations: Iterable[dict]) -> dict:
        if not self.ready:
            return self._unknown()
        grouped = defaultdict(list)
        for observation in observations:
            category = observation.get("classification")
            if category in ALLOWED_CATEGORIES and category != "INDETERMINADO":
                grouped[category].append(float(observation.get("confidence", 0.0)))
        if not grouped:
            return self._unknown()
        category, confidences = max(grouped.items(), key=lambda item: (len(item[1]), sum(item[1]) / len(item[1])))
        if len(confidences) < 2:
            return self._unknown()
        return {
            "classification": category,
            "confidence": round(sum(confidences) / len(confidences), 4),
            "evidenceAuthorized": False,
        }

    @staticmethod
    def _unknown() -> dict:
        return {
            "classification": "INDETERMINADO",
            "confidence": 0.0,
            "evidenceAuthorized": False,
        }

    @staticmethod
    def _sha256(model_path: str) -> str:
        digest = hashlib.sha256()
        with open(model_path, "rb") as model_file:
            for chunk in iter(lambda: model_file.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()
