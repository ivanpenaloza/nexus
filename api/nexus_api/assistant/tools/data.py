"""The tables of a project in bronze, silver and gold, and its training sets; never records."""

from __future__ import annotations

from typing import Any

from nexus_api import tables
from nexus_api.assistant.privacy import clean, clean_problem
from nexus_api.assistant.tools import InProject, Work, tool
from nexus_api.pipelines import datasets

STATES = {
    "empty": "no file has arrived yet",
    "moving": "Nexus is making its next version now",
    "paused": "it waits, because its pipeline is paused",
    "ready": "its newest version is good to use",
    "stopped": "the last attempt stopped; the last good version, if there is one, stays in use",
}
MOST_VERSIONS = 6


@tool(
    "pipelines",
    """The tables of a project: their version in bronze, silver and gold, the days they cover, what
    each one is made from, and what is waiting or stopped. Also its training sets.""",
    "Reading the data of {project}",
)
def read_data(work: Work, asked: InProject) -> Any:
    found = datasets.tables_of(work.db, work.project(asked.project).id)
    return {"tables": [_about(tables.out(work.db, one, found)) for one in found.values()]}


class OneTable(InProject):
    table: str


@tool(
    "pipelines",
    """One table or training set: its last versions, how many rows were bad and why, its columns,
    and the size of the training, validation and test data. Use it to say why a file stopped.""",
    "Reading the table {table}",
)
def read_table(work: Work, asked: OneTable) -> Any:
    project = work.project(asked.project)
    dataset = tables.find(work.db, project, asked.table)
    found = tables.detail(work.db, dataset, datasets.tables_of(work.db, project.id))
    current = next((v for v in found["versions"] if v["is_current"] and v["layer"] != "bronze"), {})
    return _about(found) | {
        "columns": [
            {"name": c["name"], "type": c["type"], "rows_without_it": c["missing"]}
            for c in current.get("columns", [])
        ],
        "last_versions": [_version(one) for one in found["versions"][:MOST_VERSIONS]],
        "versions_total": len(found["versions"]),
    }


def _about(table: dict[str, Any]) -> dict[str, Any]:
    return {
        "table": table["key"],
        "name": table["name"],
        "about": clean(table["description"]),
        "kind": {"table": "uploaded", "shared": "gold", "training": "training set"}[table["kind"]],
        "state": STATES[table["state"]],
        "why_it_stopped": clean_problem(table["problem"]),
        "levels": {
            level: {"version": one["number"], "rows": one["rows"], "bad_rows": one["bad_rows"]}
            for level, one in table["levels"].items()
            if one
        },
        "days_it_covers": table["days"],
        "made_from": [one["name"] for one in table["sources"]],
        "used_by": [one["name"] for one in table["used_by"]],
    }


def _version(one: dict[str, Any]) -> dict[str, Any]:
    detail = one["detail"]
    bad = detail.get("quarantine")
    return {
        "level": one["layer"],
        "version": one["number"],
        "in_use": one["is_current"],
        "state": one["state"],
        "rows": one["rows"],
        "made_from": [f"{s['name']}, version {s['number']}" for s in one["sources"]],
        "by": one["created_by"],
        "at": one["created_at"],
        "days_between_training_and_test": detail.get("gap"),
        "parts": detail.get("parts"),
        "bad_rows": {
            "rows": bad["rows"],
            "of": bad["of"],
            "percent": round(100 * bad["share"], 1),
            "why": [r | {"reason": clean_problem(r["reason"])} for r in bad["reasons"]],
        }
        if bad
        else None,
    }
