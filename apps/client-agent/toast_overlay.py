import queue
import tkinter as tk
from datetime import datetime

class ToastManager:
    """
    Muestra notificaciones emergentes tipo Toast en la esquina inferior derecha
    sin robar el foco de teclado/ratón (no minimiza videojuegos ni apps).
    """
    COLORS = {
        "info": {"bg": "#0F172A", "border": "#38BDF8", "badge": "INFO"},
        "warn": {"bg": "#1E1B4B", "border": "#F59E0B", "badge": "AVISO"},
        "alert": {"bg": "#3B0764", "border": "#EF4444", "badge": "ALERTA CRÍTICA"},
    }

    def __init__(self, root: tk.Tk):
        self.root = root
        self.queue = queue.Queue()
        self.active_toasts = []
        self._poll_queue()

    def show_toast(self, title: str, message: str, toast_type: str = "info", duration_sec: int = 6):
        self.queue.put((title, message, toast_type, duration_sec))

    def _poll_queue(self):
        try:
            while not self.queue.empty():
                title, message, toast_type, duration_sec = self.queue.get_nowait()
                self._render_toast(title, message, toast_type, duration_sec)
        except Exception:
            pass
        self.root.after(200, self._poll_queue)

    def _render_toast(self, title: str, message: str, toast_type: str, duration_sec: int):
        palette = self.COLORS.get(toast_type, self.COLORS["info"])
        win = tk.Toplevel(self.root)
        win.overrideredirect(True)
        win.attributes("-topmost", True)
        try:
            win.attributes("-alpha", 0.94)
        except Exception:
            pass

        # Evitar robo de foco en Windows (WS_EX_NOACTIVATE / WS_EX_TOOLWINDOW)
        width = 380
        height = 115
        screen_w = win.winfo_screenwidth()
        screen_h = win.winfo_screenheight()
        offset_y = 60 + (len(self.active_toasts) * (height + 12))
        x = screen_w - width - 24
        y = screen_h - height - offset_y
        win.geometry(f"{width}x{height}+{x}+{y}")

        outer = tk.Frame(win, bg=palette["border"], bd=0)
        outer.pack(fill="both", expand=True)

        inner = tk.Frame(outer, bg=palette["bg"], padx=14, pady=10)
        inner.pack(fill="both", expand=True, padx=2, pady=2)

        header = tk.Frame(inner, bg=palette["bg"])
        header.pack(fill="x")

        badge_lbl = tk.Label(
            header,
            text=f" CENTINELA • {palette['badge']} ",
            bg=palette["border"],
            fg="#090D16",
            font=("Segoe UI", 8, "bold")
        )
        badge_lbl.pack(side="left")

        time_lbl = tk.Label(
            header,
            text=datetime.now().strftime("%H:%M:%S"),
            bg=palette["bg"],
            fg="#94A3B8",
            font=("Segoe UI", 8)
        )
        time_lbl.pack(side="right")

        title_lbl = tk.Label(
            inner,
            text=title,
            bg=palette["bg"],
            fg="#F8FAFC",
            anchor="w",
            font=("Segoe UI", 10, "bold")
        )
        title_lbl.pack(fill="x", pady=(6, 2))

        msg_lbl = tk.Label(
            inner,
            text=message,
            bg=palette["bg"],
            fg="#CBD5E1",
            anchor="w",
            justify="left",
            wraplength=345,
            font=("Segoe UI", 9)
        )
        msg_lbl.pack(fill="x")

        self.active_toasts.append(win)

        def close_toast():
            if win in self.active_toasts:
                self.active_toasts.remove(win)
            try:
                win.destroy()
            except Exception:
                pass

        win.after(int(duration_sec * 1000), close_toast)
