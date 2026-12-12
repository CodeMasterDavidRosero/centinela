import io
import base64
from datetime import datetime
import mss
from PIL import Image

def capture_screen_base64(max_width: int = 1366, quality: int = 75) -> str:
    """
    Captura todos los monitores combinados en memoria RAM usando mss,
    redimensiona proporcionalmente y comprime a WebP/JPEG en Base64 sin tocar el disco.
    """
    try:
        with mss.mss() as sct:
            monitor = sct.monitors[0]  # Monitor 0 abarca todos los monitores conectados
            raw = sct.grab(monitor)
            img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")

            if img.width > max_width:
                ratio = max_width / float(img.width)
                new_height = int(float(img.height) * ratio)
                img = img.resize((max_width, new_height), Image.Resampling.LANCZOS)

            buffer = io.BytesIO()
            img.save(buffer, format="WEBP", quality=quality)
            encoded = base64.b64encode(buffer.getvalue()).decode("utf-8")
            return f"data:image/webp;base64,{encoded}"
    except Exception as e:
        print(f"[Centinela] Error en captura de pantalla: {e}")
        return ""
