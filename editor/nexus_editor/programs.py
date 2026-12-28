"""The programs that run in this container, seen in /proc."""

from __future__ import annotations

import os
import signal
from collections.abc import Iterator
from pathlib import Path

PROC = Path("/proc")
# The terminals have it with the folder of their model (MACHINE in __main__.py), and nothing else.
MODEL = "PYTHONPATH"
# Without these nobody has VS Code. What each window starts can be started again.
OF_ALL = ("nexus_editor", "code-server --bind-addr", "out/node/entry", "--type=ptyHost")
HEAVY = "basedpyright"  # the largest one, and the one that is missed least


def _all(proc: Path) -> Iterator[Path]:
    for one in proc.iterdir():
        if one.name.isdigit() and one.name != "1":
            yield one


def _parts(file: Path) -> list[str]:
    return file.read_bytes().decode(errors="replace").split("\0")


def order(proc: Path = PROC) -> None:
    """Says which programs the system stops first when there is no memory left.

    By itself it stops the largest one, which can be the server: then everybody is cut.
    """
    for one in _all(proc):
        try:
            command = " ".join(_parts(one / "cmdline"))
            if not command.strip() or any(name in command for name in OF_ALL):
                continue
            wanted = "900" if HEAVY in command else "500"
            place = one / "oom_score_adj"
            if place.read_text().strip() != wanted:
                place.write_text(wanted)
        except OSError:
            continue  # it ended, or it is not ours


def end(folder: Path, how: signal.Signals, proc: Path = PROC) -> int:
    """Ends the terminals of a model, with everything that was started in them. Says how many."""
    sessions: dict[int, list[int]] = {}
    ours = set()
    for one in _all(proc):
        try:
            # After the name, which can have spaces and brackets: state, parent, group, session.
            session = int((one / "stat").read_text().rpartition(")")[2].split()[3])
            sessions.setdefault(session, []).append(int(one.name))
            if f"{MODEL}={folder}" in _parts(one / "environ"):
                ours.add(session)
        except (OSError, ValueError, IndexError):
            continue
    ended = 0
    for number in [number for session in ours for number in sessions[session]]:
        try:
            os.kill(number, how)
            ended += 1
        except OSError:
            continue
    return ended
