import numpy as np

from nexus_kpi.registry import Scored, kpi

REGRESSION = ("regression",)


def _errors(data: Scored) -> tuple[np.ndarray, np.ndarray]:
    observed = data.numbers("target")
    return data.numbers("prediction") - observed, observed


@kpi("mae", label="MAE", model_types=REGRESSION, higher_is_better=False, unit="number")
def mae(data: Scored) -> float:
    """Mean absolute error: the average size of the miss."""
    errors, _ = _errors(data)
    return float(np.abs(errors).mean())


@kpi("rmse", label="RMSE", model_types=REGRESSION, higher_is_better=False, unit="number")
def rmse(data: Scored) -> float:
    """Root mean squared error: like MAE, but large misses weigh more."""
    errors, _ = _errors(data)
    return float(np.sqrt((errors**2).mean()))


@kpi("r2", label="R²", model_types=REGRESSION, unit="number")
def r2(data: Scored) -> float:
    """Share of the variation in the observed values that the predictions explain."""
    errors, observed = _errors(data)
    return float(1 - (errors**2).sum() / ((observed - observed.mean()) ** 2).sum())


@kpi("mape", label="MAPE", model_types=REGRESSION, higher_is_better=False)
def mape(data: Scored) -> float:
    """Mean absolute error as a share of the observed value, over non-zero observations."""
    errors, observed = _errors(data)
    nonzero = observed != 0
    if not nonzero.any():
        raise ValueError("every observed value is zero")
    return float(np.abs(errors[nonzero] / observed[nonzero]).mean())


@kpi("bias", label="Bias", model_types=REGRESSION, higher_is_better=False, unit="number")
def bias(data: Scored) -> float:
    """Mean error: positive when the model predicts too high on average."""
    errors, _ = _errors(data)
    return float(errors.mean())
