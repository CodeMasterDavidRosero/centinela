"""Small, dependency-free connection state tracker for the Windows agent."""


class ConnectionStateTracker:
    def __init__(self):
        self.state = "DISCONNECTED"
        self.last_error = ""
        self.reconnect_count = 0

    def connected(self):
        if self.state != "CONNECTED":
            self.reconnect_count += 1
        self.state = "CONNECTED"
        self.last_error = ""

    def disconnected(self, error=""):
        self.state = "DISCONNECTED"
        self.last_error = error

    def reconnecting(self, error):
        self.state = "RECONNECTING"
        self.last_error = error

    def snapshot(self):
        return {
            "connectionState": self.state,
            "lastConnectError": self.last_error,
            "reconnectCount": self.reconnect_count,
        }
