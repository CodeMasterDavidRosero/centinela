import os
import sys
import time
import json
import socket
import threading
from datetime import datetime
import tkinter as tk
import psutil
import socketio

from config import (
    DEFAULT_SERVER_URL,
    UDP_DISCOVERY_PORT,
    SHARED_AGENT_TOKEN,
    CAMERA_ENABLED,
    CAMERA_INDEX,
    CAMERA_MODEL_PATH,
    CAMERA_MODEL_SHA256,
    CAMERA_LABELS,
    CAMERA_MIN_CONFIDENCE,
    LOCATION_ENABLED,
    camera_transport_is_allowed,
    validate_agent_configuration,
    get_station_identity,
)
from privilege_manager import (
    acquire_single_instance,
    is_admin,
    ensure_admin_privileges,
    register_persistence_scheduled_task,
    CompanionWatchdog,
)
from toast_overlay import ToastManager
from lock_screen import SessionLockManager
from screen_capture import capture_screen_base64
from policy_enforcer import PolicyEnforcer
from infraction_monitor import InfractionMonitor
from camera_verification import CameraVerificationManager
from location_manager import WindowsLocationManager
from connection_state import ConnectionStateTracker


class CentinelaClientAgent:
    def __init__(self):
        self.identity = get_station_identity()
        self.server_url = DEFAULT_SERVER_URL
        self.remaining_seconds = 0
        self.session_timed = False
        self.connection_state = "DISCONNECTED"
        self.last_connect_error = ""
        self.reconnect_count = 0
        self.connection_tracker = ConnectionStateTracker()
        self.configuration_errors = validate_agent_configuration()

        # Raíz Tkinter oculta para gestionar overlays (Toasts y LockScreen) en el hilo principal
        self.root = tk.Tk()
        self.root.withdraw()

        self.toast_manager = ToastManager(self.root)
        self.lock_manager = SessionLockManager(
            self.root,
            on_request_time_callback=self.send_time_request,
            on_local_unlock_callback=self.on_local_pin_unlock,
        )
        self.policy_enforcer = PolicyEnforcer()
        self.policy_enforcer.apply_hosts_rules()

        self.infraction_monitor = InfractionMonitor(
            policy_enforcer=self.policy_enforcer,
            on_infraction_callback=self.emit_infraction,
            toast_manager=self.toast_manager,
        )

        self.camera_manager = None
        self.camera_transport_allowed = camera_transport_is_allowed(self.server_url)
        if CAMERA_ENABLED and self.camera_transport_allowed:
            self.camera_manager = CameraVerificationManager(
                root=self.root,
                station_id=self.identity["stationId"],
                camera_index=CAMERA_INDEX,
                model_path=CAMERA_MODEL_PATH,
                model_sha256=CAMERA_MODEL_SHA256,
                model_labels=CAMERA_LABELS,
                model_min_confidence=CAMERA_MIN_CONFIDENCE,
                on_result=self._emit_camera_result,
                on_audit=self._emit_privacy_audit,
            )

        self.location_manager = WindowsLocationManager(
            root=self.root,
            station_id=self.identity["stationId"],
            on_result=self._emit_location_result,
            on_audit=self._emit_privacy_audit,
        ) if LOCATION_ENABLED else None

        self.watchdog = CompanionWatchdog(on_tamper_callback=self.on_process_tamper)

        self.sio = socketio.Client(reconnection=True, reconnection_delay=2, reconnection_delay_max=10)
        self._register_socket_events()

    def _sync_connection_state(self):
        snapshot = self.connection_tracker.snapshot()
        self.connection_state = snapshot["connectionState"]
        self.last_connect_error = snapshot["lastConnectError"]
        self.reconnect_count = snapshot["reconnectCount"]

    def _register_socket_events(self):
        @self.sio.event
        def connect():
            self.connection_tracker.connected()
            self._sync_connection_state()
            payload = dict(self.identity)
            payload["isElevated"] = is_admin()
            payload["connectionState"] = self.connection_state
            payload["serverUrl"] = self.server_url
            payload["reconnectCount"] = self.reconnect_count
            self.sio.emit("agent:register", payload)
            self.toast_manager.show_toast(
                "Centinela Conectado",
                f"Estación {self.identity['stationId']} sincronizada con el Host central.",
                toast_type="info",
                duration_sec=4,
            )

        @self.sio.event
        def disconnect():
            self.connection_tracker.disconnected()
            self._sync_connection_state()

        @self.sio.on("cmd:toast")
        def on_cmd_toast(data):
            self.toast_manager.show_toast(
                title=data.get("title", "Mensaje del Administrador"),
                message=data.get("message", ""),
                toast_type=data.get("type", "info"),
                duration_sec=data.get("durationSeconds", 6),
            )

        @self.sio.on("cmd:session_lock")
        def on_cmd_lock(data):
            self.session_timed = False
            self.remaining_seconds = 0
            msg = data.get("message", "Estación bloqueada desde la consola central.")
            pin_hash = data.get("emergencyPinHash")
            self.lock_manager.lock(message=msg, pin_hash=pin_hash)

        @self.sio.on("cmd:session_unlock")
        def on_cmd_unlock(data):
            duration_min = int(data.get("durationMinutes") or 0)
            if duration_min > 0:
                self.remaining_seconds = duration_min * 60
                self.session_timed = True
                self.toast_manager.show_toast(
                    "Sesión Iniciada",
                    f"Tiempo asignado: {duration_min} minutos.",
                    toast_type="info",
                    duration_sec=5,
                )
            else:
                self.remaining_seconds = 0
                self.session_timed = False
                self.toast_manager.show_toast(
                    "Estación Desbloqueada",
                    "Sesión habilitada en modo libre.",
                    toast_type="info",
                    duration_sec=5,
                )
            self.lock_manager.unlock()

        @self.sio.on("cmd:session_add_time")
        def on_cmd_add_time(data):
            add_min = int(data.get("durationMinutes") or 0)
            if add_min > 0:
                self.remaining_seconds += add_min * 60
                self.session_timed = True
                if self.lock_manager.is_locked:
                    self.lock_manager.unlock()
                self.toast_manager.show_toast(
                    "Tiempo Recargado",
                    f"Se agregaron +{add_min} minutos a tu sesión actual.",
                    toast_type="info",
                    duration_sec=5,
                )

        @self.sio.on("cmd:screenshot")
        def on_cmd_screenshot(data):
            img_b64 = capture_screen_base64()
            if img_b64:
                self.sio.emit(
                    "agent:screenshot_result",
                    {
                        "stationId": self.identity["stationId"],
                        "hostname": self.identity["hostname"],
                        "timestamp": datetime.utcnow().isoformat() + "Z",
                        "reason": "MANUAL_REQUEST",
                        "imageBase64": img_b64,
                    },
                )

        @self.sio.on("cmd:policy_sync")
        def on_cmd_policy_sync(data):
            policy = data.get("policy", {})
            self.policy_enforcer.update_policy(policy)
            self.toast_manager.show_toast(
                "Políticas Actualizadas",
                "Las reglas de seguridad y control de acceso se han actualizado.",
                toast_type="info",
                duration_sec=4,
            )

        @self.sio.on("cmd:camera_request")
        def on_cmd_camera_request(data):
            if self.camera_manager is None or not camera_transport_is_allowed(self.server_url):
                self._emit_privacy_audit("CAMERA_DENIED", {
                    "sessionId": data.get("sessionId"),
                    "reason": "CAMERA_DISABLED_BY_LOCAL_POLICY"
                    if not CAMERA_ENABLED
                    else "CAMERA_TRANSPORT_NOT_SECURE",
                })
                return
            self.camera_manager.request_session(
                session_id=str(data.get("sessionId", "")),
                requested_by=str(data.get("requestedBy", "admin")),
            )

        @self.sio.on("cmd:camera_cancel")
        def on_cmd_camera_cancel(data):
            if self.camera_manager is not None:
                self.camera_manager.cancel("REMOTE_CANCEL")

        @self.sio.on("cmd:location_request")
        def on_cmd_location_request(data):
            if self.location_manager is None or not camera_transport_is_allowed(self.server_url):
                self._emit_privacy_audit("LOCATION_DENIED", {
                    "requestId": data.get("requestId"),
                    "reason": "LOCATION_DISABLED_BY_LOCAL_POLICY"
                    if self.location_manager is None
                    else "LOCATION_TRANSPORT_NOT_SECURE",
                })
                return
            self.location_manager.request_reading(
                request_id=str(data.get("requestId", "")),
                requested_by=str(data.get("requestedBy", "admin")),
            )

    def emit_infraction(self, infraction_data: dict):
        payload = {
            "stationId": self.identity["stationId"],
            "hostname": self.identity["hostname"],
            "ipAddress": self.identity["ipAddress"],
            "windowsUser": self.identity["windowsUser"],
            **infraction_data,
        }
        if self.sio.connected:
            try:
                self.sio.emit("agent:infraction", payload)
            except Exception:
                pass

    def _emit_camera_result(self, result: dict):
        if self.sio.connected:
            self.sio.emit("agent:camera_result", result)

    def _emit_privacy_audit(self, action: str, details: dict):
        payload = {
            "stationId": self.identity["stationId"],
            "hostname": self.identity["hostname"],
            "windowsUser": self.identity["windowsUser"],
            "action": action,
            "details": details,
            "timestamp": datetime.utcnow().isoformat() + "Z",
        }
        if self.sio.connected:
            try:
                self.sio.emit("agent:privacy_audit", payload)
            except Exception:
                pass

    def _emit_location_result(self, result: dict):
        if self.sio.connected:
            try:
                self.sio.emit("agent:location_result", result)
            except Exception:
                pass

    def on_process_tamper(self, tool_name: str, cmdline: str):
        screenshot = capture_screen_base64()
        self.emit_infraction({
            "category": "PROCESS_TAMPER",
            "severity": "CRITICAL",
            "matchedRule": f"Tamper attempt via {tool_name}",
            "windowTitle": cmdline,
            "processName": tool_name,
            "actionTaken": "PROCESO_ATACANTE_BLOQUEADO",
            "timestamp": datetime.utcnow().isoformat() + "Z",
            "screenshotBase64": screenshot,
        })

    def send_time_request(self):
        if self.sio.connected:
            self.sio.emit(
                "agent:time_request",
                {
                    "stationId": self.identity["stationId"],
                    "hostname": self.identity["hostname"],
                    "windowsUser": self.identity["windowsUser"],
                    "timestamp": datetime.utcnow().isoformat() + "Z",
                },
            )

    def on_local_pin_unlock(self):
        self.session_timed = False
        self.remaining_seconds = 0
        self.toast_manager.show_toast(
            "Desbloqueo Local",
            "Estación desbloqueada mediante PIN de emergencia.",
            toast_type="warn",
            duration_sec=4,
        )

    def _session_countdown_loop(self):
        warned_5m = False
        warned_1m = False
        while True:
            if self.session_timed and not self.lock_manager.is_locked:
                if self.remaining_seconds > 0:
                    self.remaining_seconds -= 1
                    if self.remaining_seconds == 300 and not warned_5m:
                        warned_5m = True
                        self.toast_manager.show_toast(
                            "Aviso de Tiempo",
                            "Quedan 5 minutos de sesión. Solicita recarga si necesitas más tiempo.",
                            toast_type="warn",
                            duration_sec=7,
                        )
                    elif self.remaining_seconds == 60 and not warned_1m:
                        warned_1m = True
                        self.toast_manager.show_toast(
                            "Último Minuto",
                            "Queda 1 minuto antes del bloqueo automático de la estación.",
                            toast_type="alert",
                            duration_sec=8,
                        )
                else:
                    self.session_timed = False
                    warned_5m = False
                    warned_1m = False
                    self.lock_manager.lock("Tu tiempo de sesión ha terminado. Gracias por tu visita.")
            else:
                if self.remaining_seconds > 300:
                    warned_5m = False
                if self.remaining_seconds > 60:
                    warned_1m = False
            time.sleep(1)

    def _heartbeat_loop(self):
        while True:
            if self.sio.connected:
                status = "LOCKED" if self.lock_manager.is_locked else ("IN_SESSION" if self.session_timed else "ONLINE")
                policy = self.policy_enforcer.current_policy
                hb = {
                    "stationId": self.identity["stationId"],
                    "hostname": self.identity["hostname"],
                    "ipAddress": self.identity["ipAddress"],
                    "windowsUser": self.identity["windowsUser"],
                    "status": status,
                    "remainingSeconds": self.remaining_seconds,
                    "cpuPercent": psutil.cpu_percent(interval=None),
                    "ramPercent": psutil.virtual_memory().percent,
                    "activeWindowTitle": self.infraction_monitor.last_window_title,
                    "activeProcessName": self.infraction_monitor.last_process_name,
                    "policyAdultBlocked": bool(policy.get("blockAdult", True)),
                    "policyPurchasesBlocked": bool(policy.get("blockPurchases", True)),
                    "policyStrictMode": bool(policy.get("strictMode", True)),
                    "connectionState": self.connection_state,
                    "serverUrl": self.server_url,
                    "lastConnectError": self.last_connect_error,
                    "reconnectCount": self.reconnect_count,
                    "timestamp": datetime.utcnow().isoformat() + "Z",
                }
                try:
                    self.sio.emit("agent:heartbeat", hb)
                except Exception:
                    pass
            time.sleep(4)

    def _udp_discovery_listener(self):
        """Escucha anuncios UDP del servidor Centinela en la LAN para autoconectarse."""
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("", UDP_DISCOVERY_PORT))
        except Exception:
            return
        while True:
            try:
                data, addr = sock.recvfrom(1024)
                msg = json.loads(data.decode("utf-8"))
                if msg.get("service") == "CENTINELA_HOST" and msg.get("url"):
                    discovered_url = msg["url"]
                    if discovered_url != self.server_url and not self.sio.connected:
                        self.server_url = discovered_url
            except Exception:
                pass

    def _socket_connect_loop(self):
        while True:
            if self.configuration_errors:
                self.connection_tracker.disconnected(",".join(self.configuration_errors))
                self._sync_connection_state()
                time.sleep(5)
                continue
            if not self.sio.connected:
                try:
                    self.sio.connect(
                        self.server_url,
                        headers={"x-centinela-token": SHARED_AGENT_TOKEN},
                        wait_timeout=5,
                    )
                except Exception as exc:
                    self.connection_tracker.reconnecting(type(exc).__name__)
                    self._sync_connection_state()
            time.sleep(5)

    def run(self):
        ensure_admin_privileges()
        if not acquire_single_instance():
            return
        if self.configuration_errors:
            self.toast_manager.show_toast(
                "Configuración incompleta",
                "; ".join(self.configuration_errors),
                toast_type="alert",
                duration_sec=10,
            )
        register_persistence_scheduled_task()
        self.watchdog.start()
        self.infraction_monitor.start()

        threading.Thread(target=self._udp_discovery_listener, daemon=True).start()
        threading.Thread(target=self._socket_connect_loop, daemon=True).start()
        threading.Thread(target=self._session_countdown_loop, daemon=True).start()
        threading.Thread(target=self._heartbeat_loop, daemon=True).start()

        self.root.mainloop()


if __name__ == "__main__":
    agent = CentinelaClientAgent()
    agent.run()
