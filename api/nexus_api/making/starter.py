"""The files that a model begins with. They work as they are, for the training set it has."""

from __future__ import annotations

from collections.abc import Sequence

from nexus_api.making import recipe
from nexus_api.making.jobs import packages
from nexus_api.making.recipe import NETWORK, PREDICT, PYTORCH, TREES, Kind, Recipe

SETTINGS = {
    "trees": {
        "max_depth": 3,
        "eta": 0.06,
        "subsample": 0.8,
        "colsample_bytree": 0.8,
        "min_child_weight": 8,
        "reg_lambda": 4,
        "rounds": 400,
    },
    "network": {
        "layers": [32, 16],
        "learning_rate": 0.001,
        "alpha": 0.01,
        "batch_size": 128,
        "epochs": 120,
    },
    "pytorch": {
        "layers": [32, 16],
        "dropout": 0.1,
        "learning_rate": 0.001,
        "weight_decay": 0.01,
        "batch_size": 128,
        "epochs": 120,
    },
}
SCRIPT: dict[Kind, str] = {"trees": TREES, "network": NETWORK, "pytorch": PYTORCH}
THRESHOLD = 0.2
LIMITS = {"auc": 0.7, "ks": 0.3}

COLUMNS_PY = '''"""The features that the model learns from. Take away or add names of the table."""

COLUMNS = [
{names}]
'''
MORE_PY = '''"""More features, calculated from the ones of the table.

Training and production both use this file, so a feature is always calculated in the same way.
Add the name of each new one to training/columns.py.
"""


def add(records):
    records = records.copy()
    # For example: records["use_of_limit"] = records["balance"] / records["limit"]
    return records
'''
TREES_PY = '''"""Trees with XGBoost."""

import xgboost as xgb

from features.more import add
from training.columns import COLUMNS


def train(data, settings, track):
    learn = xgb.DMatrix(add(data.train)[COLUMNS], data.train.outcome)
    check = xgb.DMatrix(add(data.validation)[COLUMNS], data.validation.outcome)
    rounds = settings.pop("rounds")
    # The last measure decides when to stop
    fixed = {"objective": "binary:logistic", "eval_metric": ["auc", "logloss"]}
    trees = xgb.train(
        fixed | settings,
        learn,
        num_boost_round=rounds,
        evals=[(learn, "train"), (check, "validation")],
        early_stopping_rounds=20,
        callbacks=[track],  # draws the curve in Nexus, and saves the progress
        verbose_eval=20,
    )
    return trees[: trees.best_iteration + 1]
'''
NETWORK_PY = '''"""A neural network."""

from sklearn.impute import SimpleImputer
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from features.more import add
from training.columns import COLUMNS


def train(data, settings, track):
    # What is missing and the scale are learned only from the training data
    records = add(data.train)[COLUMNS]
    prepare = make_pipeline(SimpleImputer(), StandardScaler()).fit(records)
    network = MLPClassifier(
        hidden_layer_sizes=settings["layers"],
        learning_rate_init=settings["learning_rate"],
        alpha=settings["alpha"],
        batch_size=settings["batch_size"],
    )
    learn = prepare.transform(records)
    # track.epochs saves the network. If its machine stops, the training goes on from there
    for epoch in track.epochs(settings["epochs"], network):
        network.partial_fit(learn, data.train.outcome, classes=[0, 1])
        if track(epoch, prepare, network):  # stops when it no longer improves
            break
    return track.best
'''
PYTORCH_PY = '''"""A neural network with PyTorch."""

import torch
from sklearn.impute import SimpleImputer
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from torch import nn

from features.more import add
from training.columns import COLUMNS


def build(inputs, layers, dropout):
    parts = []
    for size in layers:
        parts += [nn.Linear(inputs, size), nn.ReLU(), nn.Dropout(dropout)]
        inputs = size
    # One number for each record. Nexus turns it into a probability
    return nn.Sequential(*parts, nn.Linear(inputs, 1))


def train(data, settings, track):
    # What is missing and the scale are learned only from the training data
    records = add(data.train)[COLUMNS]
    prepare = make_pipeline(SimpleImputer(), StandardScaler()).fit(records)
    learn = torch.tensor(prepare.transform(records), dtype=torch.float32)
    answer = torch.tensor(data.train.outcome.to_numpy(), dtype=torch.float32)

    network = build(learn.shape[1], settings["layers"], settings["dropout"])
    optimizer = torch.optim.AdamW(
        network.parameters(),
        lr=settings["learning_rate"],
        weight_decay=settings["weight_decay"],
    )
    loss = nn.BCEWithLogitsLoss()
    # track.epochs saves both. If its machine stops, the training goes on from there
    for epoch in track.epochs(settings["epochs"], network, optimizer):
        for some in torch.randperm(len(learn)).split(settings["batch_size"]):
            optimizer.zero_grad()
            loss(network(learn[some]).squeeze(1), answer[some]).backward()
            optimizer.step()
        if track(epoch, prepare, network):  # stops when it no longer improves
            break
    return track.best
'''
PREDICT_PY = '''"""How the model is used every day: one probability for each customer."""

import xgboost as xgb

from features.more import add
from training.columns import COLUMNS


def predict(model, records):
    records = add(records)[COLUMNS]
    if isinstance(model, xgb.Booster):
        return model.predict(xgb.DMatrix(records))
    return model.predict_proba(records)[:, 1]
'''
TEST_PY = '''"""What must always be true. Nexus runs these tests before each training."""

from training.columns import COLUMNS


def test_no_feature_is_repeated():
    assert len(COLUMNS) == len(set(COLUMNS))


def test_the_answer_is_not_a_feature():
    assert "{outcome}" not in COLUMNS and "outcome" not in COLUMNS
'''
README_MD = """# {name}

{about}

- `nexus.yaml`: what to train, its settings and its limits
- `training`: how the model learns. `trees.py`, `network.py` and `pytorch.py` are three ways
- `features/more.py`: features that you calculate from the ones of the table
- `inference/predict.py`: how the model gives a probability
- `tests`: what must always be true
- `uv.lock`: the exact libraries

Press **Train** to try it. Nexus runs these files in a place without network or passwords, and
shows the results on validation data. When you like a training, press **Make a version**: Nexus
scores the test records, which these files never see, and measures the KPIs itself.
"""


def files(
    name: str, about: str, columns: Sequence[str], outcome: str, libraries: Sequence[str]
) -> dict[str, str]:
    names = "".join(f'    "{column}",\n' for column in columns)
    return {
        "README.md": README_MD.format(name=name, about=about or "What this model answers."),
        recipe.FILE: recipe.write(of_kind("trees")),
        "uv.lock": lock(libraries),
        "features/more.py": MORE_PY,
        PREDICT: PREDICT_PY,
        "tests/test_columns.py": TEST_PY.format(outcome=outcome),
        "training/columns.py": COLUMNS_PY.format(names=names),
        NETWORK: NETWORK_PY,
        PYTORCH: PYTORCH_PY,
        TREES: TREES_PY,
    }


CODE: dict[Kind, str] = {"trees": TREES_PY, "network": NETWORK_PY, "pytorch": PYTORCH_PY}


def of_kind(kind: Kind, before: Recipe | None = None) -> Recipe:
    """The settings of trees or of a network, with the data and the limits there were."""
    kept = before.model_dump(include={"data", "predict", "threshold", "limits"}) if before else {}
    first = {"threshold": THRESHOLD, "limits": LIMITS}
    return Recipe(**first | kept, train=SCRIPT[kind], settings=SETTINGS[kind])


def lock(libraries: Sequence[str]) -> str:
    text = "# The exact libraries that Nexus trains with.\nversion = 1\n"
    return text + "".join(_package(*one) for one in packages(libraries).items())


def _package(name: str, version: str) -> str:
    return f'\n[[package]]\nname = "{name}"\nversion = "{version}"\n'


def with_library(text: str, name: str, libraries: Sequence[str]) -> str:
    """A ``uv.lock`` from before Nexus had this library, now with it."""
    version = packages(libraries).get(name)
    if version is None or f'name = "{name}"' in text:
        return text
    return text.rstrip("\n") + "\n" + _package(name, version)
