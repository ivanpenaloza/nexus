"""Many programs that write in the same storage at once, and programs that die in the middle.

    python -m tests.crowd <writer> <rounds> <when all begin, in seconds since 1970>

Each program has the same storage, in one machine or in several, and prints the rounds in which it
was the first. ``test_lake.py`` checks that each round has one. With
``NO_HARD_LINKS=yes`` the file system refuses hard links, as Amazon S3 Files does.
"""

import errno
import json
import os
import sys
import time

from nexus_blocks import files, lake

# What a file system without hard links can answer. The last one is of Linux, and has no name.
REFUSALS = (errno.EPERM, errno.EOPNOTSUPP, errno.EMLINK, errno.EACCES, errno.ENOSYS, 524)
LONG = "x" * 200_000  # more than what is written at once, so half a file would be seen
MOMENTS = ("before the name", "after the name", "after the end")


def refuse_links(error: int = errno.EPERM) -> None:
    def link(*_args, **_more):
        raise OSError(error, "no hard links here")

    os.link = link


def takes(key: str, writer: str) -> bool:
    """Tries to be the first, and whatever happens there is one whole file."""
    mine = lake._create(key, {"writer": writer, "long": LONG})
    there = files.read_json(key)
    assert there is not None, f"{key} has a name and nothing is read"
    assert there["long"] == LONG
    assert mine == (there["writer"] == writer), f"{writer}: {mine}, and there is {there['writer']}"
    return mine


def race(writer: str, rounds: int, start: float) -> list[int]:
    """In each round all of them begin at the same moment, also in different machines."""
    took = []
    for n in range(rounds):
        time.sleep(max(0.0, start + n * 0.03 - time.time()))
        if takes(f"race/{n:04d}/{lake.MANIFEST}", writer):
            took.append(n)
    return took


def write(draft: lake.Draft) -> lake.Version:
    with draft.add(lake.PART) as path:
        path.write_text(LONG)
    return draft.finish(rows=1, columns=[])


def versions(recipes: int) -> None:
    """Writes versions one after another, until someone ends this program."""
    print("ready", flush=True)
    for n in range(recipes):
        lake.write_next("gold", "cards", "features", write, recipe=f"r{n}")


def die(moment: str, name: str) -> None:
    """Ends as with SIGKILL, when a file called ``name`` is taking its name."""
    symlink, replace = os.symlink, os.replace

    def first(draft, path, **more):
        if moment == "before the name" and path.name == name:
            os._exit(9)
        symlink(draft, path, **more)
        if moment == "after the name" and path.name == name:
            os._exit(9)

    def second(draft, path, **more):
        replace(draft, path, **more)
        if moment == "after the end" and path.name == name:
            os._exit(9)

    os.symlink, os.replace = first, second
    lake.write_next("gold", "cards", "features", write, recipe="r")


if __name__ == "__main__":
    if os.environ.get("NO_HARD_LINKS"):
        refuse_links()
    match sys.argv[1:]:
        case ["die", moment, name]:
            die(moment, name)
        case ["versions", recipes]:
            versions(int(recipes))
        case [writer, rounds, start]:
            print(json.dumps({"writer": writer, "took": race(writer, int(rounds), float(start))}))
