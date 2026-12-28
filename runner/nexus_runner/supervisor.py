"""Takes the jobs that Nexus leaves, and runs each one alone.

It is the only process of its container that is not a job. Each job works in a folder of its own,
with a user of its own, so it cannot read the job beside it, and when it ends every process of that
user ends too. The container has no network and no passwords; see ``docker-compose.yml``.
"""

from __future__ import annotations

import json
import os
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from nexus_runner import LARGEST_FILE, LARGEST_MODEL, MB, MODEL_FILES, SCORES, libraries

FIRST_USER = 20_000
MOST_LOG, MOST_EVENTS = 256 * 1024, 4 * MB
BEAT_SECONDS = 2
# What a job can write, besides what it was given, and how often that is looked at.
MOST_ROOM, MOST_FILES, ROOM_SECONDS = 2048 * MB, 20_000, 1
# How long each kind can take, and how many of it can run at once: a person who asks for the score
# of one customer never waits for a training.
MINUTES = {"train": 20, "score": 10}
AT_ONCE = {"train": 1, "score": 1}
THREADS = "4"
LOST = "The place where the code runs started again. Try it."
TOO_MUCH = "It wrote more files than it can, so it was stopped."


@dataclass
class Running:
    id: str
    kind: str
    user: int
    folder: Path  # the copy that it works on
    process: subprocess.Popen
    minutes: float  # how long it can take
    ends: float
    readers: list[threading.Thread] = field(default_factory=list)
    problem: str | None = None
    has_result: bool = False
    given: int = 0  # bytes of its folder when it began
    next_look: float = 0.0


class Supervisor:
    def __init__(
        self,
        jobs: Path,
        work: Path,
        *,
        alone: bool = True,
        minutes: dict[str, float] = MINUTES,
        room: int = MOST_ROOM,
    ) -> None:
        """``alone`` gives each job its own user, which only root can do."""
        self.jobs, self.work, self.alone, self.minutes = jobs, work, alone, minutes
        self.room = room
        self.running: dict[str, Running] = {}
        self.next_beat = 0.0
        self.libraries = libraries()

    # The loop ---------------------------------------------------------------

    def begin(self) -> None:
        """What another supervisor left half done did not finish."""
        for folder in self._jobs():
            if (folder / "out" / "started").exists() and not (folder / "out" / "end.json").exists():
                self._end(folder, "failed", LOST, lost=True)
        for left in self.work.iterdir():
            shutil.rmtree(left, ignore_errors=True)

    def turn(self) -> None:
        if time.monotonic() >= self.next_beat:
            self.next_beat = time.monotonic() + BEAT_SECONDS
            _write(self.jobs / "runner.json", {"at": time.time(), "libraries": self.libraries})
        # What goes wrong with one job is never the problem of the others.
        for one in list(self.running.values()):
            with _alone(one.id):
                self._look(one)
        for folder in self._jobs():
            with _alone(folder.name):
                self._begin(folder)

    def _begin(self, folder: Path) -> None:
        if folder.name in self.running or (folder / "out" / "end.json").exists():
            return
        if (folder / "stop").exists():
            self._end(folder, "stopped")
            return
        # A name that says nothing, and that no other job can guess.
        mine = self.work / secrets.token_hex(16)
        try:
            job = json.loads((folder / "job.json").read_text())
            going = sum(one.kind == job["kind"] for one in self.running.values())
            if going < AT_ONCE[job["kind"]]:
                self._start(folder, job, mine)
        except Exception:
            shutil.rmtree(mine, ignore_errors=True)
            if folder.is_dir():
                self._end(folder, "failed", "The place where the code runs could not begin it.")
            raise

    def _jobs(self) -> list[Path]:
        """The oldest first."""
        found = [p.parent for p in self.jobs.glob("[!.]*/job.json")]
        return sorted(found, key=lambda p: (_age(p / "job.json"), p.name))

    # One job ---------------------------------------------------------------

    def _start(self, folder: Path, job: dict[str, Any], mine: Path) -> None:
        kind = job["kind"]
        user = FIRST_USER + list(MINUTES).index(kind)
        (folder / "out" / "started").touch()
        shutil.copytree(folder / "in", mine)
        shutil.copy(folder / "job.json", mine / "job.json")
        for name in ("out", "tmp"):
            (mine / name).mkdir()
        if self.alone:
            for path in [mine, *mine.rglob("*")]:
                os.chown(path, user, user, follow_symlinks=False)
        mine.chmod(0o700)
        given, _ = _room_of(mine)
        # Where long work is let finish, Nexus asks for more than what is usual.
        minutes = max(self.minutes[kind], job.get("most_hours", 0) * 60)
        reading, writing = os.pipe()
        process = subprocess.Popen(
            [
                *(sys.executable, "-P", "-m", "nexus_runner.work", ".", str(writing)),
                str(int(minutes * 60 * int(THREADS)) + 1),
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            pass_fds=[writing],
            cwd=mine,
            env=_environment(mine),
            start_new_session=True,
            **({"user": user, "group": user, "extra_groups": []} if self.alone else {}),
        )
        os.close(writing)
        ends = time.monotonic() + minutes * 60
        one = Running(folder.name, kind, user, mine, process, minutes, ends, given=given)
        one.readers = [
            threading.Thread(target=self._keep_log, args=(process.stdout, folder), daemon=True),
            threading.Thread(target=self._keep_events, args=(reading, folder, one), daemon=True),
        ]
        for reader in one.readers:
            reader.start()
        self.running[one.id] = one

    def _look(self, one: Running) -> None:
        folder = self.jobs / one.id
        code = one.process.poll()
        if not folder.is_dir() or (folder / "stop").exists():
            state, problem = "stopped", None
        elif code is None and time.monotonic() > one.ends:
            state = "failed"
            problem = f"It took more than {_as_time(one.minutes)}, so it was stopped."
        elif code is None and self._is_too_much(one):
            state, problem = "failed", TOO_MUCH
        elif code is None:
            return
        else:
            state, problem = "", None
        self._end_processes(one)
        for reader in one.readers:
            reader.join(timeout=5)
        if not state:
            state = "finished" if code == 0 and one.has_result else "failed"
            if state == "failed":
                problem = one.problem or _why(code)
        if folder.is_dir():
            if state == "finished":
                state, problem = self._take(one, folder)
            self._end(folder, state, problem)
        shutil.rmtree(one.folder, ignore_errors=True)
        del self.running[one.id]

    def _is_too_much(self, one: Running) -> bool:
        if time.monotonic() < one.next_look:
            return False
        one.next_look = time.monotonic() + ROOM_SECONDS
        size, files = _room_of(one.folder)
        return size - one.given > self.room or files > MOST_FILES

    def _end_processes(self, one: Running) -> None:
        """Every one of them, also those that it left behind."""
        if not self.alone:
            try:
                os.killpg(one.process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            one.process.wait()
            return
        for _ in range(100):
            left = _processes_of(one.user)
            if not left:
                break
            for number in left:
                try:
                    os.kill(number, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            one.process.poll()
            time.sleep(0.02)
        one.process.wait()

    def _take(self, one: Running, folder: Path) -> tuple[str, str | None]:
        """Only the files that are expected, and only if they are really files.

        This reads as root what the code could change: its folder and what is inside can be links to
        the copy of another job, or a pipe that nobody writes. So nothing is followed or waited for.
        """
        names, most = MODEL_FILES, LARGEST_MODEL
        if one.kind == "score":
            names, most = (SCORES,), LARGEST_FILE
        nothing = "failed", "The code ended without leaving what it had to leave."
        try:
            left = os.open(one.folder / "out", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        except OSError:
            return nothing
        taken = 0
        try:
            for name in names:
                try:
                    how = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
                    place = os.open(name, how, dir_fd=left)
                except OSError:
                    continue
                with open(place, "rb") as source:
                    about = os.fstat(source.fileno())
                    if not stat.S_ISREG(about.st_mode):
                        continue
                    if about.st_size > most:
                        return "failed", f"It left a file larger than {most // MB} MB."
                    with (folder / "out" / name).open("wb") as copy:
                        shutil.copyfileobj(source, copy)
                    taken += 1
        finally:
            os.close(left)
        return ("finished", None) if taken == 1 else nothing

    def _end(
        self, folder: Path, state: str, problem: str | None = None, *, lost: bool = False
    ) -> None:
        about = {"state": state, "problem": problem} | ({"lost": True} if lost else {})
        _write(folder / "out" / "end.json", about)

    # What it says ---------------------------------------------------------------

    def _keep_log(self, source: Any, folder: Path) -> None:
        room = MOST_LOG
        with source, (folder / "out" / "log.txt").open("ab", buffering=0) as log:
            while piece := source.read1(8192):
                if room > 0:
                    log.write(piece[:room])
                    room -= len(piece)
                    if room <= 0:
                        log.write(b"\nThe rest is not kept: it is too long.\n")

    def _keep_events(self, reading: int, folder: Path, one: Running) -> None:
        room = MOST_EVENTS
        with open(reading, "rb") as source, (folder / "out" / "events.jsonl").open("ab") as kept:
            for line in iter(lambda: source.readline(MB), b""):
                room -= len(line)
                if room <= 0:
                    continue
                try:
                    event = json.loads(line)
                    is_good = isinstance(event, dict)
                except (ValueError, RecursionError):
                    continue
                if not is_good:
                    continue
                if isinstance(event.get("problem"), str):
                    one.problem = event["problem"][:500]
                one.has_result = one.has_result or "result" in event
                kept.write(line)
                kept.flush()


@contextmanager
def _alone(job: str) -> Iterator[None]:
    try:
        yield
    except Exception as problem:  # noqa: BLE001 - it is said, and the others go on
        print(f"{job} had a problem: {problem!r}", flush=True)


def _room_of(folder: Path) -> tuple[int, int]:
    """The bytes and the files of a folder, that can change while it is read. Links are not
    followed, and it stops counting when there are too many."""
    size = files = 0
    waiting = [str(folder)]
    while waiting and files <= MOST_FILES:
        try:
            with os.scandir(waiting.pop()) as inside:
                for one in inside:
                    files += 1
                    size += one.stat(follow_symlinks=False).st_blocks * 512
                    if one.is_dir(follow_symlinks=False):
                        waiting.append(one.path)
                    if files > MOST_FILES:
                        break
        except FileNotFoundError:
            continue
        except OSError:  # so deep that it cannot be read: nobody needs that
            return size, MOST_FILES + 1
    return size, files


def _environment(folder: Path) -> dict[str, str]:
    """Nothing of the container goes in: only what is written here."""
    source = Path(__file__).resolve().parent.parent
    return {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(folder),
        "TMPDIR": str(folder / "tmp"),
        "PYTHONPATH": str(source),
        "PYTHONHASHSEED": "0",
        "PYTHONUNBUFFERED": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONWARNINGS": "ignore",
        "OMP_NUM_THREADS": THREADS,
        "OPENBLAS_NUM_THREADS": THREADS,
        "JOBLIB_MULTIPROCESSING": "0",
        "LANG": "C.UTF-8",
    }


def _as_time(minutes: float) -> str:
    for size, name in ((1440, "days"), (60, "hours")):
        if minutes >= 2 * size:
            return f"{minutes / size:g} {name}"
    return f"{minutes:g} minutes"


def _why(code: int | None) -> str:
    if code == -signal.SIGKILL:
        return "It used more memory than it can, so it was stopped."
    if code == -signal.SIGXCPU:
        return "It took too long, so it was stopped."
    return "The code stopped without saying why."


def _processes_of(user: int) -> list[int]:
    found = []
    for place in Path("/proc").iterdir():
        try:
            if place.name.isdigit() and place.stat().st_uid == user:
                if "\nState:\tZ" not in (place / "status").read_text():
                    found.append(int(place.name))
        except OSError:  # it has just ended
            continue
    return found


def _age(path: Path) -> float:
    try:
        return path.stat().st_mtime
    except FileNotFoundError:
        return 0


def _write(path: Path, content: Any) -> None:
    draft = path.with_name(f".{path.name}.part")
    draft.write_text(json.dumps(content))
    draft.chmod(0o644)
    draft.replace(path)


def main() -> None:
    jobs, work = Path(os.environ["NEXUS_JOBS"]), Path(os.environ["NEXUS_WORK"])
    os.umask(0o022)
    work.chmod(0o711)
    supervisor = Supervisor(jobs, work)
    supervisor.begin()
    stopping = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopping.set())
    print("Ready to run the code of the models", flush=True)
    while not stopping.is_set():
        try:
            supervisor.turn()
        except Exception as problem:  # noqa: BLE001 - one bad job never stops the others
            print(f"A turn did not end: {problem!r}", flush=True)
        stopping.wait(0.1)


if __name__ == "__main__":
    main()
