"""Airflow starts a block with ``python -m nexus_blocks`` and sends what to do as text.

With ``ended`` it only writes down how a block ended, when it was killed and could not do it.
"""

import json
import sys

from nexus_blocks.step import give_way, run_step, write_end

if __name__ == "__main__":
    asked = json.load(sys.stdin)
    if sys.argv[1:] == ["ended"]:
        write_end(**asked)
    else:
        give_way()
        sys.exit(run_step(asked))
