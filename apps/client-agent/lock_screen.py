import os
import hashlib
import tkinter as tk
from config import DEFAULT_EMERGENCY_PIN_HASH
from privilege_manager import set_task_manager_disabled

class SessionLockManager:
    """
    Pantalla de Bloqueo de Sesión Kiosco / Cibercafé.
    - Cubre la pantalla completa (-fullscreen, -topmost, sin bordes).
    - Silencia el audio maestro del sistema.
    - Bloquea Administrador de Tareas y atajos del sistema (Alt+Tab, Win, Alt+F4).
    - Permite desbloqueo de emergencia mediante PIN SHA-256 o solicitud de tiempo al Host.
    """
    def __init__(self, root: tk.Tk, on_request_time_callback=None, on_local_unlock_callback=None):
        self.root = root
        self.on_request_time_callback = on_request_time_callback
        self.on_local_unlock_callback = on_local_unlock_callback
        self.is_locked = False
        self.lock_window = None
        self.emergency_pin_hash = DEFAULT_EMERGENCY_PIN_HASH
        self.custom_message = "Tiempo de sesión finalizado. Solicita recarga al administrador."
        self._keyboard_hooks = []

    def lock(self, message: str = None, pin_hash: str = None):
        if message:
            self.custom_message = message
        if pin_hash:
            self.emergency_pin_hash = pin_hash
        self.root.after(0, self._apply_lock)

    def unlock(self):
        self.root.after(0, self._remove_lock)

    def _set_system_audio_mute(self, mute: bool):
        if os.name != "nt":
            return
        try:
            from ctypes import cast, POINTER
            from comtypes import CLSCTX_ALL
            from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume
            devices = AudioUtilities.GetSpeakers()
            interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
            volume = cast(interface, POINTER(IAudioEndpointVolume))
            volume.SetMute(1 if mute else 0, None)
        except Exception:
            pass

    def _engage_keyboard_shield(self, engage: bool):
        try:
            import keyboard
            if engage:
                for key_combo in ["alt+tab", "alt+f4", "win", "left windows", "right windows", "ctrl+esc", "ctrl+shift+esc"]:
                    try:
                        h = keyboard.block_key(key_combo)
                        self._keyboard_hooks.append(h)
                    except Exception:
                        pass
            else:
                keyboard.unhook_all()
                self._keyboard_hooks.clear()
        except Exception:
            pass

    def _apply_lock(self):
        if self.is_locked and self.lock_window is not None:
            return
        self.is_locked = True
        set_task_manager_disabled(True)
        self._set_system_audio_mute(True)
        self._engage_keyboard_shield(True)

        win = tk.Toplevel(self.root)
        self.lock_window = win
        win.title("Centinela - Estación Bloqueada")
        win.configure(bg="#090D16")
        win.overrideredirect(True)
        win.attributes("-topmost", True)

        # Cubrir todo el espacio virtual de monitores conectados
        screen_w = win.winfo_screenwidth()
        screen_h = win.winfo_screenheight()
        win.geometry(f"{screen_w}x{screen_h}+0+0")
        win.protocol("WM_DELETE_WINDOW", lambda: None)

        card = tk.Frame(win, bg="#111827", bd=2, relief="flat", padx=48, pady=40)
        card.place(relx=0.5, rely=0.5, anchor="center")

        badge = tk.Label(
            card,
            text=" ⚡ CENTINELA CYBER & SECURITY GUARD ",
            bg="#7F48FF",
            fg="#FFFFFF",
            font=("Segoe UI", 10, "bold"),
            padx=10,
            pady=4
        )
        badge.pack(pady=(0, 16))

        title = tk.Label(
            card,
            text="ESTACIÓN BLOQUEADA",
            bg="#111827",
            fg="#F8FAFC",
            font=("Segoe UI", 28, "bold")
        )
        title.pack(pady=(0, 10))

        subtitle = tk.Label(
            card,
            text=self.custom_message,
            bg="#111827",
            fg="#94A3B8",
            wraplength=520,
            justify="center",
            font=("Segoe UI", 12)
        )
        subtitle.pack(pady=(0, 28))

        req_btn = tk.Button(
            card,
            text="🔔 Solicitar Tiempo al Administrador",
            bg="#32F5B6",
            fg="#090D16",
            activebackground="#10B981",
            font=("Segoe UI", 11, "bold"),
            relief="flat",
            padx=20,
            pady=10,
            cursor="hand2",
            command=self._handle_request_time
        )
        req_btn.pack(pady=(0, 26))

        pin_frame = tk.Frame(card, bg="#111827")
        pin_frame.pack()

        pin_lbl = tk.Label(
            pin_frame,
            text="PIN de Desbloqueo Administrador:",
            bg="#111827",
            fg="#64748B",
            font=("Segoe UI", 9)
        )
        pin_lbl.pack(side="left", padx=(0, 8))

        self.pin_entry = tk.Entry(
            pin_frame,
            show="•",
            bg="#1E293B",
            fg="#F8FAFC",
            insertbackground="#F8FAFC",
            relief="flat",
            width=12,
            font=("Segoe UI", 11)
        )
        self.pin_entry.pack(side="left", padx=(0, 8))

        unlock_btn = tk.Button(
            pin_frame,
            text="Desbloquear",
            bg="#334155",
            fg="#F8FAFC",
            relief="flat",
            font=("Segoe UI", 9, "bold"),
            padx=12,
            pady=4,
            command=self._verify_pin
        )
        unlock_btn.pack(side="left")

        self.status_feedback = tk.Label(
            card,
            text="",
            bg="#111827",
            fg="#EF4444",
            font=("Segoe UI", 9)
        )
        self.status_feedback.pack(pady=(12, 0))

        self._keep_on_top()

    def _keep_on_top(self):
        if self.is_locked and self.lock_window is not None:
            try:
                self.lock_window.lift()
                self.lock_window.attributes("-topmost", True)
                self.lock_window.focus_force()
            except Exception:
                pass
            self.root.after(500, self._keep_on_top)

    def _handle_request_time(self):
        if self.on_request_time_callback:
            self.on_request_time_callback()
        if self.status_feedback:
            self.status_feedback.configure(
                text="Solicitud enviada a la consola central. Espera confirmación.",
                fg="#32F5B6"
            )

    def _verify_pin(self):
        entered = self.pin_entry.get().strip()
        hashed = hashlib.sha256(entered.encode("utf-8")).hexdigest()
        if hashed == self.emergency_pin_hash:
            self._remove_lock()
            if self.on_local_unlock_callback:
                self.on_local_unlock_callback()
        else:
            self.status_feedback.configure(text="PIN incorrecto. Intento registrado.", fg="#EF4444")
            self.pin_entry.delete(0, tk.END)

    def _remove_lock(self):
        self.is_locked = False
        set_task_manager_disabled(False)
        self._set_system_audio_mute(False)
        self._engage_keyboard_shield(False)
        if self.lock_window is not None:
            try:
                self.lock_window.destroy()
            except Exception:
                pass
            self.lock_window = None
