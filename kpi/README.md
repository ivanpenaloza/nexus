# nexus_kpi

Credit card model KPIs, charts and a map, as plug-ins for Michelangelo's evaluator.

Nothing here runs on its own. Michelangelo's evaluator loads these metrics and chart builders by import path, computes them (overall and per segment), and writes the result into a Michelangelo evaluation report. Studio shows the report under **Train & Evaluate → Evaluations**.

## What each model type gets

| Model type | KPIs | Graphics |
|---|---|---|
| `binary` | AUC, Gini, KS, average precision, accuracy, precision, recall, F1, calibration error, top-decile lift, top-decile capture | ROC, precision-recall and confusion matrix (from Michelangelo), KS curve, lift by decile, cumulative gain, calibration, map |
| `categorical` | accuracy, macro F1, weighted F1 | observed and predicted classes, map |

The map appears when the data has latitude and longitude columns. It shows a sample of at most 3,000 records, because the points are stored inside the report.

## Evaluate a file

Use Michelangelo's Python environment (`michelangelo/python/.venv`) with this package installed (`pip install -e kpi`).

```bash
export MA_API_SERVER=<api-server-host>:15566
nexus-eval scores.csv --project credit-cards --model default-xgb --model-type binary \
  --column prediction=score --column target=defaulted \
  --column latitude=lat --column longitude=lng --column id=customer_id \
  --hover region --hover credit_limit \
  --segment region --require "ks>=0.3"
```

- `--segment` splits every KPI by that column.
- `--require` makes the command fail when a KPI misses the threshold; the report is still stored.
- `--dry-run` evaluates without storing.
- Categorical targets and predictions must be integer codes from 0.

## Evaluate in a pipeline

[pipelines/credit_evaluation.py](pipelines/credit_evaluation.py) is a Uniflow pipeline that loads scored records, runs Michelangelo's evaluator task with the same configuration, and stores the report.

## Add a model type, a KPI or a graphic

Each is one new file; nothing existing is edited.

| To add | Create | It is |
|---|---|---|
| A KPI | `nexus_kpi/metrics/<name>.py` | A `torchmetrics.Metric` class decorated with `@kpi("name", model_types=(...))` |
| A graphic | `nexus_kpi/charts/<name>.py` | A function `(df, params) -> list[Chart]` decorated with `@graphic("name", model_types=(...), roles=(...))` |
| A model type | `nexus_kpi/model_types/<name>.py` | A call to `model_type("name", label=..., roles={...})` |

A separate package can register the same way through the `nexus_kpi.plugins` entry point group.

## Changes made to Michelangelo for this

- `go/cmd/apiserver/main.go`: the evaluation report API is switched on. Upstream's published API server does not serve it, so this repository builds its own image (`deploy/docker/apiserver.Dockerfile`).
- `python/michelangelo/lib/evaluator`: a `chart_builders` setting lets plug-ins add charts to a report.
- `javascript/packages/core`: the Evaluations list and report page, with chart renderers and the Leaflet map. A point chart whose axes are `longitude` and `latitude` is drawn on a map.

## Map tiles

The map uses OpenStreetMap's public tile server by default. Each map view requests tiles from it, which reveals the area being viewed but none of the records. To use an internal tile server, pass `map: { tileUrl, attribution }` in the app's dependencies (`michelangelo/javascript/app/App.tsx`).
