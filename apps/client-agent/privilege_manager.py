import os
import sys
import time
import ctypes
import subprocess
import threading

_single_instance_handle = None


def acquire_single_instance() -> bool:
    """Guarantee that only one elevated Centinela agent runs per Windows session."""
    global _single_instance_handle
    if os.name != "nt":
        return True

    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
        kernel32.CloseHandle.restype = ctypes.c_bool

        handle = kernel32.CreateMutexW(None, False, "Global\\CentinelaAgentSingleInstance")
        if not handle:
            return True

        if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
            kernel32.CloseHandle(handle)
            return False

        _single_instance_handle = handle
        return True
    except Exception:
        # A mutex failure must not prevent the agent from starting.
        return True

def is_admin() -> bool:
    if os.name != "nt":
        return os.geteuid() == 0
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False

def ensure_admin_privileges():
    if os.name != "nt":
        return True
    if is_admin():
        return True
    # Relanzar el ejecutable solicitando elevacion UAC ("runas")
    executable = sys.executable
    params = " ".join([f'"{arg}"' for arg in sys.argv])
    try:
        ctypes.windll.shell32.ShellExecuteW(None, "runas", executable, params, None, 1)
        sys.exit(0)
    except Exception as e:
        print(f"[Centinela] Error solicitando elevacion UAC: {e}")
        return False

def set_task_manager_disabled(disabled: bool):
    if os.name != "nt":
        return
    try:
        import winreg
        key_path = r"Software\Microsoft\Windows\CurrentVersion\Policies\System"
        key = winreg.CreateKeyEx(
            winreg.HKEY_CURRENT_USER,
            key_path,
            0,
            winreg.KEY_SET_VALUE
        )
        if disabled:
            winreg.SetValueEx(key, "DisableTaskMgr", 0, winreg.REG_DWORD, 1)
        else:
            try:
                winreg.DeleteValue(key, "DisableTaskMgr")
            except FileNotFoundError:
                pass
        winreg.CloseKey(key)
    except Exception as e:
        print(f"[Centinela] No se pudo modificar DisableTaskMgr: {e}")

def register_persistence_scheduled_task():
    if os.name != "nt" or not is_admin():
        return
    exe_path = os.path.abspath(sys.argv[0])
    task_name = "CentinelaSystemAgent"
    cmd = [
        "schtasks", "/Create",
        "/TN", task_name,
        "/TR", f'"{exe_path}"',
        "/SC", "ONLOGON",
        "/RL", "HIGHEST",
        "/F"
    ]
    try:
        subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000)
    except Exception:
        pass

class CompanionWatchdog:
    """
    Vigila que ningún proceso externo o intento de cierre no autorizado detenga el agente.
    Si detecta herramientas de manipulación o intentos de cierre, emite una infracción crítica.
    """
    def __init__(self, on_tamper_callback=None):
        self.on_tamper_callback = on_tamper_callback
        self._running = False

    def start(self):
        if self._running:
            return
        self._running = True
        t = threading.Thread(target=self._watch_loop, daemon=True)
        t.start()

    def _watch_loop(self):
        import psutil
        suspicious_killers = {"processhacker.exe", "procexp.exe", "procexp64.exe", "taskkill.exe"}
        while self._running:
            try:
                for proc in psutil.process_iter(["name", "cmdline"]):
                    pname = (proc.info.get("name") or "").lower()
                    cmdline = " ".join(proc.info.get("cmdline") or []).lower()
                    if pname in suspicious_killers and "centinela" in cmdline:
                        try:
                            proc.kill()
                        except Exception:
                            pass
                        if self.on_tamper_callback:
                            self.on_tamper_callback(pname, cmdline)
            except Exception:
                pass
            time.sleep(1.0)
