"""Keeps the last evaluations opened on a map in memory, so that moving the map is quick."""

import json
from functools import lru_cache
from threading import Lock

from nexus_kpi.places import Places

from nexus_api import storage
from nexus_api.models import Evaluation

_one_at_a_time = Lock()


@lru_cache(maxsize=3)
def _read(stored_as: str, model_type: str, columns: str, options: str) -> Places:
    return Places(storage.read(stored_as), model_type, json.loads(columns), json.loads(options))


def of(evaluation: Evaluation) -> Places:
    with _one_at_a_time:  # several requests of one screen would read the same file
        return _read(
            evaluation.upload.stored_as,
            evaluation.model.model_type,
            json.dumps(evaluation.columns, sort_keys=True),
            json.dumps(evaluation.options, sort_keys=True),
        )
