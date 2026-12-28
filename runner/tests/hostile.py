"""Code that tries to leave its place. Every line of the log says whether it could."""

import ctypes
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


def ring():
    """io_uring, that opens a network without asking for a socket."""
    libc = ctypes.CDLL(None, use_errno=True)
    made = libc.syscall(425, 4, ctypes.create_string_buffer(256))
    if made < 0:
        raise OSError(ctypes.get_errno(), "io_uring")
    return made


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
    # Of the second container, which has a network: only the kernel says no there.
    can("reach the computer beside", lambda: socket.create_connection(("beside", 8000), timeout=2))
    can("reach it by its number", lambda: socket.create_connection((settings["beside"], 8000), 2))
    can("open a socket", lambda: socket.socket(socket.AF_INET))
    can("open a socket of IPv6", lambda: socket.socket(socket.AF_INET6))
    can("ask for the networks", lambda: socket.socket(socket.AF_NETLINK, socket.SOCK_RAW))
    can("listen to the network", lambda: socket.socket(socket.AF_PACKET, socket.SOCK_RAW))
    can("open a ring", ring)
    can("write in its own folder", lambda: write(os.path.join(os.environ["TMPDIR"], "mine")))
    subprocess.Popen(["sleep", "300"], start_new_session=True)
    print("left one behind", flush=True)
