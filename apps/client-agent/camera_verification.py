"""Consent-based, finite camera verification.

This module deliberately does not save frames, record audio, run at startup, or
attempt to hide the Windows camera indicator. A camera session starts only after
the local user approves a visible prompt and can be cancelled locally at any time.
"""

import threading
import time
from datetime import datetime, timezone
from typing import Callable, Optional

try:
    import cv2  # type: ignore
except ImportError:  # pragma: no cover - optional until camera use is enabled
    cv2 = None

import tkinter as tk
from tkinter import messagebox
from local_classifier import LocalEnvironmentalClassifier


class CameraVerificationManager:
    CAPTURE_COUNT = 6
    INTERVAL_SECONDS = 10
    SESSION_DURATION_SECONDS = (CAPTURE_COUNT - 1) * INTERVAL_SECONDS

    def __init__(
        self,
        root: tk.Tk,
        station_id: str,
        camera_index: int,
        on_result: Callable[[dict], None],
        on_audit: Callable[[str, dict], None],
        model_path: str = "",
        model_sha256: str = "",
        model_labels=(),
        model_min_confidence: float = 0.70,
    ):
        self.root = root
        self.station_id = station_id
        self.camera_index = camera_index
        self.classifier = LocalEnvironmentalClassifier(
            model_path=model_path,
            expected_sha256=model_sha256,
            labels=model_labels,
            min_confidence=model_min_confidence,
        )
        self.on_result = on_result
        self.on_audit = on_audit
        self._cancel_event = threading.Event()
        self._active = False
        self._session_id: Optional[str] = None
        self._overlay: Optional[tk.Toplevel] = None

    @property
    def active(self) -> bool:
        return self._active

    def request_session(self, session_id: str, requested_by: str) -> bool:
        """Schedule a visible local consent prompt on Tk's UI thread."""
        if self._active:
            return False
        self.root.after(0, lambda: self._ask_consent(session_id, requested_by))
        return True

    def cancel(self, reason: str = "LOCAL_CANCEL") -> None:
        if not self._active:
            return
        self._cancel_event.set()
        self.on_audit("CAMERA_CANCEL", {"sessionId": self._session_id, "reason": reason})

    def _ask_consent(self, session_id: str, requested_by: str) -> None:
        if self._active:
            return
        approved = messagebox.askyesno(
            "Centinela: autorización de cámara",
            f"Equipo: {self.station_id}\n"
            f"Duración aproximada: {self.SESSION_DURATION_SECONDS} segundos\n\n"
            "Se tomarán exactamente 6 capturas fijas, una cada 10 segundos, sin audio.\n"
            "No se guardarán ni transmitirán imágenes sin una autorización adicional.\n\n"
            "¿Autorizas iniciar la sesión?",
            parent=self.root,
        )
        if not approved:
            self.on_audit("CAMERA_CONSENT", {"sessionId": session_id, "approved": False})
            return
        self._active = True
        self._session_id = session_id
        self._cancel_event.clear()
        self.on_audit("CAMERA_CONSENT", {"sessionId": session_id, "approved": True})
        self._show_overlay()
        threading.Thread(target=self._capture_worker, args=(session_id, requested_by), daemon=True).start()

    def _show_overlay(self) -> None:
        overlay = tk.Toplevel(self.root)
        overlay.title("Centinela — cámara activa")
        overlay.attributes("-topmost", True)
        overlay.resizable(False, False)
        tk.Label(
            overlay,
            text="Verificación ambiental activa\nLa cámara está siendo utilizada de forma visible.",
            padx=24,
            pady=12,
        ).pack()
        tk.Button(overlay, text="Cancelar ahora", command=self.cancel).pack(pady=(0, 12))
        overlay.protocol("WM_DELETE_WINDOW", self.cancel)
        self._overlay = overlay

    def _close_overlay(self) -> None:
        if self._overlay is not None:
            self._overlay.destroy()
            self._overlay = None

    def _capture_worker(self, session_id: str, requested_by: str) -> None:
        captured = 0
        camera = None
        observations = []
        try:
            if cv2 is None:
                self.on_audit("CAMERA_ERROR", {"sessionId": session_id, "reason": "OPENCV_NOT_INSTALLED"})
                return
            camera = cv2.VideoCapture(self.camera_index, cv2.CAP_DSHOW)
            if not camera.isOpened():
                self.on_audit("CAMERA_ERROR", {"sessionId": session_id, "reason": "CAMERA_UNAVAILABLE"})
                return

            for index in range(self.CAPTURE_COUNT):
                if self._cancel_event.is_set():
                    return
                ok, frame = camera.read()
                if not ok:
                    self.on_audit("CAMERA_ERROR", {"sessionId": session_id, "reason": "FRAME_CAPTURE_FAILED", "index": index})
                    return
                observations.append(self.classifier.classify(frame))
                # The frame is intentionally discarded: no file, buffer upload, or image evidence.
                captured += 1
                if index < self.CAPTURE_COUNT - 1 and self._cancel_event.wait(self.INTERVAL_SECONDS):
                    return

            classification = self.classifier.aggregate(observations)
            self.on_result({
                    "sessionId": session_id,
                    "stationId": self.station_id,
                    "requestedBy": requested_by,
                    **classification,
                    "capturedCount": captured,
                    "capturedAt": datetime.now(timezone.utc).isoformat(),
                })
            self.on_audit("CAMERA_COMPLETE", {"sessionId": session_id, "capturedCount": captured})
        finally:
            if camera is not None:
                camera.release()
            self._active = False
            self._session_id = None
            self.root.after(0, self._close_overlay)
