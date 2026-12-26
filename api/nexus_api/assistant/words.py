"""The technical terms that the speech service has to understand, in the table it asks for.

They come from the KPI catalogue, so a new KPI is understood after running this again:
    cd api && ../.venv/bin/python -m nexus_api.assistant.words ../infra/terraform/stacks/assistant

Some terms are heard well and written as they sound, such as "rock curve". ``written`` puts them
right, whichever service listens.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

from nexus_kpi import registry

LANGUAGES = {"es-US": "words-es.txt", "en-US": "words-en.txt"}
# How each one is said, for what is not in the catalogue. The second part is how it is written.
SAID = {
    "Nexus": "Nexus",
    "A.U.C.": "AUC",
    "K.S.": "KS",
    "R.O.C.": "ROC",
    "P.S.I.": "PSI",
    "F-one": "F1",
    "F-uno": "F1",
    "X.G.-Boost": "XGBoost",
    "Light-G.B.M.": "LightGBM",
    "M.L.-flow": "MLflow",
    "Air-flow": "Airflow",
    "score": "score",
    "lift": "lift",
    "log-loss": "log loss",
    "pipeline": "pipeline",
    "pipelines": "pipelines",
    "dataset": "dataset",
    "threshold": "threshold",
    "baseline": "baseline",
    "retraining": "retraining",
    "overfitting": "overfitting",
    "learning-rate": "learning rate",
    "scorecard": "scorecard",
    "stage": "stage",
    "backtesting": "backtesting",
}
# What the speech service writes for a term, in Spanish and in English, and what was said. Only
# what cannot mean anything else in Nexus: "rock" alone is left as it is.
SOUNDS_LIKE = [
    (r"(?:x|s|equis )\s?g[\s-]?b(?:oo|u|ú)st", "XGBoost"),
    (r"light\s?gbm", "LightGBM"),
    (r"(?:ml|m l|eml)[\s-]?flow", "MLflow"),
    (r"air[\s-]?flow", "Airflow"),
    (r"(curvas?|curves?) rock?", r"\1 ROC"),
    (r"rock? (curves?|auc)", r"ROC \1"),
    (r"((?:índice|coeficiente)(?: de)?) (?:genie|génie|jinny|gini)", r"\1 gini"),
    (r"data sets", "datasets"),
    (r"data set", "dataset"),
    (r"(?:bass|base) line", "baseline"),
    (r"f(?: |-)?(?:1|one|uno)", "F1"),
    (r"(?:lock|log) loss?", "log loss"),
    (r"over fitting", "overfitting"),
    (r"score card", "scorecard"),
    (r"pipe line", "pipeline"),
    (r"pipe lines", "pipelines"),
]
_SOUNDS = [(re.compile(rf"\b{said}\b", re.IGNORECASE), term) for said, term in SOUNDS_LIKE]
SPOKEN = re.compile(r"[A-Za-z]+(?:-[A-Za-z]+)*")


def written(text: str) -> str:
    """What was heard, with the technical terms written as Nexus writes them."""
    for said, term in _SOUNDS:
        text = said.sub(term, text)
    return text


def table() -> str:
    """One term in each line: how it is said, two empty columns, and how it is written."""
    registry.discover()
    labels = {k.label for kind in registry.MODEL_TYPES for k in registry.kpis_for(kind)}
    said = {}
    for label in labels:
        words = label.replace(" ", "-")
        # One with digits, signs or capitals is said in a way that only a person can write.
        if SPOKEN.fullmatch(words) and not re.search(r"[A-Z]{2}|\b[A-Z]\b", words):
            said[words.lower()] = label.lower()
    lines = [f"{spoken}\t\t\t{written}" for spoken, written in sorted((said | SAID).items())]
    return "\n".join(["Phrase\tSoundsLike\tIPA\tDisplayAs", *lines, ""])


if __name__ == "__main__":
    for name in LANGUAGES.values():
        (Path(sys.argv[1]) / name).write_text(table(), encoding="utf-8")
