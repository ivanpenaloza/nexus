"""Takes the network away from this process, and from every one that it starts, for ever.

The container has no network either. This does not depend on it: a rule of Kubernetes arrives a
moment after the code has begun, and never closes the way to its own machine. The kernel itself
refuses to open anything that leaves, the same in Docker, in K3s and in EKS.
"""

from __future__ import annotations

import ctypes
import errno
import os
import platform
import struct
import sys
from typing import NamedTuple


class Kernel(NamedTuple):
    """The numbers of its calls, which are different in each kind of processor."""

    name: int
    seccomp: int
    socket: int
    socketpair: int


KERNELS = {
    "x86_64": Kernel(0xC000003E, 317, 41, 53),
    "aarch64": Kernel(0xC00000B7, 277, 198, 199),
}
# io_uring opens sockets without calling socket(). It has the same numbers in both.
IO_URING = (425, 426, 427)
X32 = 0x40000000  # x86_64 has every call twice; the others begin here
AF_UNIX = 1  # only between processes of the same machine

# What a filter is made of: linux/bpf_common.h and linux/seccomp.h
LOAD, IS_EQUAL, IS_AT_LEAST, ANSWER = 0x20, 0x15, 0x35, 0x06
CALL, KIND_OF_KERNEL, FIRST_ARGUMENT = 0, 4, 16  # places in struct seccomp_data
ALLOW, REFUSE, KILL = 0x7FFF0000, 0x00050000 | errno.EACCES, 0x80000000
NO_NEW_PRIVILEGES, SET_FILTER, EVERY_THREAD = 38, 1, 1


class _Program(ctypes.Structure):
    _fields_ = [("length", ctypes.c_ushort), ("steps", ctypes.c_char_p)]


def _filter(kernel: Kernel) -> list[tuple[int, int, int, int]]:
    """Each step: what to do, how many to jump if it is so, how many if not, and with what."""
    steps = [
        (LOAD, 0, 0, KIND_OF_KERNEL),
        (IS_EQUAL, 1, 0, kernel.name),
        (ANSWER, 0, 0, KILL),
        (LOAD, 0, 0, CALL),
    ]
    if kernel is KERNELS["x86_64"]:
        steps += [(IS_AT_LEAST, 0, 1, X32), (ANSWER, 0, 0, KILL)]
    for call in IO_URING:
        steps += [(IS_EQUAL, 0, 1, call), (ANSWER, 0, 0, REFUSE)]
    return steps + [
        (IS_EQUAL, 2, 0, kernel.socket),
        (IS_EQUAL, 1, 0, kernel.socketpair),
        (ANSWER, 0, 0, ALLOW),
        (LOAD, 0, 0, FIRST_ARGUMENT),
        (IS_EQUAL, 0, 1, AF_UNIX),
        (ANSWER, 0, 0, ALLOW),
        (ANSWER, 0, 0, REFUSE),
    ]


def no_network() -> None:
    """Fails if it cannot be done, so no code runs with a network by mistake."""
    if sys.platform != "linux":  # tests on a Mac; the container is always Linux
        return
    kernel = KERNELS.get(platform.machine())
    if kernel is None:
        raise OSError(f"Nexus does not know how to close the network of {platform.machine()}.")
    steps = _filter(kernel)
    program = _Program(len(steps), b"".join(struct.pack("HBBI", *step) for step in steps))
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(NO_NEW_PRIVILEGES, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "The network could not be closed")
    # Also for the threads that the libraries have already started.
    if libc.syscall(kernel.seccomp, SET_FILTER, EVERY_THREAD, ctypes.byref(program)) != 0:
        raise OSError(ctypes.get_errno(), f"The network could not be closed for {os.getpid()}")
