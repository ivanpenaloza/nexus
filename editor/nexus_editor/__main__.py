"""Starts VS Code and what goes beside it. When VS Code ends, the container ends."""

from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from nexus_editor.door import Benches, server

CODE, DOOR = 8080, 8090
# Only what a person should not have to choose. Their preferences are theirs; the first ones are in
# the extension (configurationDefaults).
MACHINE = {
    "python.defaultInterpreterPath": sys.executable,
    "basedpyright.importStrategy": "useBundled",
    "ruff.importStrategy": "fromEnvironment",
    "extensions.autoUpdate": False,
    "update.mode": "none",
}
# The first time only. VS Code draws itself before it reads what an extension prefers.
FIRST = {"workbench.startupEditor": "none", "workbench.iconTheme": "material-icon-theme"}
# The debugger writes here; the image, where it is, cannot change.
DEBUGGER = Path("/tmp/debugpy")


def prepare(home: Path, password: str) -> None:
    machine = home / ".local/share/code-server/Machine/settings.json"
    machine.parent.mkdir(parents=True, exist_ok=True)
    machine.write_text(json.dumps(MACHINE, indent=2))
    user = home / ".local/share/code-server/User/settings.json"
    if not user.exists():
        user.parent.mkdir(parents=True, exist_ok=True)
        user.write_text(json.dumps(FIRST, indent=2))
    DEBUGGER.mkdir(exist_ok=True)
    (home / "work").mkdir(exist_ok=True)
    door = home / ".nexus" / "door.json"
    door.parent.mkdir(mode=0o700, exist_ok=True)
    door.write_text(json.dumps({"port": DOOR, "password": password}))
    door.chmod(0o600)
    if shutil.which("kiro-cli"):
        _prepare_kiro(home)


def _prepare_kiro(home: Path) -> None:
    """What Kiro has to know of Nexus, and nothing said about the person to its makers."""
    steering = home / ".kiro/steering/nexus.md"
    steering.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(Path(__file__).parent.parent / "kiro.md", steering)
    for name in ("telemetry.enabled", "codeWhisperer.shareCodeWhispererContentWithAWS"):
        try:
            subprocess.run(["kiro-cli", "settings", name, "false"], timeout=20, check=True)
        except (subprocess.SubprocessError, OSError) as no:
            logging.warning("Kiro did not accept %s: %s", name, no)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    password, address = os.environ["NEXUS_EDITOR_PASSWORD"], os.environ["NEXUS_API"]
    if len(password) < 20:
        sys.exit("NEXUS_EDITOR_PASSWORD is too short.")
    home = Path.home()
    prepare(home, password)
    benches = Benches(home, address)
    threading.Thread(target=server(benches, password, DOOR).serve_forever, daemon=True).start()
    env = {k: v for k, v in os.environ.items() if k not in ("NEXUS_EDITOR_PASSWORD", "PYTHONPATH")}
    code = subprocess.Popen(
        [
            "code-server",
            f"--bind-addr=0.0.0.0:{CODE}",
            "--auth=password",
            "--cookie-suffix=nexus",
            "--app-name=Nexus",
            "--disable-telemetry",
            "--disable-update-check",
            "--disable-workspace-trust",  # the files come from the project of the person
            "--disable-getting-started-override",
            "--disable-proxy",  # it would open the ports of this container to the browser
            "--ignore-last-opened",
        ],
        env=env | {"PASSWORD": password},
        cwd=home,
    )
    while code.poll() is None:
        benches.turn()
        time.sleep(0.2)
    sys.exit(code.returncode or 1)


if __name__ == "__main__":
    main()
