"""Deterministic regression test for offline/reconnect state reporting."""

from pathlib import Path
import sys


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps" / "client-agent"))
from connection_state import ConnectionStateTracker  # noqa: E402


tracker = ConnectionStateTracker()
assert tracker.snapshot() == {
    "connectionState": "DISCONNECTED",
    "lastConnectError": "",
    "reconnectCount": 0,
}

tracker.reconnecting("ConnectionError")
assert tracker.snapshot()["connectionState"] == "RECONNECTING"
assert tracker.snapshot()["lastConnectError"] == "ConnectionError"

tracker.disconnected()
tracker.connected()
assert tracker.snapshot() == {
    "connectionState": "CONNECTED",
    "lastConnectError": "",
    "reconnectCount": 1,
}

tracker.disconnected()
tracker.reconnecting("TimeoutError")
tracker.connected()
assert tracker.snapshot()["reconnectCount"] == 2

print("CLIENT_RESILIENCE_TEST_OK")
