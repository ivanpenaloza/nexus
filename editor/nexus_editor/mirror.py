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
from collections.abc import Iterator
from pathlib import Path
from typing import Any, Literal, NamedTuple, Protocol

from nexus_editor.nexus import Closed, Refused, Unreachable

# What tools leave in a folder. Also everything in a folder with a name that begins with a point.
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
        self.refused: dict[str, tuple[str | None, str]] = {}  # what was refused, and why
        self.conflicts: dict[str, Agreed] = {}  # what Nexus has in each
        self.waiting: list[str] = []
        self._last_signs: dict[str, tuple[int, int, int]] = {}
        self._known: dict[str, Found] = {}
        self.agreed = self._read_notes()

    # Opening ---------------------------------------------------------------

    def open(self) -> None:
        """Leaves the folder ready, with what the person had not saved the last time."""
        self.is_closed = False
        self.folder.mkdir(parents=True, exist_ok=True)
        self.turn()
        if self.problem:
            raise Unreachable(self.problem)

    # Every second ---------------------------------------------------------------

    def turn(self) -> None:
        with self.lock:
            if self.is_closed:
                return
            try:
                self._turn()
                self.problem = None
            except Closed as no:
                self.is_closed = True
                self.problem = f"{no} Open this model again from Nexus."
            except Unreachable as no:
                self.problem = f"{no} What you write stays here and is saved later."
            except TooMany:
                self.problem = "There are too many files here. Nexus only keeps the code of models."
            except OSError as no:
                self.problem = f"The folder cannot be used: {no.strerror}."

    def _turn(self) -> None:
        theirs = self.nexus.files()
        versions = {file["path"]: file["version"] for file in theirs["files"]}
        mine = self._look()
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
            self.agreed.pop(path, None)
            if mark is not None:
                self._give(path, mark, None)
        elif mark is None:
            self._take(path, version, mark)
        else:
            self._compare(path, mark, version)

    def _give(self, path: str, mark: str | None, was: Agreed | None) -> None:
        if path in self.refused and self.refused[path][0] == mark:
            return  # nothing changed since Nexus said no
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

    def _take(self, path: str, version: int | None, mark: str | None) -> None:
        target = self.folder / path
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
        got = self.nexus.text(path)
        content = got["text"].encode()
        try:
            self._put(target, content)
        except OSError as no:
            self.refused[path] = (mark, f"It cannot be written here: {no.strerror}.")
            return
        self.agreed[path] = Agreed(got["version"], sha256(content))
        self._last_signs[path] = _sign(target)

    def _compare(self, path: str, mark: str, version: int) -> None:
        known = self.conflicts.get(path)
        if known and known.version == version and known.mark != mark:
            return
        got = self.nexus.text(path)
        content = got["text"].encode()
        there = Agreed(got["version"], sha256(content))
        if there.mark == mark:
            self.agreed[path] = there
            self.conflicts.pop(path, None)
            return
        self._put(self.theirs(path), content)
        self.conflicts[path] = there

    # What the person asks ---------------------------------------------------------------

    def theirs(self, path: str) -> Path:
        """The text of Nexus of a file that both changed, to look at it."""
        return self.notes / "theirs" / path

    def resolve(self, path: str, keep: Literal["mine", "theirs"]) -> None:
        with self.lock:
            there = self.conflicts.pop(path, None)
            if there is None:
                return
            if keep == "theirs":
                content = self.theirs(path).read_bytes()
                self._put(self.folder / path, content)
                self._last_signs[path] = _sign(self.folder / path)
            # From now on only one side has changed, or none.
            self.agreed[path] = there
            self.turn()

    def not_saved(self) -> str | None:
        """Why Nexus does not have what is in the folder, or None when it does."""
        if self.problem:
            return self.problem
        if self.conflicts:
            return f"{next(iter(self.conflicts))} was changed in two places. Choose one first."
        if self.refused:
            path, (_, why) = next(iter(self.refused.items()))
            return f"{path} is not saved in Nexus. {why}"
        return f"{self.waiting[0]} is not saved yet." if self.waiting else None

    def state(self) -> dict[str, Any]:
        with self.lock:
            return {
                "problem": self.problem,
                "closed": self.is_closed,
                "waiting": list(self.waiting),
                "refused": {path: why for path, (_, why) in self.refused.items()},
                "conflicts": {path: str(self.theirs(path)) for path in self.conflicts},
                "files": len(self.agreed),
            }

    # The folder ---------------------------------------------------------------

    def _look(self) -> dict[str, Found]:
        found = {}
        for count, (path, file) in enumerate(self._walk(self.folder)):
            if count >= MOST_FILES:
                raise TooMany
            try:
                sign = _sign(file)
                known = self._known.get(path)
                mark = known.mark if known and known.sign == sign else self._mark_of(file)
            except FileNotFoundError:
                continue
            if mark is not None:
                found[path] = Found(sign, mark)
        self._known = found
        return found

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
            raise NotText(f"A file can have up to {LARGEST // 1000} KB.")
        try:
            content = (self.folder / path).read_bytes()
        except FileNotFoundError:
            return None
        if sha256(content) != mark:
            return None
        try:
            return content.decode()
        except UnicodeDecodeError as no:
            raise NotText("Only files with text can be in Nexus.") from no

    def _put(self, target: Path, content: bytes) -> None:
        """At once, so VS Code never reads half of it."""
        self.notes.mkdir(parents=True, exist_ok=True)
        target.parent.mkdir(parents=True, exist_ok=True)
        draft = self.notes / "draft"
        draft.write_bytes(content)
        draft.replace(target)

    # What both had ---------------------------------------------------------------

    def _read_notes(self) -> dict[str, Agreed]:
        try:
            kept = json.loads((self.notes / "agreed.json").read_text())
            return {path: Agreed(int(one[0]), str(one[1])) for path, one in kept.items()}
        except (FileNotFoundError, ValueError, TypeError, LookupError, AttributeError):
            return {}

    def _write_notes(self) -> None:
        text = json.dumps(self.agreed, sort_keys=True)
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
