"""Trains the sample models with XGBoost. Real training, on very few customers."""

from dataclasses import dataclass

import pandas as pd
import xgboost as xgb

from nexus_seed.customers import FEATURES, TARGET

STOP_AFTER = 20  # rounds without improvement on the customers held back
# What XGBoost does when nothing is said. Said here so that every run records every setting.
DEFAULTS = {"subsample": 1, "colsample_bytree": 1, "min_child_weight": 1, "reg_lambda": 1}


@dataclass(frozen=True)
class Trained:
    booster: xgb.Booster
    params: dict
    history: dict[str, list[float]]  # "train_logloss", "val_auc"...: one value per round
    best_round: int
    customers: int

    def score(self, customers: pd.DataFrame) -> pd.Series:
        """Probability of default of each customer."""
        data = xgb.DMatrix(customers[FEATURES])
        return pd.Series(
            self.booster.predict(data).astype(float),
            index=customers.index,
        ).round(6)

    def importance(self) -> dict[str, float]:
        """The share of the improvement that came from each column."""
        found = self.booster.get_score(importance_type="total_gain")
        total = sum(found.values())
        return {k: round(v / total, 4) for k, v in sorted(found.items(), key=lambda i: -i[1])}


def train(customers: pd.DataFrame, settings: dict, rounds: int = 400) -> Trained:
    params = {
        "objective": "binary:logistic",
        "eval_metric": ["logloss", "auc"],
        "seed": 1,
        "nthread": 2,
    }
    params |= DEFAULTS | settings
    held_back = customers.sample(frac=0.2, random_state=1).index
    rest = customers.drop(held_back)
    train_data = xgb.DMatrix(rest[FEATURES], rest[TARGET])
    held_data = xgb.DMatrix(customers.loc[held_back, FEATURES], customers.loc[held_back, TARGET])
    history: dict = {}
    stop = xgb.callback.EarlyStopping(rounds=STOP_AFTER, metric_name="logloss", data_name="val")
    booster = xgb.train(
        params,
        train_data,
        num_boost_round=rounds,
        evals=[(train_data, "train"), (held_data, "val")],
        evals_result=history,
        callbacks=[stop],
        verbose_eval=False,
    )
    return Trained(
        # Only the trees up to the best round, so the saved file gives these same scores.
        booster=booster[: booster.best_iteration + 1],
        params=params,
        history={
            f"{part}_{metric}": [float(v) for v in values]
            for part, metrics in history.items()
            for metric, values in metrics.items()
        },
        best_round=booster.best_iteration,
        customers=len(customers),
    )
