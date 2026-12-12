import os
import time
import threading
from datetime import datetime
import psutil
from screen_capture import capture_screen_base64

def get_active_window_info():
    """
    Obtiene el título de la ventana en primer plano, su HWND y el proceso ejecutable en Windows.
    """
    if os.name != "nt":
        return "", "", None
    try:
        import win32gui
        import win32process
        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return "", "", None
        title = win32gui.GetWindowText(hwnd) or ""
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        proc_name = ""
        if pid and pid > 0:
            try:
                proc_name = psutil.Process(pid).name()
            except Exception:
                proc_name = ""
        return title, proc_name, hwnd
    except Exception:
        return "", "", None

def close_offending_window(hwnd, proc_name: str):
    if os.name != "nt" or not hwnd:
        return
    try:
        import win32gui
        import win32con
        # Si es navegador web, enviamos Ctrl+W para cerrar la pestaña infractora o WM_CLOSE
        browsers = {"chrome.exe", "msedge.exe", "brave.exe", "firefox.exe", "opera.exe"}
        if (proc_name or "").lower() in browsers:
            try:
                import keyboard
                keyboard.send("ctrl+w")
                return
            except Exception:
                pass
        win32gui.PostMessage(hwnd, win32con.WM_CLOSE, 0, 0)
    except Exception:
        pass

class InfractionMonitor:
    """
    Capas 2 y 3 de protección:
    Inspecciona cada 500ms la ventana activa y la lista de procesos.
    Detecta intentos de acceso a contenido adulto, pasarelas de compra o aplicaciones prohibidas,
    toma captura de pantalla de evidencia, aplica cierre preventivo en modo estricto y reporta al Host.
    """
    def __init__(self, policy_enforcer, on_infraction_callback, toast_manager):
        self.policy_enforcer = policy_enforcer
        self.on_infraction_callback = on_infraction_callback
        self.toast_manager = toast_manager
        self._running = False
        self._cooldowns = {}  # Evita inundar el servidor por la misma ventana cada 500ms
        self.last_window_title = ""
        self.last_process_name = ""

    def start(self):
        if self._running:
            return
        self._running = True
        t = threading.Thread(target=self._inspect_loop, daemon=True)
        t.start()

    def _can_trigger(self, key: str, cooldown_sec: int = 8) -> bool:
        now = time.time()
        last = self._cooldowns.get(key, 0)
        if now - last >= cooldown_sec:
            self._cooldowns[key] = now
            return True
        return False

    def _inspect_loop(self):
        while self._running:
            try:
                policy = self.policy_enforcer.current_policy
                strict = policy.get("strictMode", True)

                title, proc_name, hwnd = get_active_window_info()
                self.last_window_title = title
                self.last_process_name = proc_name
                title_lower = title.lower()

                # 1. Verificar contenido adulto en ventana activa
                if policy.get("blockAdult", True) and title_lower:
                    for kw in policy.get("adultKeywords", []):
                        kw_l = kw.strip().lower()
                        if kw_l and kw_l in title_lower:
                            if self._can_trigger(f"ADULT:{kw_l}"):
                                screenshot = capture_screen_base64()
                                action_taken = "VENTANA_CERRADA" if strict else "ALERTADO"
                                if strict:
                                    close_offending_window(hwnd, proc_name)
                                self.toast_manager.show_toast(
                                    "Política de Contenido Adulto",
                                    f"Se ha bloqueado y reportado el acceso a contenido restringido ({kw}).",
                                    toast_type="alert",
                                    duration_sec=6
                                )
                                self.on_infraction_callback({
                                    "category": "ADULT_CONTENT",
                                    "severity": "CRITICAL",
                                    "matchedRule": kw,
                                    "windowTitle": title,
                                    "processName": proc_name or "Browser",
                                    "actionTaken": action_taken,
                                    "timestamp": datetime.utcnow().isoformat() + "Z",
                                    "screenshotBase64": screenshot
                                })
                            break

                # 2. Verificar intento de compra / pasarela de pago
                if policy.get("blockPurchases", True) and title_lower:
                    for kw in policy.get("purchaseKeywords", []):
                        kw_l = kw.strip().lower()
                        if kw_l and kw_l in title_lower:
                            if self._can_trigger(f"PURCHASE:{kw_l}"):
                                screenshot = capture_screen_base64()
                                action_taken = "TRANSACCION_BLOQUEADA" if strict else "ALERTADO"
                                if strict:
                                    close_offending_window(hwnd, proc_name)
                                self.toast_manager.show_toast(
                                    "Control de Compras y Pagos",
                                    f"Las compras y pasarelas de pago están deshabilitadas en esta estación ({kw}).",
                                    toast_type="warn",
                                    duration_sec=6
                                )
                                self.on_infraction_callback({
                                    "category": "PURCHASE_ATTEMPT",
                                    "severity": "HIGH",
                                    "matchedRule": kw,
                                    "windowTitle": title,
                                    "processName": proc_name or "Browser",
                                    "actionTaken": action_taken,
                                    "timestamp": datetime.utcnow().isoformat() + "Z",
                                    "screenshotBase64": screenshot
                                })
                            break

                # 3. Verificar procesos prohibidos (VPNs/Proxies/CheatEngine)
                forbidden = {p.lower() for p in policy.get("forbiddenProcesses", [])}
                if forbidden:
                    for proc in psutil.process_iter(["name"]):
                        pname = (proc.info.get("name") or "").lower()
                        if pname in forbidden and self._can_trigger(f"PROC:{pname}", cooldown_sec=10):
                            screenshot = capture_screen_base64()
                            if strict:
                                try:
                                    proc.kill()
                                except Exception:
                                    pass
                            self.toast_manager.show_toast(
                                "Aplicación No Permitida",
                                f"El ejecutable {pname} no está autorizado en esta estación.",
                                toast_type="alert",
                                duration_sec=6
                            )
                            self.on_infraction_callback({
                                "category": "FORBIDDEN_APP",
                                "severity": "HIGH",
                                "matchedRule": pname,
                                "windowTitle": title or pname,
                                "processName": pname,
                                "actionTaken": "PROCESO_TERMINADO" if strict else "ALERTADO",
                                "timestamp": datetime.utcnow().isoformat() + "Z",
                                "screenshotBase64": screenshot
                            })
            except Exception as e:
                print(f"[Centinela] Error en bucle de inspección: {e}")

            time.sleep(0.5)
