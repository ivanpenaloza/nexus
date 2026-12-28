"""A pipeline as data: its blocks, how they are connected, and whether it can run.

{"steps": [{"id": "extract", "block": "extract.sample@1", "title": "Extract",
            "config": {}, "at": [0, 0]}, ...],
 "connections": [{"from": "extract.records", "to": "features.records"}, ...]}
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import date
from typing import Any

from pydantic import ValidationError

from nexus_blocks.registry import PLACES, catalogue
from nexus_blocks.step import run_step

STEP_ID = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
MOST_STEPS = 30


def inputs_of(definition: dict[str, Any], step_id: str) -> dict[str, str]:
    """Port -> "step.output" for everything a step reads."""
    return {
        c["to"].partition(".")[2]: c["from"]
        for c in definition["connections"]
        if c["to"].partition(".")[0] == step_id
    }


def edges(definition: dict[str, Any]) -> list[tuple[str, str]]:
    found = {
        (c["from"].partition(".")[0], c["to"].partition(".")[0]): None
        for c in definition["connections"]
    }
    return list(found)


def order(definition: dict[str, Any]) -> list[str]:
    """The steps, each after the ones it reads from."""
    waiting = {step["id"]: set() for step in definition["steps"]}
    for before, after in edges(definition):
        waiting[after].add(before)
    done: list[str] = []
    while waiting:
        ready = [step for step, needs in waiting.items() if not needs - set(done)]
        if not ready:
            raise ValueError("the blocks form a circle")
        done += ready
        for step in ready:
            del waiting[step]
    return done


def before(definition: dict[str, Any], step_id: str) -> list[str]:
    """Every step that must end before this one, in order."""
    direct = edges(definition)
    found: set[str] = set()
    look = [step_id]
    while look:
        current = look.pop()
        for first, second in direct:
            if second == current and first not in found:
                found.add(first)
                look.append(first)
    return [step for step in order(definition) if step in found]


def problems(definition: dict[str, Any]) -> list[dict[str, str]]:
    """What would stop this pipeline from running; nothing when it is right."""
    blocks = catalogue()
    steps = {step["id"]: step for step in definition["steps"]}
    found: list[dict[str, str]] = []

    def wrong(step: str, message: str) -> None:
        found.append({"step": step, "message": message})

    if not steps:
        return [{"step": "", "message": "The pipeline has no blocks."}]
    if len(steps) != len(definition["steps"]):
        wrong("", "Two blocks have the same identifier.")
    if len(steps) > MOST_STEPS:
        wrong("", f"A pipeline can have up to {MOST_STEPS} blocks.")
    for name, step in steps.items():
        if not STEP_ID.match(name):
            wrong(name, "The identifier can only have lower-case letters, digits and _.")
        block = blocks.get(step["block"])
        if block is None:
            wrong(name, f"There is no block called {step['block']}.")
            continue
        try:
            block.config(**step.get("config", {}))
        except ValidationError as refused:
            for error in refused.errors():
                wrong(name, f"{'.'.join(map(str, error['loc']))}: {error['msg']}")
        if block.places > PLACES:
            wrong(name, "It needs more memory than there is for blocks.")
        given = [
            c["to"].partition(".")[2]
            for c in definition["connections"]
            if c["to"].partition(".")[0] == name
        ]
        for port, about in block.inputs.items():
            if given.count(port) > 1:
                wrong(name, f"'{port}' is connected twice.")
            elif not about.optional and port not in given:
                wrong(name, f"Nothing is connected to '{port}'.")
    for connection in definition["connections"]:
        (one, output), (two, port) = (connection[end].split(".", 1) for end in ("from", "to"))
        if one not in steps or two not in steps:
            wrong(two, "A connection goes to a block that does not exist.")
            continue
        source, target = blocks.get(steps[one]["block"]), blocks.get(steps[two]["block"])
        if source is None or target is None:
            continue
        if output not in source.outputs or port not in target.inputs:
            wrong(two, f"'{one}.{output}' cannot be connected to '{two}.{port}'.")
        elif source.outputs[output].kind != target.inputs[port].kind:
            wrong(two, f"'{port}' needs another kind of data.")
    if not found:
        try:
            order(definition)
        except ValueError:
            wrong("", "The blocks form a circle, so none could start.")
    return found


def step_spec(
    definition: dict[str, Any],
    step_id: str,
    *,
    pipeline: dict[str, Any],
    models: dict[str, Any],
) -> dict[str, Any]:
    """Everything a step needs to know that does not depend on the run."""
    step = next(s for s in definition["steps"] if s["id"] == step_id)
    return {
        "pipeline": pipeline,
        "step": {name: step[name] for name in ("id", "block", "title", "config")},
        "inputs": inputs_of(definition, step_id),
        "before": before(definition, step_id),
        "models": models,
    }


def run_pipeline(
    definition: dict[str, Any],
    *,
    pipeline: dict[str, Any],
    models: dict[str, Any],
    dag_id: str,
    run_id: str,
    as_of: date,
    settings: dict[str, dict[str, Any]] | None = None,
    requested_by: str | None = None,
    each: Callable[[str, int], None] = lambda step, code: None,
) -> dict[str, int]:
    """The same blocks in the same order, here and without Airflow: for tests and samples.

    ``settings`` are those of this run only, as ``nexus_airflow.for_run`` adds them.
    """
    ended: dict[str, int] = {}
    direct = edges(definition)
    for step_id in order(definition):
        if any(ended.get(one, 1) for one, two in direct if two == step_id):
            continue
        spec = step_spec(definition, step_id, pipeline=pipeline, models=models)
        spec["step"]["config"] = spec["step"]["config"] | (settings or {}).get(step_id, {})
        run = {"dag_id": dag_id, "run_id": run_id, "as_of": as_of.isoformat(), "attempt": 1}
        run["requested_by"] = requested_by
        ended[step_id] = run_step({**spec, "run": run})
        each(step_id, ended[step_id])
    return ended
