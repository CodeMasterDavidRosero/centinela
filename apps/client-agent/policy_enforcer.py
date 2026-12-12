import os
import subprocess
from config import DEFAULT_POLICY

HOSTS_PATH = r"C:\Windows\System32\drivers\etc\hosts" if os.name == "nt" else "/tmp/centinela_hosts_preview"
MARKER_BEGIN = "# BEGIN CENTINELA BLOCKLIST"
MARKER_END = "# END CENTINELA BLOCKLIST"

class PolicyEnforcer:
    """
    Capa 1 de protección:
    Actualiza dinámicamente el archivo hosts de Windows para bloquear dominios de
    contenido adulto y pasarelas de compra no autorizadas, y limpia la caché DNS.
    """
    def __init__(self):
        self.current_policy = dict(DEFAULT_POLICY)

    def update_policy(self, new_policy: dict):
        self.current_policy.update(new_policy)
        self.apply_hosts_rules()

    def apply_hosts_rules(self):
        blocked_domains = set()
        if self.current_policy.get("blockAdult", True):
            for d in self.current_policy.get("adultDomains", []):
                blocked_domains.add(d.strip().lower())
                if not d.startswith("www."):
                    blocked_domains.add(f"www.{d.strip().lower()}")

        if self.current_policy.get("blockPurchases", True):
            for d in self.current_policy.get("purchaseDomains", []):
                blocked_domains.add(d.strip().lower())
                if not d.startswith("www."):
                    blocked_domains.add(f"www.{d.strip().lower()}")

        try:
            existing_content = ""
            if os.path.exists(HOSTS_PATH):
                with open(HOSTS_PATH, "r", encoding="utf-8", errors="ignore") as f:
                    existing_content = f.read()

            # Limpiar bloque previo de Centinela
            if MARKER_BEGIN in existing_content and MARKER_END in existing_content:
                before = existing_content.split(MARKER_BEGIN)[0]
                after = existing_content.split(MARKER_END)[-1]
                clean_content = before.rstrip() + "\n" + after.lstrip()
            else:
                clean_content = existing_content.rstrip() + "\n"

            if blocked_domains:
                lines = [MARKER_BEGIN]
                for domain in sorted(blocked_domains):
                    if domain:
                        lines.append(f"0.0.0.0 {domain}")
                lines.append(MARKER_END)
                new_content = clean_content + "\n" + "\n".join(lines) + "\n"
            else:
                new_content = clean_content

            with open(HOSTS_PATH, "w", encoding="utf-8") as f:
                f.write(new_content)

            if os.name == "nt":
                subprocess.run(
                    ["ipconfig", "/flushdns"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=0x08000000
                )
        except Exception as e:
            print(f"[Centinela] No se pudo escribir en {HOSTS_PATH}: {e}")
