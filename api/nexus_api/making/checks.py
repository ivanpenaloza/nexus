"""What Nexus looks at in the files before anything runs. The other checks run them."""

from __future__ import annotations

import re
import tomllib
from collections.abc import Mapping, Sequence
from typing import Any

from nexus_api.making import told
from nexus_api.making.jobs import packages

NO_PASSWORDS, FIXED = "No passwords inside", "Libraries are fixed"
NAMES = (NO_PASSWORDS, FIXED, *told.OF_THE_RUNNER)
# Libraries that Nexus did not have at first, and how the code calls them.
LATER = {"torch": "torch"}

SECRETS = (
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"\b(?:ghp|gho|github_pat|glpat|xox[abp])[-_][A-Za-z0-9_-]{16,}"),
    re.compile(r"[a-z][a-z0-9+]*://[^\s/:@\"']+:[^\s/@\"']+@"),
    re.compile(
        r"(?i)\b\w*(?:password|passwd|secret|token|api_?key|access_?key)\w*[\"']?\s*[:=]\s*"
        r"[\"'][^\"'\s]{6,}[\"']"
    ),
    re.compile(r"(?im)^\s*\w*(?:password|passwd|secret|token|api_?key)\w*:[ \t]+[^\s#\"']{6,}"),
)


def of_files(files: Mapping[str, str], libraries: Sequence[str]) -> list[dict[str, Any]]:
    """Every check in order; those that need the code to run are still waiting."""
    found = {NO_PASSWORDS: _password_in(files), FIXED: _not_fixed(files, libraries)}
    return [
        {
            "name": name,
            "state": "waiting" if name not in found else "failed" if found[name] else "passed",
            "why": found.get(name),
        }
        for name in NAMES
    ]


def _password_in(files: Mapping[str, str]) -> str | None:
    for path, text in sorted(files.items()):
        for shape in SECRETS:
            if there := shape.search(text):
                start = there.start() + len(there[0]) - len(there[0].lstrip())
                line = text.count("\n", 0, start) + 1
                return (
                    f"{path}, line {line} seems to have a password or a key. Take it away: "
                    "everyone in the project can read these files, and the code needs none."
                )
    return None


def _not_fixed(files: Mapping[str, str], libraries: Sequence[str]) -> str | None:
    """Only the libraries that Nexus has, in the same version."""
    there = packages(libraries)
    if "uv.lock" not in files:
        return "There is no file called uv.lock. It says the exact libraries."
    try:
        asked = tomllib.loads(files["uv.lock"]).get("package", [])
        wanted = {one["name"]: one["version"] for one in asked}
    except (tomllib.TOMLDecodeError, KeyError, TypeError, AttributeError):
        return "uv.lock is not well written."
    for name, version in wanted.items():
        if name not in there:
            return f"uv.lock asks for {name}, and Nexus does not have it."
        if version != there[name]:
            return f"uv.lock asks for {name} {version}, and Nexus has {there[name]}."
    missing = [name for name in there if name not in wanted and _is_needed(name, files)]
    if missing:
        return f"uv.lock does not say the version of {missing[0]}. Nexus has {there[missing[0]]}."
    return None


def _is_needed(library: str, files: Mapping[str, str]) -> bool:
    """A library that came later is not in the ``uv.lock`` of the models from before. It changes
    nothing for them until their code uses it."""
    if library not in LATER:
        return True
    uses = re.compile(rf"(?m)^\s*(?:import|from)\s+{LATER[library]}\b")
    return any(path.endswith(".py") and uses.search(text) for path, text in files.items())


def with_told(
    checks: list[dict[str, Any]], heard: Mapping[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    return [one | heard.get(one["name"], {}) for one in checks]
