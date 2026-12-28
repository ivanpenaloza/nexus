"""Takes the jobs that Nexus leaves, and runs each one alone.

It is the only process of its container that is not a job. Each job works in a folder of its own,
with a user of its own, so it cannot read the job beside it, and when it ends every process of that
user ends too. The container has no network and no passwords; see ``docker-compose.yml``.

    python -m nexus_runner.supervisor                 every job that arrives, for ever
    python -m nexus_runner.supervisor --one <job>     only that one, as a Job of Kubernetes
    python -m nexus_runner.supervisor --about <file>  writes the libraries of this image there

With ``--one`` it ends with 0 when it wrote how the job ended, also when its code failed; with 143
when it was told to stop before that, so the job is lost and can go on in another place; and with
another number when it could not work.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import threading
import time
from collections import deque
from collections.abc import Iterator
from contextlib import closing, contextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, BinaryIO

from nexus_runner import (
    LARGEST_FILE,
    LARGEST_MODEL,
    MB,
    MODEL_FILES,
    SAVE_SECONDS,
    SAVED,
    SCORES,
    libraries,
)

FIRST_USER = 20_000
MOST_LOG, MOST_EVENTS = 256 * 1024, 4 * MB
BEAT_SECONDS = 2
# What a job can write, besides what it was given, and how often that is looked at.
MOST_ROOM, MOST_FILES, ROOM_SECONDS = 2048 * MB, 20_000, 1
# How long each kind can take, and how many of it can run at once: a person who asks for the score
# of one customer never waits for a training.
MINUTES = {"train": 20, "score": 10}
AT_ONCE = {"train": 1, "score": 1}
MOST_THREADS = 4
ASK_SECONDS = 2  # how late what another machine wrote can be seen
SHOW_SECONDS = 5  # how late another machine can see the log and the curve
MOST_TROUBLE = 60  # times in a row that it can fail to look at its only job, one each second
STOPPED = 128 + signal.SIGTERM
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
    shown: list[Shown] = field(default_factory=list)
    saves: deque[int | None] = field(default_factory=lambda: deque(maxlen=1))  # its last step
    next_save: float = 0.0


class Shown:
    """A file that grows while another machine reads it. In a shared folder (NFS) what is written
    is seen there only after an fsync."""

    def __init__(self, path: Path, mode: str) -> None:
        self.path, self.mode = path, mode
        self.file: BinaryIO | None = None
        self.waits, self.next = False, 0.0
        self.lock = threading.Lock()

    def write(self, piece: bytes) -> None:
        with self.lock:
            if self.file is None:
                self.file = self.path.open(self.mode, buffering=0)
            self.file.write(piece)
            self.waits = True

    def show(self, *, now: bool = False) -> None:
        with self.lock:
            if self.file and self.waits and (now or time.monotonic() >= self.next):
                self.next = time.monotonic() + SHOW_SECONDS
                self.waits = False
                os.fsync(self.file.fileno())

    def close(self) -> None:
        self.show(now=True)
        with self.lock:
            if self.file:
                self.file.close()
                self.file = None


class Supervisor:
    def __init__(
        self,
        jobs: Path,
        work: Path,
        *,
        alone: bool = True,
        minutes: dict[str, float] = MINUTES,
        room: int = MOST_ROOM,
        save_seconds: float = SAVE_SECONDS,
    ) -> None:
        """``alone`` gives each job its own user, which only root can do. ``save_seconds``: how
        often a training saves its progress."""
        self.jobs, self.work, self.alone, self.minutes = jobs, work, alone, minutes
        self.room, self.save_seconds = room, save_seconds
        self.running: dict[str, Running] = {}
        self.next_beat = self.next_ask = 0.0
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
            about = {"at": time.time(), "libraries": self.libraries}
            _write(self.jobs / "runner.json", about, lasting=False)
        # What goes wrong with one job is never the problem of the others.
        for one in list(self.running.values()):
            with _alone(one.id):
                self._look(one)
        for folder in self._jobs():
            with _alone(folder.name):
                self._begin(folder)

    def only(self, job: str, stopping: threading.Event) -> bool:
        """This job and no other. False if it was told to stop before the job ended."""
        folder = self.jobs / job
        if Path(job).name != job or not (folder / "job.json").is_file():
            raise LookupError(f"There is no job called {job}")
        trouble = 0
        while not self._has_ended(folder):
            if not folder.is_dir() and not self.running:
                raise LookupError(f"The job {job} is not there any more")
            if stopping.is_set():
                self.leave()
                return (folder / "out" / "end.json").exists()
            one = self.running.get(job)
            # When a machine turns off, everybody is told to stop at once: that is not a failure
            # of the code, so it waits to know if it is told too.
            if one and one.process.poll() == -signal.SIGTERM and stopping.wait(2):
                continue
            try:
                if one:
                    self._look(one)
                else:
                    self._begin(folder)
                trouble = 0
            except Exception as problem:
                trouble += 1
                print(f"{job} had a problem: {problem!r}", flush=True)
                if trouble >= MOST_TROUBLE:
                    raise
                stopping.wait(1)
            stopping.wait(0.1)
        return True

    def _has_ended(self, folder: Path) -> bool:
        """Its folder can be shared with another machine. This one remembers for up to a minute
        that a file was missing, as "stop" or "started", and opening the folder makes it ask."""
        if time.monotonic() >= self.next_ask:
            self.next_ask = time.monotonic() + ASK_SECONDS
            for place in (folder, folder / "out"):
                with suppress(OSError):  # whoever looks for a file there finds it out
                    os.scandir(place).close()
        return (folder / "out" / "end.json").exists()

    def leave(self) -> None:
        """It was told to stop. The jobs are cut, with their last progress, and nothing says that
        they ended: that is how Nexus knows that they were lost, and not that their code failed."""
        for one in list(self.running.values()):
            with _alone(one.id):
                if one.process.poll() == 0:  # it had just ended well
                    self._look(one)
                    continue
                self._end_processes(one)
                self._hear_the_end(one)
                self._save(one, now=True)
                shutil.rmtree(one.folder, ignore_errors=True)
                del self.running[one.id]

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
        for name in ("out", "tmp", "progress"):
            (mine / name).mkdir()
        if (saved := folder / "out" / SAVED).is_file():
            shutil.copyfile(saved, mine / SAVED)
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
                str(int(minutes * 60 * MOST_THREADS) + 1),
                str(self.save_seconds),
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
        # The log goes on after what there was. The curve is told again from its beginning.
        log = Shown(folder / "out" / "log.txt", "ab")
        log.write(b"")
        told = Shown(folder / "out" / "events.jsonl", "wb")
        one.shown = [log, told]
        one.readers = [
            threading.Thread(target=self._keep_log, args=(process.stdout, log), daemon=True),
            threading.Thread(target=self._keep_events, args=(reading, told, one), daemon=True),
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
            with _alone(one.id):  # a training goes on also when this cannot be written now
                self._save(one)
                for file in one.shown:
                    file.show()
            return
        else:
            state, problem = "", None
        self._end_processes(one)
        self._hear_the_end(one)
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

    def _hear_the_end(self, one: Running) -> None:
        for reader in one.readers:
            reader.join(timeout=5)
        for file in one.shown:
            file.show(now=True)

    def _save(self, one: Running, *, now: bool = False) -> None:
        """Takes out what the training saved, so that it stays if this machine stops."""
        if not one.saves or not (now or time.monotonic() >= one.next_save):
            return
        step = one.saves.pop()
        # Code that says that it saved all the time does not keep the supervisor busy.
        one.next_save = time.monotonic() + self.save_seconds / 2
        out = self.jobs / one.id / "out"
        kept = out / SAVED
        if not out.is_dir():
            return
        kept.parent.mkdir(exist_ok=True)
        if self.alone:  # so that Nexus, which is not root, can delete it with the job
            of = out.stat()
            os.chown(kept.parent, of.st_uid, of.st_gid)
        with _left(one.folder / kept.parent.name, kept.name) as source:
            if source is None or os.fstat(source.fileno()).st_size > LARGEST_FILE:
                return
            draft = kept.with_name(f".{kept.name}.part")
            _copy(source, draft, LARGEST_FILE)
            draft.replace(kept)
        _write(kept.with_name("progress.json"), {"at": time.time(), "step": step})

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
        """Only the files that are expected, and only if they are really files."""
        names, most = MODEL_FILES, LARGEST_MODEL
        if one.kind == "score":
            names, most = (SCORES,), LARGEST_FILE
        taken = 0
        for name in names:
            with _left(one.folder / "out", name) as source:
                if source is None:
                    continue
                if os.fstat(source.fileno()).st_size > most:
                    return "failed", f"It left a file larger than {most // MB} MB."
                _copy(source, folder / "out" / name, most)
                taken += 1
        if taken != 1:
            return "failed", "The code ended without leaving what it had to leave."
        return "finished", None

    def _end(
        self, folder: Path, state: str, problem: str | None = None, *, lost: bool = False
    ) -> None:
        about = {"state": state, "problem": problem} | ({"lost": True} if lost else {})
        _write(folder / "out" / "end.json", about)

    # What it says ---------------------------------------------------------------

    def _keep_log(self, source: Any, log: Shown) -> None:
        room = MOST_LOG
        with source, closing(log):
            while piece := source.read1(8192):
                if room > 0:
                    log.write(piece[:room])
                    room -= len(piece)
                    if room <= 0:
                        log.write(b"\nThe rest is not kept: it is too long.\n")

    def _keep_events(self, reading: int, kept: Shown, one: Running) -> None:
        room = MOST_EVENTS
        with open(reading, "rb") as source, closing(kept):
            for line in iter(lambda: source.readline(MB), b""):
                if line.startswith(b'{"saved": ') and len(line) < 100:  # only for the supervisor
                    one.saves.append(_step_of(line))
                    continue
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


@contextmanager
def _alone(job: str) -> Iterator[None]:
    try:
        yield
    except Exception as problem:  # noqa: BLE001 - it is said, and the others go on
        print(f"{job} had a problem: {problem!r}", flush=True)


@contextmanager
def _left(folder: Path, name: str) -> Iterator[BinaryIO | None]:
    """A file that the code of a person left, or None if it is not really a file.

    This reads as root what the code could change: its folder and what is inside can be links to
    the copy of another job, or a pipe that nobody writes. So nothing is followed or waited for.
    """
    try:
        place = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError:
        yield None
        return
    try:
        file = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=place)
    except OSError:
        yield None
        return
    finally:
        os.close(place)
    with open(file, "rb") as source:
        yield source if stat.S_ISREG(os.fstat(file).st_mode) else None


def _copy(source: BinaryIO, to: Path, most: int) -> None:
    """Never more than that, also if the file grows meanwhile."""
    with to.open("wb") as copy:
        while most > 0 and (piece := source.read(min(MB, most))):
            most -= len(piece)
            copy.write(piece)
        copy.flush()
        os.fsync(copy.fileno())


def _step_of(line: bytes) -> int | None:
    with suppress(ValueError, RecursionError, AttributeError):
        step = json.loads(line).get("saved")
        if type(step) is int and 0 <= step < 10**9:
            return step
    return None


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
    threads = str(_threads())
    return {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(folder),
        "TMPDIR": str(folder / "tmp"),
        "PYTHONPATH": str(source),
        "PYTHONHASHSEED": "0",
        "PYTHONUNBUFFERED": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONWARNINGS": "ignore",
        "OMP_NUM_THREADS": threads,
        "OPENBLAS_NUM_THREADS": threads,
        "JOBLIB_MULTIPROCESSING": "0",
        "LANG": "C.UTF-8",
    }


def _threads() -> int:
    """One for each processor that this container can use: with more, they wait for each other."""
    can = os.cpu_count() or 1
    with suppress(OSError, ValueError):  # "max" is not a number: there is no limit
        most, each = Path("/sys/fs/cgroup/cpu.max").read_text().split()
        can = min(can, math.ceil(int(most) / int(each)))
    return max(1, min(can, MOST_THREADS))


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


def _write(path: Path, content: Any, *, lasting: bool = True) -> None:
    draft = path.with_name(f".{path.name}.part")
    with draft.open("w") as file:
        file.write(json.dumps(content))
        file.flush()
        if lasting:
            os.fsync(file.fileno())
    draft.chmod(0o644)
    draft.replace(path)


def _close_shared_places() -> None:
    """Kubernetes gives them open to everybody, and there a job could leave something for the
    next one, or fill the memory."""
    for place, mode in (("/tmp", 0o700), ("/dev/shm", 0o755)):
        try:
            os.chmod(place, mode)
        except FileNotFoundError:
            continue
        except OSError:
            if not os.statvfs(place).f_flag & os.ST_RDONLY:
                raise


def main(arguments: list[str] | None = None, *, alone: bool = True) -> int:
    """``alone``: as in ``Supervisor``. Only tests take it away."""
    stopping = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopping.set())
    asked = argparse.ArgumentParser(prog="nexus_runner.supervisor")
    what = asked.add_mutually_exclusive_group()
    what.add_argument("--one", metavar="JOB", help="runs only this job, and ends")
    what.add_argument("--about", metavar="FILE", type=Path, help="writes the libraries there")
    asked.add_argument("--save-seconds", type=float, default=SAVE_SECONDS, metavar="SECONDS")
    given = asked.parse_args(arguments)
    os.umask(0o022)
    if given.about:
        _write(given.about, {"libraries": libraries()})
        return 0
    jobs, work = Path(os.environ["NEXUS_JOBS"]), Path(os.environ["NEXUS_WORK"])
    if alone:
        _close_shared_places()
    work.chmod(0o711)
    supervisor = Supervisor(jobs, work, alone=alone, save_seconds=given.save_seconds)
    if given.one:
        try:
            return 0 if supervisor.only(given.one, stopping) else STOPPED
        except Exception as problem:  # noqa: BLE001 - whoever asked sees the number and this line
            print(f"It could not work: {problem!r}", flush=True)
            return 1
    supervisor.begin()
    print("Ready to run the code of the models", flush=True)
    while not stopping.is_set():
        try:
            supervisor.turn()
        except Exception as problem:  # noqa: BLE001 - one bad job never stops the others
            print(f"A turn did not end: {problem!r}", flush=True)
        stopping.wait(0.1)
    supervisor.leave()
    return 0


if __name__ == "__main__":
    sys.exit(main())
