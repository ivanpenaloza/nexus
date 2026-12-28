"""Where the data is kept, and how a version of it is written. No other file builds these paths.

There is a bucket for each level of the medallion, and one more for what models need. On this
computer a bucket is a folder inside the storage. <o> is the organization and <e> the environment.

<o>-nexus-<e>-bronze/                                                as it arrived, never edited
  raw/<project>/<table>/version=v0003/accounts.csv
  quarantine/<project>/<table>/version=v0003/part-00000.parquet      bad rows, with the reason
<o>-nexus-<e>-silver/                                                clean, with ids as codes
  <project>/<table>/version=v0003/part-00000.parquet
<o>-nexus-<e>-gold/                                                  ready to use
  <project>/<table>/version=v0002/part-00000.parquet
  <project>/<model>-predictions/model_version=4/date=2026-12-27/run=d000042-3f9a1c/part-00000.parquet
  <project>/<model>-performance/version=v0004/part-00000.parquet
<o>-nexus-<e>-ml/                                                    not medallion
  training-sets/<project>/<model>/version=v0005/split=train/part-00000.parquet
  code/<project>/<commit>.tar.gz
  models/<project>/<model>/training=3f9a1c/model.ubj                 from the editor
  runs/<pipeline>/<run>/<block>/try-1/log.jsonl
  mlflow/projects/<project>/<model>/                                 written only by MLflow

A version is a folder that has a ``_manifest.json``. It is written last, so nobody reads half a
version, and once it is there nothing in the folder changes. Only the standard library is used
here, because every part of Nexus reads this file.
"""

from __future__ import annotations

import errno
import hashlib
import json
import os
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from nexus_blocks import files

Layer = Literal["bronze", "silver", "gold", "training"]
LAYERS: tuple[Layer, ...] = ("bronze", "silver", "gold", "training")
SPLITS = ("train", "validation", "test")
PART = "part-00000.parquet"
MANIFEST, STARTED = "_manifest.json", "_started.json"
# Names of gold tables that Nexus writes for each model.
RESERVED = ("-predictions", "-performance")

NAME = re.compile(r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$")  # as the keys of projects and models
VERSION = re.compile(r"^version=v(\d{4,})$")
# A bucket has up to 63 characters, and in AWS its name also ends in the account and the region.
LONGEST_ORGANIZATION = 13
ENVIRONMENTS = ("local", "dev", "production")
# Names of folders in the paths above. As the name of a column, Athena refuses it and Spark gives
# the value of the folder without saying so.
NOT_COLUMNS = ("version", "split", "model_version", "date", "run")


class LakeError(Exception):
    """What is in the storage is not what it should be; the text says why."""


# Paths ---------------------------------------------------------------


def bucket(name: Literal["bronze", "silver", "gold", "ml"]) -> str:
    organization = os.environ.get("NEXUS_ORGANIZATION") or "organization"
    environment = os.environ.get("NEXUS_ENVIRONMENT") or "production"
    if not NAME.match(organization) or len(organization) > LONGEST_ORGANIZATION:
        raise ValueError(
            "NEXUS_ORGANIZATION can have lower-case letters, digits and hyphens, "
            f"up to {LONGEST_ORGANIZATION}."
        )
    if environment not in ENVIRONMENTS:
        raise ValueError(f"NEXUS_ENVIRONMENT must be one of: {', '.join(ENVIRONMENTS)}.")
    return f"{organization}-nexus-{environment}-{name}"


def table_folder(layer: Layer, project: str, name: str) -> str:
    """The folder with all the versions of a table. For a training set, the name of its model."""
    project, name = _named(project), _named(name)
    return {
        "bronze": lambda: f"{bucket('bronze')}/raw/{project}/{name}",
        "silver": lambda: f"{bucket('silver')}/{project}/{name}",
        "gold": lambda: f"{bucket('gold')}/{project}/{name}",
        "training": lambda: f"{bucket('ml')}/training-sets/{project}/{name}",
    }[layer]()


def version_folder(layer: Layer, project: str, name: str, number: int) -> str:
    return f"{table_folder(layer, project, name)}/{_version(number)}"


def quarantine_folder(project: str, name: str, number: int) -> str:
    """The rows of a file that are not good, beside the file as it arrived."""
    return f"{bucket('bronze')}/quarantine/{_named(project)}/{_named(name)}/{_version(number)}"


def predictions_folder(project: str, model: str, version: int, day: date, run: str) -> str:
    table = table_folder("gold", project, f"{model}-predictions")
    return f"{table}/model_version={version}/date={day.isoformat()}/run={_clean(run)}"


def performance_folder(project: str, model: str, number: int) -> str:
    return version_folder("gold", project, f"{model}-performance", number)


def places_of(project: str) -> list[str]:
    """Every folder that has only things of this project; its runs are under their pipelines."""
    here = _named(project)
    levels = [f"{bucket('bronze')}/raw", f"{bucket('bronze')}/quarantine", bucket("silver")]
    levels += [bucket("gold")]
    levels += [f"{bucket('ml')}/{name}" for name in ("training-sets", "code", "models")]
    return [f"{level}/{here}" for level in [*levels, f"{bucket('ml')}/mlflow/projects"]]


def split_file(split: str) -> str:
    if split not in SPLITS:
        raise ValueError(f"there is no part called {split}")
    return f"split={split}/{PART}"


def code_file(project: str, commit: str) -> str:
    return f"{bucket('ml')}/code/{_named(project)}/{_clean(commit)}.tar.gz"


def trained_folder(project: str, model: str, training: str) -> str:
    """What a training of the editor left: its model. MLflow receives a copy."""
    place = f"{bucket('ml')}/models/{_named(project)}/{_named(model)}"
    return f"{place}/training={_clean(training)}"


def model_folder(project: str, model: str) -> str:
    return f"{bucket('ml')}/mlflow/projects/{_named(project)}/{_named(model)}"


def run_folder(pipeline: str, run: str) -> str:
    """The folder of a run. One that began before the medallion stays where it is."""
    name = f"runs/{_clean(pipeline)}/{_clean(run)}"
    return name if (files.root() / name).is_dir() else f"{bucket('ml')}/{name}"


def file_name(uploaded: str) -> str:
    """The name of an uploaded file, without anything that a path should not have."""
    path = Path(uploaded.replace("\\", "/"))
    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", path.stem).strip("-_")[:80] or "file"
    return f"{stem}{path.suffix.lower()}"


def _version(number: int) -> str:
    if number < 1:
        raise ValueError("versions start at 1")
    return f"version=v{number:04d}"


def _named(name: str) -> str:
    if not NAME.match(name):
        raise ValueError(f"'{name}' cannot be the name of a folder")
    return name


def _clean(name: str) -> str:
    """The names that Airflow gives its runs have characters that folders should not."""
    return re.sub(r"[^A-Za-z0-9_-]", "-", name)


# Reading ---------------------------------------------------------------


@dataclass(frozen=True)
class Version:
    """A version that is complete."""

    folder: str
    manifest: dict[str, Any]

    @property
    def number(self) -> int:
        return int(VERSION.match(self.folder.rsplit("/", 1)[1])[1])

    @property
    def fingerprint(self) -> str:
        """What tells two versions apart: the SHA-256 of its file, or of all of them together."""
        found = [file["sha256"] for file in self.manifest["files"]]
        return found[0] if len(found) == 1 else sha256("".join(found).encode())

    def file(self, name: str | None = None) -> Path:
        """One of its files, after checking that it is still the same."""
        about = next((f for f in self.manifest["files"] if name in (None, f["name"])), None)
        if about is None:
            raise LakeError(f"{self.folder} has no file called {name}.")
        path = files.root() / self.folder / about["name"]
        if not path.is_file():
            raise LakeError(f"The file {self.folder}/{about['name']} is no longer there.")
        if sha256_of(path) != about["sha256"]:
            raise LakeError(f"The file {self.folder}/{about['name']} is not the one written.")
        return path

    def as_source(self) -> dict[str, Any]:
        """How another version says that it came from this one."""
        return {"address": self.folder, "sha256": self.fingerprint}


def open_folder(folder: str) -> Version | None:
    manifest = files.read_json(f"{folder}/{MANIFEST}")
    return Version(folder, manifest) if manifest else None


def open_version(layer: Layer, project: str, name: str, number: int) -> Version:
    found = open_folder(version_folder(layer, project, name, number))
    if found is None:
        raise LakeError(f"There is no version {number} of {name} in {layer}.")
    return found


def versions(layer: Layer, project: str, name: str) -> list[Version]:
    """The complete ones, from the first to the last."""
    folder = table_folder(layer, project, name)
    found = (open_folder(f"{folder}/{_version(n)}") for n in _numbers(folder))
    return [version for version in found if version]


def last_number(layer: Layer, project: str, name: str) -> int:
    """The highest number that anything ever took, complete or not."""
    return max(_numbers(table_folder(layer, project, name)), default=0)


def _numbers(folder: str) -> list[int]:
    path = files.root() / folder
    there = path.iterdir() if path.is_dir() else ()
    return sorted(int(found[1]) for one in there if (found := VERSION.match(one.name)))


# Writing ---------------------------------------------------------------


@dataclass
class Draft:
    """A version while it is written. Nobody sees it until ``finish``."""

    folder: str
    about: dict[str, Any]
    files: list[dict[str, Any]] = field(default_factory=list)

    @contextmanager
    def add(self, name: str, **more: Any) -> Iterator[Path]:
        """A place to write one file. It takes its name only when it is whole.

        If another try already left this file, that one stays: the same recipe gives the same rows,
        and replacing it could break a version that someone has just finished.
        """
        path = files.root() / self.folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        draft = _draft_of(path)
        try:
            yield draft
            _name_it(draft, path)
        finally:
            _put_away(draft, path)
        about = {"name": name, "sha256": sha256_of(path), "bytes": path.stat().st_size}
        about |= more
        self.files.append(about)

    def finish(self, *, rows: int, columns: list[dict[str, Any]], **more: Any) -> Version:
        """Writes the manifest, and with it the version exists."""
        manifest = {
            **self.about,
            **more,
            "rows": rows,
            "columns": columns,
            "files": self.files,
            "made_at": datetime.now(UTC).isoformat(),
        }
        if not _create(f"{self.folder}/{MANIFEST}", manifest):
            there = open_folder(self.folder)
            if there is None or there.manifest.get("recipe") != self.about.get("recipe"):
                raise LakeError(f"{self.folder} was written by someone else.")
            return there
        return Version(self.folder, manifest)


Write = Callable[[Draft], Version]


def write_version(
    layer: Layer, project: str, name: str, number: int, write: Write, *, recipe: str, **about: Any
) -> Version:
    """Writes a version whose number is already known. If it is there, that one is the answer."""
    folder = version_folder(layer, project, name, number)
    about = {"layer": layer, "project": project, "table": name, "version": number, **about}
    return write_folder(folder, write, recipe=recipe, **about)


def write_next(
    layer: Layer, project: str, name: str, write: Write, *, recipe: str, **about: Any
) -> tuple[Version, bool]:
    """Writes the next version, and says whether it is new.

    The same recipe never makes two: then the version that is already there is the answer.
    """
    table = table_folder(layer, project, name)
    while True:
        # Looked at once: a number that someone takes after this is seen in the next turn.
        begun = {n: _begun(f"{table}/{_version(n)}") for n in _numbers(table)}
        free = next((n for n, one in begun.items() if one in (recipe, None)), None)
        number = free or max(begun, default=0) + 1
        folder = f"{table}/{_version(number)}"
        if there := _finished(folder) if begun.get(number) == recipe else None:
            return there, False
        if _claim(folder, recipe):
            break
    return write_version(layer, project, name, number, write, recipe=recipe, **about), True


def write_folder(folder: str, write: Write, *, recipe: str, **about: Any) -> Version:
    if not _claim(folder, recipe):
        raise LakeError(f"{folder} already has something else, and versions never change.")
    return _finished(folder) or write(Draft(folder, {**about, "recipe": recipe}))


def _finished(folder: str) -> Version | None:
    """The version, if it is complete. One that a crash left with a link becomes a file."""
    _end_link(files.root() / folder / MANIFEST)
    return open_folder(folder)


def _claim(folder: str, recipe: str) -> bool:
    """A folder is for one recipe, for ever. Whoever has the same one can go on with it.

    It is the recipe and not the run, so a run that died never keeps a version blocked.
    """
    about = {"recipe": recipe, "at": datetime.now(UTC).isoformat()}
    return _create(f"{folder}/{STARTED}", about) or _begun(folder) == recipe


def _begun(folder: str) -> str | None:
    return (files.read_json(f"{folder}/{STARTED}") or {}).get("recipe")


def _create(key: str, content: dict[str, Any]) -> bool:
    """Writes a small file only if there is none, all or nothing."""
    path = files.root() / key
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = _draft_of(path)
    draft.write_text(json.dumps(content, ensure_ascii=False, default=str))
    try:
        return _name_it(draft, path)
    finally:
        _put_away(draft, path)


def _draft_of(path: Path) -> Path:
    """Its name begins with a dot, so nothing that reads tables takes one that a crash left."""
    return path.with_name(f".{path.name}.{uuid4().hex}.part")


def _name_it(draft: Path, path: Path) -> bool:
    """Only if nobody was first, and all or nothing. In S3 this is ``PutObject`` with
    ``If-None-Match: *``.

    A hard link does it in one step. Amazon S3 Files has none, and there it takes two:

    1. A symbolic link with the name, to the draft. The file system makes it only if the name is
       free, also for two machines at once. From then on the whole file is read through it.
    2. The draft takes the place of its link, so the bucket has a file and not a link.

    After a crash between the two, the file is there and complete, and whoever comes next does the
    second one. Repeating it changes nothing: a draft can be moved only once. The other ways are
    worse: a file opened with O_EXCL is empty at first, and after a crash it keeps the name for
    ever; and a machine that loses the network loses its lock without knowing it.
    """
    files.on_disk(draft)
    was_first = False
    try:
        os.link(draft, path)
        return True
    except FileExistsError:
        pass
    except OSError:  # AWS does not say with which error it refuses a hard link
        try:
            os.symlink(draft.name, path)
            was_first = True  # also when another one does the second step before us
        except FileExistsError:
            pass
    return _end_link(path) == draft.name or was_first


def _end_link(path: Path) -> str | None:
    """The second step of ``_name_it``, whoever did the first. Returns the draft that was first."""
    try:
        first = os.readlink(path)
    except FileNotFoundError:
        return None
    except OSError as problem:
        if problem.errno == errno.EINVAL:  # it is already a file
            return None
        raise
    if not (first.startswith(f".{path.name}.") and first.endswith(".part")):
        return None  # a link that a person made
    try:
        os.replace(path.with_name(first), path)
    except FileNotFoundError:
        files.ask_again(path.parent)  # someone else did it, maybe in another machine
    return first


def _put_away(draft: Path, path: Path) -> None:
    """Deletes a draft, but never one that already has the name: that would leave a broken link."""
    if _end_link(path) != draft.name:
        draft.unlink(missing_ok=True)


# Fingerprints ---------------------------------------------------------------


def recipe_of(**parts: Any) -> str:
    """The same for the same sources, block and settings, whatever their order.

    Everything that can change the rows must be a part of it, as the day of the run.
    """
    return sha256(json.dumps(parts, sort_keys=True, default=str).encode())


def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def sha256_of(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()
