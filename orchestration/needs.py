"""Prints the packages the blocks need, read from the pyproject files given."""

import sys
import tomllib

for file in sys.argv[1:]:
    with open(file, "rb") as text:
        project = tomllib.load(text)["project"]
    for need in project["dependencies"] + project["optional-dependencies"].get("run", []):
        if not need.startswith("nexus-"):
            print(need)
