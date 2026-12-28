"""The engine in memory, but its blocks really run, as Airflow does with ``nexus_airflow``."""

from __future__ import annotations

from typing import Any

from nexus_blocks.step import run_step

from nexus_api.pipelines.engine import Plan
from tests.fake_engine import FakeEngine, Story


class WorkingStory(Story):
    def _one_block(self, plan: Plan, run: dict[str, Any]) -> None:
        waiting = [b for b in plan.blocks if run["tasks"][b.id]["state"] == "waiting"]
        if waiting:
            block, asked = waiting[0], run["request"]
            own = asked.settings.get(block.id, {})
            step = block.spec["step"]
            spec = block.spec | {
                "step": step | {"config": step["config"] | own},
                "run": {
                    "dag_id": plan.id,
                    "run_id": asked.id,
                    "as_of": asked.as_of.isoformat(),
                    "attempt": max(run["tasks"][block.id]["attempt"], 1),
                    "requested_by": asked.requested_by,
                },
            }
            ended = "failed" if run_step(spec) else "succeeded"
            self.outcomes.setdefault(plan.id, {})[block.id] = ended
        super()._one_block(plan, run)


class WorkingEngine(FakeEngine):
    def __init__(self) -> None:
        super().__init__()
        self.story = WorkingStory()
