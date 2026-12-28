"""``nexus.yaml``: what the files of a model say to train, and within which limits.

data:
  training_set: newest
train: training/trees.py
predict: inference/predict.py
settings:
  max_depth: 3
threshold: 0.2
limits:
  auc: 0.75
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Annotated, Any, Literal

import yaml
from nexus_kpi import registry as kpi_registry
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

FILE = "nexus.yaml"
TREES, NETWORK = "training/trees.py", "training/network.py"
PYTORCH = "training/pytorch.py"
PREDICT = "inference/predict.py"
Kind = Literal["trees", "network", "pytorch"]  # the ones that Nexus gives the first code of
KINDS: dict[str, Kind] = {TREES: "trees", NETWORK: "network", PYTORCH: "pytorch"}
IN_WORDS = {
    "trees": "Trees",
    "network": "Neural network",
    "pytorch": "PyTorch network",
    "other": "Own code",
}
NEWEST = "newest"

Number = int | float
Setting = bool | int | float | str | list[int | float | str]
Name = Annotated[str, Field(min_length=1, max_length=60)]


class WrongRecipe(ValueError):
    """The text says what to correct, for the person."""


class _Data(BaseModel):
    model_config = ConfigDict(extra="forbid")

    training_set: str = NEWEST

    @field_validator("training_set", mode="before")
    @classmethod
    def _known(cls, value: Any) -> str:
        if value == NEWEST or re.fullmatch(r"v?\d{1,6}", str(value)):
            return str(value)
        raise ValueError("training_set must be newest, or a version as v0002")


class Recipe(BaseModel):
    model_config = ConfigDict(extra="forbid")

    data: _Data = _Data()
    train: str
    predict: str = PREDICT
    settings: dict[Name, Setting] = Field(default={}, max_length=60)
    threshold: float = Field(default=0.5, gt=0, lt=1)
    limits: dict[Name, Number] = Field(default={}, max_length=30)

    @field_validator("train", "predict")
    @classmethod
    def _python(cls, path: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_]+(/[A-Za-z0-9_]+)*\.py", path):
            raise ValueError("train and predict must be Python files, as training/trees.py")
        return path

    @property
    def kind(self) -> Kind | Literal["other"]:
        return KINDS.get(self.train, "other")

    @property
    def number(self) -> int | None:
        """The version of the training set, or nothing for the newest."""
        asked = self.data.training_set
        return None if asked == NEWEST else int(asked.removeprefix("v"))

    @property
    def what(self) -> str:
        name, layers = IN_WORDS[self.kind], self.settings.get("layers")
        if self.kind == "trees" and "max_depth" in self.settings:
            return f"{name}, depth {self.settings['max_depth']}"
        if self.kind in ("network", "pytorch") and layers:
            each = layers if isinstance(layers, list) else [layers]
            return f"{name}, {' and '.join(map(str, each))}"
        return f"{name}, {self.train}" if self.kind == "other" else name

    @property
    def most_steps(self) -> int | None:
        most = self.settings.get("rounds", self.settings.get("epochs"))
        return most if isinstance(most, int) and most > 0 else None

    @property
    def unit(self) -> str:
        return {"trees": "Round", "other": "Step"}.get(self.kind, "Epoch")


class _Plain(yaml.SafeLoader):
    """Without references to other parts, which can make a small file enormous."""

    def compose_node(self, parent: Any, index: Any) -> Any:
        if self.check_event(yaml.AliasEvent):
            raise WrongRecipe(f"{FILE} cannot use * and & to repeat a part.")
        return super().compose_node(parent, index)


def read(files: Mapping[str, str], model_type: str) -> Recipe:
    if FILE not in files:
        raise WrongRecipe(f"There is no file called {FILE}. It says what to train.")
    try:
        found = yaml.load(files[FILE], _Plain)  # noqa: S506 - it is a safe loader
    except yaml.YAMLError as wrong:
        mark = getattr(wrong, "problem_mark", None)
        where = f", line {mark.line + 1}" if mark else ""
        raise WrongRecipe(f"{FILE}{where} is not well written.") from wrong
    except (ValueError, RecursionError) as wrong:
        if isinstance(wrong, WrongRecipe):
            raise
        raise WrongRecipe(f"{FILE} is not well written.") from wrong
    if not isinstance(found, dict):
        raise WrongRecipe(f"{FILE} is empty. It says what to train.")
    try:
        recipe = Recipe.model_validate(found)
    except ValidationError as wrong:
        raise WrongRecipe(_in_words(wrong)) from wrong
    for path in (recipe.train, recipe.predict):
        if path not in files:
            raise WrongRecipe(f"{FILE} says {path}, and there is no such file.")
    kpi_registry.discover()
    known = {kpi.name for kpi in kpi_registry.kpis_for(model_type)}
    if unknown := sorted(set(recipe.limits) - known):
        raise WrongRecipe(f"{FILE} has a limit for {unknown[0]}, and there is no such KPI.")
    return recipe


def _in_words(wrong: ValidationError) -> str:
    first = wrong.errors()[0]
    place = ".".join(str(part) for part in first["loc"] if not str(part).startswith("function"))
    if first["type"] == "missing":
        return f"{FILE} must say {place}."
    if first["type"] == "extra_forbidden":
        return f"{FILE} has {place}, and Nexus does not know what it is."
    said = first["msg"].removeprefix("Value error, ")
    return f"{FILE}, {place}: {said[:1].lower() + said[1:]}."


def write(recipe: Recipe) -> str:
    """The file, with its comments."""

    def lines(values: Mapping[str, Any]) -> str:
        return "".join(f"  {name}: {_value(value)}\n" for name, value in values.items())

    text = (
        "# What Nexus trains when you press Train\n"
        f"data:\n  training_set: {recipe.data.training_set}  # or one version, as v0002\n\n"
        f"train: {recipe.train}\npredict: {recipe.predict}\n"
    )
    if recipe.settings:
        text += f"settings:\n{lines(recipe.settings)}"
    text += (
        "\n# From this probability on, a customer counts as a yes\n"
        f"threshold: {recipe.threshold:g}\n"
    )
    if recipe.limits:
        text += f"\n# A version is made only within these limits\nlimits:\n{lines(recipe.limits)}"
    return text


def _value(value: Any) -> str:
    return yaml.safe_dump(value, default_flow_style=True, width=10_000).split("\n")[0].strip()


def checks_of(recipe: Recipe, model_type: str) -> list[dict[str, Any]]:
    """The limits as an evaluation has them: each KPI is better on one side."""
    kpi_registry.discover()
    better = {kpi.name: kpi.higher_is_better for kpi in kpi_registry.kpis_for(model_type)}
    return [
        {"kpi": name, "operator": ">=" if better[name] else "<=", "threshold": float(least)}
        for name, least in recipe.limits.items()
    ]
