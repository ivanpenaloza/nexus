"""The code of people cannot open a network, also when the computer has one, as this one."""

import errno
import json

from tests.test_runner import Place

TRIES = """
import ctypes, errno, json, socket, subprocess, sys, threading

def said(action):
    try:
        action().close()
    except OSError as no:
        return no.errno
    return 0

def ring():
    libc = ctypes.CDLL(None, use_errno=True)
    made = libc.syscall(425, 4, ctypes.create_string_buffer(256))
    if made < 0:
        raise OSError(ctypes.get_errno(), "")
    return socket.socket(fileno=made)

def pair():
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.socketpair(socket.AF_INET, socket.SOCK_STREAM, 0, (ctypes.c_int * 2)()) < 0:
        raise OSError(ctypes.get_errno(), "")

def train(data, settings, track):
    found = {}
    for name in ("AF_INET", "AF_INET6", "AF_NETLINK", "AF_PACKET", "AF_VSOCK", "AF_ALG"):
        kind = socket.SOCK_RAW if name in ("AF_NETLINK", "AF_PACKET") else socket.SOCK_STREAM
        found[name] = said(lambda: socket.socket(getattr(socket, name), kind))
    # The kernel reads only the first half of this number, so the filter has to do the same.
    libc = ctypes.CDLL(None, use_errno=True)
    libc.syscall.argtypes = [ctypes.c_long] * 4
    call = {"x86_64": 41, "aarch64": 198}[__import__("platform").machine()]
    made = libc.syscall(call, socket.AF_INET | 1 << 32, 1, 0)
    found["AF_INET in a longer number"] = ctypes.get_errno() if made < 0 else 0
    found["a pair"] = said(pair)
    found["io_uring"] = said(ring)
    thread = threading.Thread(target=lambda: found.update(
        thread=said(lambda: socket.create_connection(("127.0.0.1", 9)))))
    thread.start(); thread.join()
    child = "import socket\\ntry: socket.socket()\\nexcept OSError as no: print(no.errno)"
    found["a child"] = int(subprocess.run(
        [sys.executable, "-c", child], capture_output=True, text=True).stdout or 0)
    here, there = socket.socketpair()
    here.sendall(b"hello")
    found["AF_UNIX"] = there.recv(5).decode()
    found["AF_UNIX alone"] = said(lambda: socket.socket(socket.AF_UNIX))
    print("FOUND" + json.dumps(found), flush=True)
"""


def test_only_sockets_inside_the_machine_can_be_opened(tmp_path):
    place = Place(tmp_path)
    folder = place.leave("one", {"training/trees.py": TRIES})
    place.wait(folder)
    [line] = [x for x in (folder / "out" / "log.txt").read_text().splitlines() if x[:5] == "FOUND"]
    found = json.loads(line[5:])
    assert (found.pop("AF_UNIX"), found.pop("AF_UNIX alone")) == ("hello", 0)
    assert len(found) == 11
    assert found == dict.fromkeys(found, errno.EACCES)
