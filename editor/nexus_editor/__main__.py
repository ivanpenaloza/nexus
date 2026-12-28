"""Starts VS Code and what goes beside it. When VS Code ends, the container ends."""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

from nexus_editor import programs
from nexus_editor.door import Benches, server
from nexus_editor.programs import MODEL

CODE, DOOR = 8080, 8090
GRACE = 90  # seconds
NOBODY = 600  # seconds without a window, until it ends where each person has their own
# Only what a person should not have to choose. Their preferences are theirs; the first ones are in
# the extension (configurationDefaults).
MACHINE = {
    "python.defaultInterpreterPath": sys.executable,
    "basedpyright.importStrategy": "useBundled",
    "ruff.importStrategy": "fromEnvironment",
    # The name that Jupyter shows for the kernel; the other way says Python 2.7 while it looks.
    "python.locator": "native",
    # As a training does: a file of any folder finds the others from the folder of the model. By
    # this the programs of a terminal are also known (programs.py).
    "terminal.integrated.env.linux": {MODEL: "${workspaceFolder}"},
    # F5 runs the file that is open, and asks nothing.
    "launch": {
        "version": "0.2.0",
        "configurations": [
            {
                "name": "Python: this file",
                "type": "debugpy",
                "request": "launch",
                "program": "${file}",
                "cwd": "${workspaceFolder}",
                "console": "integratedTerminal",
            }
        ],
    },
}
# What has no effect from there nor from the extension: VS Code reads it only from the settings of
# the person, or before any extension. Each one is written once, and never over what they chose.
FIRST = {
    "workbench.startupEditor": "none",
    "workbench.iconTheme": "material-icon-theme",
    "workbench.welcomePage.walkthroughs.openOnInstall": False,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "window.menuBarVisibility": "compact",
    "extensions.autoUpdate": False,  # the versions are those of this image
    "extensions.autoCheckUpdates": False,
    "update.mode": "none",
    "redhat.telemetry.enabled": False,  # or the extension of YAML asks for it
}
# A comment, or a text between quotes, which can have the marks of a comment inside.
COMMENT = re.compile(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/', re.DOTALL)
# The debugger writes here; the image, where it is, cannot change.
DEBUGGER = Path("/tmp/debugpy")


def prepare(home: Path, password: str) -> None:
    machine = home / ".local/share/code-server/Machine/settings.json"
    machine.parent.mkdir(parents=True, exist_ok=True)
    machine.write_text(json.dumps(MACHINE, indent=2))
    DEBUGGER.mkdir(exist_ok=True)
    (home / "work").mkdir(exist_ok=True)
    door = home / ".nexus" / "door.json"
    door.parent.mkdir(mode=0o700, exist_ok=True)
    door.write_text(json.dumps({"port": DOOR, "password": password}))
    door.chmod(0o600)
    try:
        give(
            FIRST,
            home / ".local/share/code-server/User/settings.json",
            door.with_name("given.json"),
        )
    except (OSError, ValueError, TypeError) as no:  # the person can write there what they want
        logging.warning("The settings stay as they are: %s", no)
    if shutil.which("kiro-cli"):
        _prepare_kiro(home)


def give(settings: dict[str, Any], file: Path, given: Path) -> None:
    """Adds to the settings of the person what was never given to them and they did not choose.

    The file is changed as text: VS Code allows comments in it, and theirs have to stay.
    """
    before = json.loads(given.read_text()) if given.exists() else []
    text = file.read_text() if file.exists() else ""
    text = text if text.strip() else "{}"
    code = COMMENT.sub(lambda found: found[1] or " " * len(found[0]), text)
    start = code.find("{") + 1
    new = [
        f"  {json.dumps(name)}: {json.dumps(value)}"
        for name, value in settings.items()
        if name not in before and not re.search(rf"{re.escape(json.dumps(name))}\s*:", code)
    ]
    if new and start:
        lines = ",\n".join(new) + ("\n" if code[start:].strip() == "}" else ",")
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(f"{text[:start]}\n{lines}{text[start:]}")
    given.write_text(json.dumps(sorted({*before, *settings})))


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
            # A window that was closed keeps its programs this long, and not three hours.
            f"--reconnection-grace-time={GRACE}",
        ],
        env=env | {"PASSWORD": password},
        cwd=home,
    )
    ordered = 0.0
    ends_alone = os.environ.get("NEXUS_EDITOR_ENDS_ALONE") == "yes"
    while code.poll() is None:
        benches.turn()
        if ends_alone and benches.quiet_for() > NOBODY:
            logging.info("Nobody has it open, so it ends.")
            code.terminate()
            code.wait(20)
            sys.exit(0)
        if time.monotonic() - ordered > 1:
            programs.order()
            ordered = time.monotonic()
        time.sleep(0.2)
    sys.exit(code.returncode or 1)


if __name__ == "__main__":
    main()
