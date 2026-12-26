"""Airflow starts a block with ``python -m nexus_blocks`` and sends what to do as text."""

import json
import sys

from nexus_blocks.step import give_way, run_step

if __name__ == "__main__":
    give_way()
    sys.exit(run_step(json.load(sys.stdin)))
