"""One-shot, consent-based Windows Location access.

The manager never subscribes to PositionChanged and never keeps a local history.
Each reading requires an in-app confirmation and Windows permission is checked
before the official Geolocator API is used.
"""

import asyncio
import threading
from datetime import datetime, timezone
from typing import Callable, Optional

import tkinter as tk
from tkinter import messagebox

try:
    from winrt.windows.devices.geolocation import Geolocator
except ImportError:  # pragma: no cover - only available on Windows builds
    Geolocator = None


class WindowsLocationManager:
    def __init__(
        self,
        root: tk.Tk,
        station_id: str,
        on_result: Callable[[dict], None],
        on_audit: Callable[[str, dict], None],
    ):
        self.root = root
        self.station_id = station_id
        self.on_result = on_result
        self.on_audit = on_audit
        self._active = False
        self._request_id: Optional[str] = None

    @property
    def active(self) -> bool:
        return self._active

    def request_reading(self, request_id: str, requested_by: str) -> bool:
        if self._active:
            return False
        self.root.after(0, lambda: self._ask_consent(request_id, requested_by))
        return True

    def _ask_consent(self, request_id: str, requested_by: str) -> None:
        if self._active:
            return
        approved = messagebox.askyesno(
            "Centinela: autorización de ubicación",
            f"Equipo: {self.station_id}\n\n"
            "Se solicitará una lectura única de ubicación de Windows.\n"
            "La ubicación no se mantendrá en historial local ni se leerá de forma continua.\n\n"
            "¿Autorizas esta lectura?",
            parent=self.root,
        )
        self.on_audit("LOCATION_CONSENT", {"requestId": request_id, "approved": approved})
        if not approved:
            return
        self._active = True
        self._request_id = request_id
        self.root.after(0, lambda: self._request_windows_permission(request_id, requested_by))

    def _request_windows_permission(self, request_id: str, requested_by: str) -> None:
        if Geolocator is None:
            self._finish_error(request_id, "WINRT_LOCATION_NOT_INSTALLED")
            return
        try:
            access_status = asyncio.run(Geolocator.request_access_async())
            status_text = str(access_status)
            allowed = "allowed" in status_text.lower()
            self.on_audit(
                "LOCATION_PERMISSION",
                {"requestId": request_id, "status": status_text, "allowed": allowed},
            )
            if not allowed:
                self._finish_error(request_id, "WINDOWS_LOCATION_PERMISSION_DENIED")
                return
            threading.Thread(
                target=self._read_position_worker,
                args=(request_id, requested_by),
                daemon=True,
            ).start()
        except Exception as exc:
            self._finish_error(request_id, type(exc).__name__)

    def _read_position_worker(self, request_id: str, requested_by: str) -> None:
        try:
            reading = asyncio.run(self._read_position_async())
            reading.update(
                {
                    "requestId": request_id,
                    "stationId": self.station_id,
                    "requestedBy": requested_by,
                    "source": "WINDOWS_LOCATION",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
            )
            self.on_result(reading)
            self.on_audit("LOCATION_RESULT", {"requestId": request_id, "accuracyMeters": reading.get("accuracyMeters")})
        except Exception as exc:
            self._finish_error(request_id, type(exc).__name__)
        finally:
            self._active = False
            self._request_id = None

    async def _read_position_async(self) -> dict:
        locator = Geolocator()
        locator.desired_accuracy_in_meters = 100
        position = await locator.get_geoposition_async()
        coordinate = position.coordinate
        point = coordinate.point.position
        accuracy = coordinate.accuracy
        return {
            "latitude": float(point.latitude),
            "longitude": float(point.longitude),
            "accuracyMeters": float(accuracy) if accuracy is not None else None,
        }

    def _finish_error(self, request_id: str, reason: str) -> None:
        self.on_audit("LOCATION_ERROR", {"requestId": request_id, "reason": reason})
        self._active = False
        self._request_id = None
