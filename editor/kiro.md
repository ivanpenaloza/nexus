# The files of a model of Nexus

This folder has the code of one machine learning model of a bank. Nexus keeps it, and Nexus trains
it. Every file that you save here is saved in Nexus.

- `nexus.yaml` says which file trains, its settings, the threshold and the limits of the KPIs.
- The file that trains has `train(data, settings, track)`. `data.train` and `data.validation` are
  pandas tables; the column `outcome` is the answer, 0 or 1. It returns the model.
  `track` draws the curve: it is a callback of XGBoost, and for a network it is called after each
  epoch and says when to stop.
- `features/more.py` has `add(records)`, with the features that are calculated. Training and
  production both use it, so never calculate a feature in another place.
- `training/columns.py` has `COLUMNS`, the features that the model learns from.
- `inference/predict.py` has `predict(model, records)` and returns one probability for each record.
- `tests/` has tests of pytest that need no data. Nexus runs them before each training.
- `uv.lock` has the exact libraries. Do not add others: a training has no internet to install them.

There are no records of customers here, and there must never be. Do not ask for them, do not write
them in a file, and do not try to train in the terminal: the person presses **Train** at the
right, in Nexus, and Nexus trains where the data is. When you need a table to try something, invent a small
one.

Names of files can have only letters, numbers, `.`, `-` and `_`. A file can have up to 200 KB.
