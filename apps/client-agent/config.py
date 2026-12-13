import os
import json
import uuid
import socket
import hashlib
import platform
from urllib.parse import urlparse

AGENT_VERSION = "1.0.0"
DEFAULT_SERVER_URL = os.environ.get("CENTINELA_SERVER_URL", "http://127.0.0.1:3000")
UDP_DISCOVERY_PORT = 41234
# Fail closed: the agent will not authenticate with a guessed/default credential.
SHARED_AGENT_TOKEN = os.environ.get("CENTINELA_AGENT_TOKEN", "")
CAMERA_ENABLED = os.environ.get("CENTINELA_CAMERA_ENABLED", "false").lower() == "true"
CAMERA_INDEX = int(os.environ.get("CENTINELA_CAMERA_INDEX", "0"))
CAMERA_MODEL_PATH = os.environ.get("CENTINELA_CAMERA_MODEL", "").strip()
CAMERA_MODEL_SHA256 = os.environ.get("CENTINELA_CAMERA_MODEL_SHA256", "").strip().lower()
CAMERA_LABELS = tuple(filter(None, (value.strip() for value in os.environ.get("CENTINELA_CAMERA_LABELS", "").split(","))))
try:
    CAMERA_MIN_CONFIDENCE = max(0.0, min(1.0, float(os.environ.get("CENTINELA_CAMERA_MIN_CONFIDENCE", "0.70"))))
except ValueError:
    CAMERA_MIN_CONFIDENCE = 0.70
LOCATION_ENABLED = os.environ.get("CENTINELA_LOCATION_ENABLED", "false").lower() == "true"


def camera_transport_is_allowed(server_url: str) -> bool:
    """Allow camera control only over HTTPS/WSS, or the same-machine loopback."""
    parsed = urlparse(server_url)
    if parsed.scheme == "https":
        return True
    return parsed.hostname in {"127.0.0.1", "localhost", "::1"}


def validate_agent_configuration() -> list[str]:
    errors = []
    parsed = urlparse(DEFAULT_SERVER_URL)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        errors.append("CENTINELA_SERVER_URL_INVALID")
    if not SHARED_AGENT_TOKEN:
        errors.append("CENTINELA_AGENT_TOKEN_MISSING")
    if (CAMERA_ENABLED or LOCATION_ENABLED) and not camera_transport_is_allowed(DEFAULT_SERVER_URL):
        errors.append("SENSITIVE_FEATURE_REQUIRES_HTTPS_OR_LOOPBACK")
    return errors

# PIN de emergencia local por defecto: "1984" (SHA-256)
DEFAULT_EMERGENCY_PIN_HASH = hashlib.sha256(b"1984").hexdigest()

DEFAULT_POLICY = {
    "blockAdult": True,
    "blockPurchases": True,
    "strictMode": True,
    "forceSafeDns": False,
    "adultDomains": [
        "pornhub.com", "www.pornhub.com",
        "xvideos.com", "www.xvideos.com",
        "xnxx.com", "www.xnxx.com",
        "onlyfans.com", "www.onlyfans.com",
        "chaturbate.com", "www.chaturbate.com",
        "stripchat.com", "www.stripchat.com",
        "redtube.com", "www.redtube.com",
        "youporn.com", "www.youporn.com",
        "xhamster.com", "www.xhamster.com",
        "brazzers.com", "www.brazzers.com"
    ],
    "purchaseDomains": [
        "checkout.stripe.com",
        "www.paypal.com", "paypal.com",
        "checkout.mercadopago.com.co", "www.mercadopago.com.co",
        "checkout.wompi.co",
        "registro.pse.com.co", "www.pse.com.co",
        "betplay.com.co", "www.betplay.com.co",
        "wplay.co", "www.wplay.co",
        "rushbet.co", "www.rushbet.co"
    ],
    "adultKeywords": [
        "pornhub", "xvideos", "xnxx", "onlyfans", "chaturbate",
        "xxx", "nsfw", "sexo en vivo", "camgirls", "porno", "hentai"
    ],
    "purchaseKeywords": [
        "checkout", "finalizar compra", "pagar con tarjeta",
        "comprar robux", "buy robux", "steam checkout",
        "añadir fondos a la cartera", "pasarela de pago",
        "pago pse", "checkout wompi", "mercadopago checkout",
        "betplay", "apuestas deportivas", "recargar saldo"
    ],
    "forbiddenProcesses": [
        "tor.exe", "ultrasurf.exe", "psiphon3.exe", "cheatengine-x86_64.exe"
    ]
}

def get_station_identity():
    hostname = socket.gethostname()
    mac_num = uuid.getnode()
    mac_hex = ':'.join(("%012X" % mac_num)[i:i+2] for i in range(0, 12, 2))
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip_address = s.getsockname()[0]
        s.close()
    except Exception:
        ip_address = "127.0.0.1"

    try:
        windows_user = os.getlogin()
    except Exception:
        windows_user = os.environ.get("USERNAME", "Usuario")

    station_id = f"PC-{hostname.upper()}"
    os_info = f"{platform.system()} {platform.release()} ({platform.version()})"
    return {
        "stationId": station_id,
        "hostname": hostname,
        "macAddress": mac_hex,
        "ipAddress": ip_address,
        "windowsUser": windows_user,
        "osInfo": os_info,
        "agentVersion": AGENT_VERSION
    }
