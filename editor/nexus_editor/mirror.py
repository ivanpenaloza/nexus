"""The same files in a folder and in Nexus.

Three things are compared: the folder, Nexus, and what both had the last time that they were equal.
So it is known who changed a file. When only one side changed, the other follows. When both did,
nothing is lost: the file of the person stays, and they choose.
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import Any, Literal, NamedTuple, Protocol

from nexus_editor.nexus import Closed, Refused, Unreachable

# What tools leave in a folder. Also everything in a folder with a name that begins with a point.
# Nothing new is taken from there, but what Nexus already has there is kept equal as the rest.
NOT_CODE = {"__pycache__", "node_modules", "venv", "env"}
LARGEST = 200_000  # the limit of Nexus for one file
MOST_FILES = 1000  # far more than Nexus accepts: someone unpacked something here


class Reaches(Protocol):
    def files(self) -> dict[str, Any]: ...
    def text(self, path: str) -> dict[str, Any]: ...
    def save(self, path: str, text: str, version: int | None) -> int: ...
    def remove(self, path: str, version: int) -> None: ...


class Agreed(NamedTuple):
    version: int
    mark: str  # sha256 of the text


class Found(NamedTuple):
    sign: tuple[int, int, int]  # changes whenever the file is written
    mark: str


class TooMany(Exception):
    pass


class Mirror:
    """``folder`` is what the person sees; ``notes`` is a folder that they do not."""

    def __init__(self, folder: Path, notes: Path, nexus: Reaches) -> None:
        self.folder, self.notes, self.nexus = folder, notes, nexus
        self.lock = threading.RLock()
        self.problem: str | None = None
        self.is_closed = False
        self.is_reached = False  # whether Nexus answered the last time
        self.refused: dict[str, tuple[str | None, str]] = {}  # what was refused, and why
        self.never: set[str] = set()  # those of them that are not code: a picture, a result
        self.conflicts: dict[str, Agreed] = {}  # what Nexus has in each
        self.waiting: list[str] = []
        self._last_signs: dict[str, tuple[int, int, int]] = {}
        self._known: dict[str, Found] = {}
        self.agreed, self.workspace = self._read_notes()
        self._said = self._now()

    # Opening ---------------------------------------------------------------

    def open(self) -> None:
        """Leaves the folder ready, with what the person had not saved the last time."""
        with self.lock:  # a look that was going on with the key of before would close this one
            self.is_closed = False
            self.folder.mkdir(parents=True, exist_ok=True)
            self.turn()
            # With any other problem VS Code opens: it says it, and only there can it be solved.
            if self.problem and (self.is_closed or not self.is_reached):
                raise Unreachable(self.problem)

    def bring_back(self, left: Iterable[dict[str, Any]]) -> None:
        """Puts in the folder what a window had not saved when it lost its server.

        ``seen`` is when the file was written, as that window knew it. If it was written again
        since, nobody's text is chosen here: it is a file that two changed, and the person chooses.
        """
        with self.lock:
            for one in left:
                path, content = one["path"], one["text"].encode()
                parts = Path(path).parts
                if not parts or Path(path).is_absolute() or ".." in parts:
                    continue
                target = self.folder / path
                if self._is_behind_a_link(path) or target.is_symlink() or target.is_dir():
                    continue
                mark = self._mark_of(target)
                if mark == sha256(content):
                    continue
                if mark and abs(target.stat().st_mtime_ns / 1e6 - one["seen"]) > 2:
                    self.agreed[path] = Agreed(0, "")  # neither side is as it was
                self._put(target, content)

    # Every second ---------------------------------------------------------------

    def turn(self) -> None:
        with self.lock:
            if self.is_closed:
                return
            self.is_reached = True
            try:
                self._turn()
                self.problem = None
            except Closed as no:
                self.is_closed = True
                self.problem = f"{no} Open this model again from Nexus."
            except Unreachable as no:
                self.is_reached = False
                self.problem = f"{no} What you write stays here and is saved later."
            except TooMany:
                self.problem = "There are too many files here. Nexus only keeps the code of models."
            except OSError as no:
                self.problem = f"The folder cannot be used: {no.strerror}."
            finally:
                self._said = self._now()

    def _turn(self) -> None:
        theirs = self.nexus.files()
        versions = {file["path"]: file["version"] for file in theirs["files"]}
        if self.workspace not in (None, theirs["workspace"]):
            # The model was deleted and made again with the same name, and its versions begin again.
            # A version that never exists: Nexus changed every file, and the person only those that
            # are not as they were.
            self.agreed = {path: Agreed(0, was.mark) for path, was in self.agreed.items()}
            self.conflicts, self.refused = {}, {}
        self.workspace = theirs["workspace"]
        mine = self._look({*versions, *self.agreed})
        if self.agreed and not mine:
            # The whole folder went away. That is an accident, never a way to delete a model.
            self.folder.mkdir(parents=True, exist_ok=True)
            self.agreed = {}
        signs = {path: found.sign for path, found in mine.items()}
        # A file half written changes again at once, so it waits until it is quiet.
        paths = {*mine, *versions, *self.agreed}
        quiet = {path for path in paths if signs.get(path) == self._last_signs.get(path)}
        self._last_signs = signs
        # The new ones go first: another name is a new file and one that goes away.
        self.waiting = []
        for path in sorted(paths, key=lambda path: (path not in mine, path)):
            found = mine.get(path)
            self._settle(path, found.mark if found else None, versions.get(path), path in quiet)
        for of_paths in (self.refused, self.conflicts):
            for path in of_paths.keys() - paths:
                del of_paths[path]
        self._write_notes()

    def _settle(self, path: str, mark: str | None, version: int | None, is_quiet: bool) -> None:
        was = self.agreed.get(path)
        i_changed = mark != (was.mark if was else None)
        they_changed = version != (was.version if was else None)
        if not i_changed:
            self.refused.pop(path, None)
            self.conflicts.pop(path, None)
            if they_changed:
                self._take(path, version, mark)
            return
        if not is_quiet:
            self.waiting.append(path)
            return
        if not they_changed:
            self.conflicts.pop(path, None)
            self._give(path, mark, was)
        elif version is None:
            # Deleted there and changed here: what was written is worth more.
            if mark is None:
                self.agreed.pop(path, None)
            else:
                self._give(path, mark, None)
        elif mark is None:
            self._take(path, version, mark)
        else:
            self._compare(path, mark, version)

    def _give(self, path: str, mark: str | None, was: Agreed | None) -> None:
        if path in self.refused and self.refused[path][0] == mark:
            return  # nothing changed since Nexus said no
        self.never.discard(path)
        try:
            if mark is None:
                assert was is not None
                self.nexus.remove(path, was.version)
                self.agreed.pop(path, None)
                self.refused.clear()  # it could be in the way of others, or the one too many
            else:
                text = self._text(path, mark)
                if text is None:
                    self.waiting.append(path)
                    return
                version = self.nexus.save(path, text, was.version if was else None)
                self.agreed[path] = Agreed(version, mark)
            self.refused.pop(path, None)
        except Closed:
            raise
        except Refused as no:
            if no.code in ("changed", "file-gone", "name-taken", "not-found"):
                self.waiting.append(path)  # it has just changed there: the next look sees it
                if no.code != "name-taken":
                    return
            self.refused[path] = (mark, str(no))
            if mark is None and was is not None:
                # It cannot be deleted, so it comes back.
                self.agreed.pop(path, None)
        except NotText as no:
            self.refused[path] = (mark, str(no))
            # Nexus has nothing older that a training could take instead without a word.
            if was is None and not path.endswith(".py"):
                self.never.add(path)

    def _take(self, path: str, version: int | None, mark: str | None) -> None:
        target = self.folder / path
        if self._is_behind_a_link(path):
            self.refused[path] = (mark, "It cannot be written here: its folder is a link.")
            return
        if self._mark_of(target) != mark:
            self.waiting.append(path)  # the person wrote just now
            return
        if version is None:
            target.unlink(missing_ok=True)
            for above in target.relative_to(self.folder).parents:
                if above != Path("."):
                    try:
                        (self.folder / above).rmdir()
                    except OSError:
                        break  # it has something else
            self.agreed.pop(path, None)
            return
        there = self._download(path)
        if there is None:
            return
        got, content = there
        if self._mark_of(target) != mark or self._is_behind_a_link(path):
            self.waiting.append(path)  # they wrote while it was coming
            return
        try:
            self._put(target, content)
        except OSError as no:
            self.refused[path] = (mark, f"It cannot be written here: {no.strerror}.")
            return
        self.agreed[path] = got
        self._last_signs[path] = _sign(target)

    def _compare(self, path: str, mark: str, version: int) -> None:
        known = self.conflicts.get(path)
        if known and known.version == version and known.mark != mark:
            return
        got = self._download(path)
        if got is None:
            return
        there, content = got
        if there.mark == mark:
            self.agreed[path] = there
            self.conflicts.pop(path, None)
            return
        self._put(self.theirs(path), content)
        self.conflicts[path] = there

    def _download(self, path: str) -> tuple[Agreed, bytes] | None:
        try:
            got = self.nexus.text(path)
        except Closed:
            raise
        except Refused:
            self.waiting.append(path)  # it has just changed there: the next look sees it
            return None
        content = got["text"].encode()
        return Agreed(got["version"], sha256(content)), content

    # What the person asks ---------------------------------------------------------------

    def theirs(self, path: str) -> Path:
        """The text of Nexus of a file that both changed, to look at it."""
        return self.notes / "theirs" / path

    def resolve(self, path: str, keep: Literal["mine", "theirs"]) -> None:
        with self.lock:
            if path not in self.conflicts or self._is_behind_a_link(path):
                return
            there = self.conflicts.pop(path)
            if keep == "theirs":
                content = self.theirs(path).read_bytes()
                self._put(self.folder / path, content)
                self._last_signs[path] = _sign(self.folder / path)
            # From now on only one side has changed, or none.
            self.agreed[path] = there
            self.turn()

    # Both answer at once with what the last whole look found. They never wait for one that is
    # going on: it can be long when Nexus is slow, and what it says is only half.

    def not_saved(self, *, also_refused: bool = True) -> str | None:
        """Why Nexus does not have what is in the folder, or None when it does."""
        said = self._said
        if said["problem"]:
            return said["problem"]
        if said["conflicts"]:
            return f"{next(iter(said['conflicts']))} was changed in two places. Choose one first."
        stops = [path for path in said["refused"] if path not in self.never]
        if stops and also_refused:
            return f"{stops[0]} is not saved in Nexus. {said['refused'][stops[0]]}"
        return f"{said['waiting'][0]} is not saved yet." if said["waiting"] else None

    def state(self) -> dict[str, Any]:
        return self._said

    def _now(self) -> dict[str, Any]:
        return {
            "problem": self.problem,
            "closed": self.is_closed,
            "waiting": list(self.waiting),
            "refused": {path: why for path, (_, why) in self.refused.items()},
            "conflicts": {path: str(self.theirs(path)) for path in self.conflicts},
            "files": len(self.agreed),
        }

    # The folder ---------------------------------------------------------------

    def _look(self, of_nexus: Iterable[str]) -> dict[str, Found]:
        """What can be of the model, and also what Nexus has or had, wherever it is."""
        found = {}
        for count, (path, file) in enumerate(self._walk(self.folder)):
            if count >= MOST_FILES:
                raise TooMany
            found[path] = self._find(path, file)
        for path in of_nexus:
            if path not in found and not self._is_behind_a_link(path):
                found[path] = self._find(path, self.folder / path)
        self._known = {path: one for path, one in found.items() if one is not None}
        return self._known

    def _find(self, path: str, file: Path) -> Found | None:
        try:
            sign = _sign(file)
        except (FileNotFoundError, NotADirectoryError):
            return None
        known = self._known.get(path)
        mark = known.mark if known and known.sign == sign else self._mark_of(file)
        return Found(sign, mark) if mark is not None else None

    def _walk(self, folder: Path, above: str = "") -> Iterator[tuple[str, Path]]:
        """Never links: one could point outside, and what is there would go to Nexus."""
        try:
            entries = sorted(os.scandir(folder), key=lambda one: one.name)
        except FileNotFoundError:
            return
        for entry in entries:
            if entry.is_dir(follow_symlinks=False):
                if entry.name not in NOT_CODE and not entry.name.startswith("."):
                    yield from self._walk(Path(entry.path), f"{above}{entry.name}/")
            elif entry.is_file(follow_symlinks=False) and not entry.name.endswith(".pyc"):
                yield f"{above}{entry.name}", Path(entry.path)

    def _is_behind_a_link(self, path: str) -> bool:
        """What is there is of another place, so it is not read, written or deleted."""
        return any((self.folder / above).is_symlink() for above in Path(path).parents[:-1])

    def _mark_of(self, file: Path) -> str | None:
        """What tells one content from another; None when there is no file."""
        try:
            if file.is_symlink() or not file.is_file():
                return None
            about = file.stat()
            if about.st_size > LARGEST:  # it will be refused, so it is not read
                return f"large {about.st_size} {about.st_mtime_ns}"
            return sha256(file.read_bytes())
        except FileNotFoundError:
            return None

    def _text(self, path: str, mark: str) -> str | None:
        """None when it is no longer what was seen."""
        if mark.startswith("large "):
            raise NotText(f"A file can have up to {LARGEST // 1000} KB. This one stays only here.")
        try:
            content = (self.folder / path).read_bytes()
        except FileNotFoundError:
            return None
        if sha256(content) != mark:
            return None
        try:
            return content.decode()
        except UnicodeDecodeError as no:
            raise NotText("Only files with text can be in Nexus. This one stays only here.") from no

    def _put(self, target: Path, content: bytes) -> None:
        """At once, so VS Code never reads half of it."""
        self.notes.mkdir(parents=True, exist_ok=True)
        target.parent.mkdir(parents=True, exist_ok=True)
        draft = self.notes / "draft"
        draft.write_bytes(content)
        draft.replace(target)

    # What both had ---------------------------------------------------------------

    def _read_notes(self) -> tuple[dict[str, Agreed], int | None]:
        """Also of which files, by the number that Nexus gives them."""
        try:
            kept = json.loads((self.notes / "agreed.json").read_text())
            of = None
            if isinstance(kept.get("workspace"), int):  # not in the notes of older versions
                of, kept = kept["workspace"], kept["files"]
            return {path: Agreed(int(one[0]), str(one[1])) for path, one in kept.items()}, of
        except (FileNotFoundError, ValueError, TypeError, LookupError, AttributeError):
            return {}, None

    def _write_notes(self) -> None:
        text = json.dumps({"workspace": self.workspace, "files": self.agreed}, sort_keys=True)
        if text != getattr(self, "_noted", None):
            self._put(self.notes / "agreed.json", text.encode())
            self._noted = text


class NotText(Exception):
    pass


def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _sign(file: Path) -> tuple[int, int, int]:
    about = file.lstat()
    return about.st_mtime_ns, about.st_size, about.st_ino
