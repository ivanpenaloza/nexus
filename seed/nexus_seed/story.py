"""The credit card default project: three versions and eight months of evaluations.

Everything follows from the day the seed runs. An outcome takes 90 days, so the last
month evaluated is the last one whose 90 days have passed.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

import pandas as pd

from nexus_seed.customers import FEATURES, customers
from nexus_seed.training import Trained, train

PROJECT = "sample-credit-card-default"
MODEL = "card-default"
OUTCOME_DAYS = 90
MONTHS = 8
CUSTOMERS_A_MONTH = 24_000
CUT = 0.2  # from this probability on, the bank would review the customer
# What the people of the project added to its maps: one of each kind.
MAPS = [
    {"kind": "street_map", "name": "Country to street"},
    {
        "kind": "area_map",
        "name": "Sales regions",
        "settings": {
            "areas": [
                {
                    "id": "north",
                    "name": "North",
                    "states": ["02", "03", "05", "08", "10", "19", "25", "26", "28", "32"],
                },
                {
                    "id": "west",
                    "name": "West and Bajío",
                    "states": ["01", "06", "11", "14", "16", "18", "22", "24"],
                },
                {
                    "id": "centre",
                    "name": "Centre",
                    "states": ["09", "13", "15", "17", "21", "29"],
                },
                {
                    "id": "south-east",
                    "name": "South-east",
                    "states": ["04", "07", "12", "20", "23", "27", "30", "31"],
                },
                {
                    "id": "capital-south",
                    "name": "Mexico City, south",
                    "polygon": [
                        [-99.26, 19.39],
                        [-99.15, 19.41],
                        [-99.04, 19.38],
                        [-99.06, 19.27],
                        [-99.16, 19.24],
                        [-99.25, 19.29],
                    ],
                },
            ]
        },
    },
    {"kind": "column_map", "name": "3D columns"},
]
CHECKS = [
    {"kpi": "ks", "operator": ">=", "threshold": 0.35},
    {"kpi": "auc", "operator": ">=", "threshold": 0.75},
    {"kpi": "calibration_error", "operator": "<=", "threshold": 0.02},
]


@dataclass(frozen=True)
class Plan:
    """One version. Months count back from the last evaluated month, which is 0."""

    version: int
    trained_on: tuple[int, int]
    customers: int
    settings: dict
    evaluated_on: tuple[int, int]
    about: str
    # Evaluating this month is what puts the version in production.
    production_after: int | None = None


PLANS = [
    Plan(
        1,
        (-19, -17),
        3_000,
        {"max_depth": 1, "eta": 0.2},
        (-7, -5),
        "one question per tree",
        production_after=None,  # it was already there when the evaluations begin
    ),
    Plan(
        2,
        (-13, -9),
        5_000,
        {"max_depth": 3, "eta": 0.08, "subsample": 0.8},
        (-7, 0),
        "up to three questions per tree",
        production_after=-6,
    ),
    Plan(
        3,
        (-7, -3),
        12_000,
        {
            "max_depth": 4,
            "eta": 0.05,
            "subsample": 0.8,
            "colsample_bytree": 0.8,
            "min_child_weight": 8,
            "reg_lambda": 4,
        },
        (-2, 0),
        "up to four questions per tree, more customers",
    ),
]


@dataclass(frozen=True)
class Month:
    first: date

    @property
    def last(self) -> date:
        return self.plus(1).first - timedelta(days=1)

    def plus(self, months: int) -> "Month":
        count = self.first.year * 12 + self.first.month - 1 + months
        return Month(date(count // 12, count % 12 + 1, 1))

    def __str__(self) -> str:
        return f"{self.first:%B %Y}"

    @property
    def known_on(self) -> date:
        """The first day when every outcome of the month is known."""
        return self.last + timedelta(days=OUTCOME_DAYS + 1)


def last_month(as_of: date) -> Month:
    month = Month(as_of.replace(day=1))
    while month.known_on > as_of:
        month = month.plus(-1)
    return month


def at(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), UTC)


class Story:
    """Trains and scores on demand; the same day always gives the same numbers."""

    def __init__(self, as_of: date) -> None:
        self.last = last_month(as_of)
        self.steady_until = self.last.plus(-19).first
        self._trained: dict[int, Trained] = {}

    def training_months(self, plan: Plan) -> tuple[Month, Month]:
        return self.last.plus(plan.trained_on[0]), self.last.plus(plan.trained_on[1])

    def trained_at(self, plan: Plan) -> datetime:
        """Four in the afternoon of the day when the outcomes it learned from were known."""
        return at(self.training_months(plan)[1].known_on, 16)

    def trained(self, plan: Plan) -> Trained:
        if plan.version not in self._trained:
            first, last = self.training_months(plan)
            learned_from = customers(first.first, last.last, plan.customers, self.steady_until)
            self._trained[plan.version] = train(learned_from, plan.settings)
        return self._trained[plan.version]

    def notes(self, plan: Plan) -> str:
        first, last = self.training_months(plan)
        return (
            f"XGBoost, {self.trained(plan).best_round + 1} trees, {plan.about}. Learned from "
            f"{plan.customers:,} invented customers, {first} to {last}."
        )

    def months(self) -> list[tuple[int, Month]]:
        return [(back, self.last.plus(back)) for back in range(1 - MONTHS, 1)]

    @staticmethod
    def evaluated(back: int) -> list[Plan]:
        return [p for p in PLANS if p.evaluated_on[0] <= back <= p.evaluated_on[1]]

    def scored(self, back: int, month: Month) -> pd.DataFrame:
        """The customers of a month with the score of each version evaluated on it."""
        frame = customers(month.first, month.last, CUSTOMERS_A_MONTH, self.steady_until)
        for plan in self.evaluated(back):
            frame[f"score_v{plan.version}"] = self.trained(plan).score(frame[FEATURES])
        return frame
