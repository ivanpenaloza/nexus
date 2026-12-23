import numpy as np

MAX_POINTS = 300


def thin(*series: np.ndarray, limit: int = MAX_POINTS) -> list[list[float]]:
    """Downsample aligned curves to at most `limit` points, keeping both ends."""
    size = len(series[0])
    if size <= limit:
        return [np.asarray(s, dtype=float).tolist() for s in series]
    keep = np.unique(np.linspace(0, size - 1, limit).round().astype(int))
    return [np.asarray(s, dtype=float)[keep].tolist() for s in series]
