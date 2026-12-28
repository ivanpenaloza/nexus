"""The rules of a table: what each column means and what a good row is.

They are chosen when the table is created, with a first idea taken from the file, and copied into
each version that arrives. So cleaning a version again always gives the same.
"""

from __future__ import annotations

import re
import unicodedata
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from nexus_blocks.lake import NOT_COLUMNS

if TYPE_CHECKING:
    import pyarrow as pa

Kind = Literal["id", "whole", "number", "text", "day", "yes_no", "personal"]
MOST_BAD_IN_A_DAY = 20.0  # percent; one broken month in twenty-four is only 4% of a file
SOME_ROWS = 100  # with fewer, a share says nothing


class Column(BaseModel):
    """``personal`` says who someone is, as a name or a phone. It never leaves bronze."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    kind: Kind
    required: bool = False
    least: float | None = None
    most: float | None = None
    day_first: bool = False  # 31/12/2026 instead of 2026-12-31

    @model_validator(mode="after")
    def _makes_sense(self) -> Column:
        if self.name.lower() in NOT_COLUMNS:
            raise ValueError(
                f"a column cannot be called {self.name}, because folders of the storage are "
                "called like that. Change its name in the file"
            )
        if self.kind not in ("whole", "number") and (self.least, self.most) != (None, None):
            raise ValueError(f"{self.name} is not a number, so it has no smallest or largest value")
        if self.least is not None and self.most is not None and self.least > self.most:
            raise ValueError(f"the smallest value of {self.name} is above the largest one")
        return self


class Rules(BaseModel):
    model_config = ConfigDict(extra="forbid")

    columns: list[Column] = Field(min_length=1, max_length=500)
    # The columns that together say which row it is: there is only one good row for each.
    key: list[str] = Field(min_length=1, max_length=5)
    # The day that a row is about, and how many days later the bank really has it.
    day: str | None = None
    known_after: int = Field(default=0, ge=0, le=3650)
    # What happened later, as a missed payment. It is what a model learns to say.
    outcome: str | None = None
    # Whether each file brings only what is new. Otherwise each file has everything.
    adds: bool = False
    most_bad: float = Field(default=5, ge=0, le=100)  # percent of the rows of a file

    @model_validator(mode="after")
    def _makes_sense(self) -> Rules:
        kinds = {column.name: column.kind for column in self.columns}
        if len({name.lower() for name in kinds}) != len(self.columns):
            raise ValueError("two columns have the same name")
        if sum(kind == "id" for kind in kinds.values()) > 1:
            raise ValueError("only one column can be the id of the customer")
        for name in [*self.key, *filter(None, (self.day, self.outcome))]:
            if name not in kinds:
                raise ValueError(f"there is no column called {name}")
            if kinds[name] == "personal":
                raise ValueError(f"{name} is personal, so it cannot be used")
        if self.day and kinds[self.day] != "day":
            raise ValueError(f"{self.day} is not a day")
        if self.outcome and kinds[self.outcome] not in ("yes_no", "whole", "number"):
            raise ValueError(f"{self.outcome} must be yes or no, or a number")
        if self.outcome and (self.outcome in self.key or not self.day or not self.id):
            raise ValueError("an outcome needs the id of the customer and the day it is about")
        return self

    @property
    def id(self) -> str | None:
        return next((c.name for c in self.columns if c.kind == "id"), None)

    @property
    def kept(self) -> list[Column]:
        """The columns that go to silver."""
        return [column for column in self.columns if column.kind != "personal"]

    def is_needed(self, column: Column) -> bool:
        return (
            column.required
            or column.kind == "id"
            or column.name in (*self.key, self.day, self.outcome)
        )


# A first idea ---------------------------------------------------------------

# They look at the name as ``_plain`` leaves it: without accents, spaces or capital letters.
_WHO = r"(accounts?|acct|customer|cust|client|contract|cuenta|cliente|contrato)"
_CODE = r"(id|no|nr|nro|num|number|numero|key|code|clave|codigo)"
_ID = re.compile(rf"^id$|(^|_){_WHO}_?{_CODE}$|^{_CODE}_?(de_|del_|la_|el_)*{_WHO}$|^{_WHO}$")
_PERSONAL = re.compile(
    r"^names?$|(^|_)((first|last|middle|full|holder|cardholder|user|person|customer|client|account)"
    r"_?names?|surname|nombres?|apellidos?|titular|rfc|curp|nss|ssn|social_security|tax_id|"
    r"(cell|tele)?_?phone|mobile|telefono|celular|movil|whatsapp|e?_?mail|correo|address|direccion|domicilio|street|calle|zip|postcode|postal_code|"
    r"codigo_postal|cp|birth\w*|nacimiento|card_number|tarjeta|clabe|passport|pasaporte)(_|$)"
)
_LOOKS_PERSONAL = re.compile(
    r"^([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}|[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d|[^@\s]+@[^@\s]+\.\w+"
    r"|\d{15,19})$"
)
_OUTCOME = re.compile(r"(^|_)(default(ed)?|outcome|target|label|incumpl\w+|moroso)(_|$)", re.I)
_YEAR_FIRST = re.compile(r"^\d{4}-\d{2}-\d{2}([ T]\d.*)?$")
_DAY_FIRST = re.compile(r"^\d{2}/\d{2}/\d{4}$")
_WHOLE = re.compile(r"^[+-]?\d{1,18}$")
_NUMBER = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")
_BOTH = (
    {"0", "1"},
    {"yes", "no"},
    {"si", "no"},
    {"sí", "no"},
    {"true", "false"},
    {"y", "n"},
)


def first_idea(rows: pa.Table) -> dict[str, Any]:
    """Rules to begin with, from some rows of a file. A person looks at them and corrects them."""
    columns = [
        _guess(name, rows.column(name).drop_null().to_pylist()) for name in rows.schema.names
    ]
    ids = [c for c in columns if c["kind"] == "id"]
    for column in ids[1:]:  # only the first becomes codes, so another number stays in bronze
        column["kind"] = "personal"
    day = next((c["name"] for c in columns if c["kind"] == "day"), None)
    outcome = next((c["name"] for c in columns if _is_outcome(c)), None)
    key = [ids[0]["name"]] if ids else []
    if day:
        key.append(day)
    if not key:
        key = [c["name"] for c in columns if c["kind"] != "personal"][:1]
    for column in columns:
        column["required"] = column["name"] in (*key, outcome)
    if not (ids and day):
        outcome = None
    return {"columns": columns, "key": key, "day": day, "outcome": outcome}


def _plain(name: str) -> str:
    """ "Número Cliente" and "numeroCliente" are numero_cliente."""
    name = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name)
    letters = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", letters.lower()).strip("_")


def _is_outcome(column: dict[str, Any]) -> bool:
    return column["kind"] in ("yes_no", "whole") and bool(_OUTCOME.search(column["name"]))


def _guess(name: str, values: list[str]) -> dict[str, Any]:
    values = [value.strip() for value in values]
    column = {"name": name, "kind": "text", "required": False, "day_first": False}

    def all_are(pattern: re.Pattern[str]) -> bool:
        return bool(values) and all(pattern.match(value) for value in values)

    plain = _plain(name)
    if _PERSONAL.search(plain) or (values and _share(values, _LOOKS_PERSONAL) > 0.5):
        column["kind"] = "personal"
    if _ID.search(plain) and not _PERSONAL.search(plain) and not all_are(_YEAR_FIRST):
        column["kind"] = "id"
    if column["kind"] != "text":
        return column
    if all_are(_YEAR_FIRST):
        column["kind"] = "day"
    elif all_are(_DAY_FIRST):
        column |= {"kind": "day", "day_first": True}
    elif values and {value.lower() for value in values} in _BOTH:
        column["kind"] = "yes_no"
    elif all_are(_WHOLE) and not any(re.match(r"^0\d", value) for value in values):
        column["kind"] = "whole"
    elif all_are(_NUMBER) and not any(re.match(r"^0\d", value) for value in values):
        column["kind"] = "number"
    return column


def _share(values: list[str], pattern: re.Pattern[str]) -> float:
    return sum(bool(pattern.match(value)) for value in values) / len(values)
