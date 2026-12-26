"""The two files that Airflow reads for each pipeline."""

from __future__ import annotations

import json
import re
from pathlib import Path

from nexus_api.pipelines.engine import Plan

OURS = re.compile(r"^nexus-d\d{6}(-past)?\.(json|py)$")

# Airflow only opens files that mention both of its words, "airflow" and "DAG".
DAG_FILE = '''"""Written by Nexus. To change it, publish the pipeline again there."""

from airflow.sdk import DAG
from nexus_airflow import build

dag: DAG = build(__file__)
'''


def files_of(plan: Plan) -> dict[str, str]:
    content = {
        "dag_id": plan.id,
        "title": plan.title,
        "description": plan.description,
        "project": plan.project,
        "mode": plan.mode,
        "schedule": plan.schedule,
        "timezone": plan.timezone,
        "starts": plan.starts.isoformat(),
        "max_hours": plan.max_hours,
        "steps": [vars(block) for block in plan.blocks],
        "edges": [list(edge) for edge in plan.order],
    }
    text = json.dumps(content, indent=2, ensure_ascii=False, default=str) + "\n"
    return {f"{plan.id}.py": DAG_FILE, f"{plan.id}.json": text}


def keep(folder: Path, wanted: dict[str, str]) -> None:
    """Leaves exactly these files. Files that Nexus did not write are not touched."""
    folder.mkdir(parents=True, exist_ok=True)
    for name, content in sorted(wanted.items()):  # the .json before the .py that reads it
        path = folder / name
        if path.exists():
            continue  # a published pipeline never changes
        draft = folder / f".{name}.part"
        draft.write_text(content)
        draft.replace(path)
    for path in folder.iterdir():
        if OURS.match(path.name) and path.name not in wanted:
            path.unlink(missing_ok=True)
