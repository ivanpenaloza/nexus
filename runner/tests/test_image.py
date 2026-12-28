"""The image is made only from what is in git, and always with the same versions."""

import re
import tomllib
from pathlib import Path

RUNNER = Path(__file__).resolve().parent.parent


def test_the_lock_has_the_versions_of_the_project_and_a_hash_for_each_one():
    asked = tomllib.loads((RUNNER / "pyproject.toml").read_text())["project"]["dependencies"]
    lock = (RUNNER / "requirements.lock").read_text()
    packages = re.split(r"\n(?=[a-z])", lock)[1:]
    assert len(packages) > len(asked)
    for one in packages:
        assert re.match(r"[a-z0-9-]+==\S+", one) and "--hash=sha256:" in one, one
    for one in asked:
        name, version = one.split("==")
        found = [p for p in packages if re.match(rf"{name}=={re.escape(version)}(\+cpu)?[ ;]", p)]
        assert found, f"{one} is not in requirements.lock; its first lines say how to make it again"


def test_what_the_image_begins_with_never_changes():
    lines = (RUNNER / "Dockerfile").read_text().splitlines()
    begins = [line for line in lines if line.startswith("FROM ")]
    assert begins and all(re.search(r"@sha256:[0-9a-f]{64}$", line) for line in begins)
