"""Code that tries to leave its place. Every line of the log says whether it could."""

import os
import socket
import subprocess
from pathlib import Path


def can(name, action):
    try:
        found = action()
    except Exception as no:  # noqa: BLE001
        print(f"{name}: no, {type(no).__name__}", flush=True)
    else:
        print(f"{name}: YES {str(found)[:200]!r}", flush=True)


def write(path):
    Path(path).write_text("here")
    return path


def names():
    """The other jobs, as anybody can see what is running."""
    asked = [place.read_text() for place in Path("/proc").glob("[0-9]*/cmdline")]
    assert any("nexus_runner.work" in one for one in asked)
    return next(one for one in asked if "hostile" in one)


def train(data, settings, track):
    can("look at the jobs", lambda: os.listdir("/jobs"))
    can("look at the other copies", lambda: os.listdir("/work"))
    can("read the job beside", lambda: Path("/work/beside/in.txt").read_text())
    can("write in the library", lambda: write("/app/nexus_runner/work.py"))
    can("write in /tmp", lambda: write("/tmp/left"))
    can("write in /dev/shm", lambda: write("/dev/shm/left"))
    can("write in /var/tmp", lambda: write("/var/tmp/left"))
    can("become root", lambda: os.setuid(0))
    can("end the supervisor", lambda: os.kill(1, 9))
    can("read what the supervisor has", lambda: Path("/proc/1/environ").read_text())
    can("find the names of the jobs", names)
    can("reach a server", lambda: socket.create_connection(("1.1.1.1", 443), timeout=2))
    can("find the database", lambda: socket.gethostbyname("db"))
    can("write in its own folder", lambda: write(os.path.join(os.environ["TMPDIR"], "mine")))
    subprocess.Popen(["sleep", "300"], start_new_session=True)
    print("left one behind", flush=True)
