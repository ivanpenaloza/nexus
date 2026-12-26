# Nexus

The bank's platform for every model: register a model, evaluate it on scored records, see its KPIs, charts and maps, compare evaluations, run it every day, and keep a record of who changed what.

## What is in this repository

| Folder | What it is |
|---|---|
| `portal/` | The web screens (React, TypeScript, Vite) |
| `api/` | The API (Python, FastAPI, Postgres): accounts, projects, models, evaluations, activity log |
| `kpi/` | The KPI engine: one file per KPI, chart or model type |
| `blocks/` | The steps a pipeline is made of: extract, prepare, train, score, evaluate, check |
| `orchestration/` | Airflow: its image, and the small builder that turns a published pipeline into a DAG |
| `seed/` | The sample project: invented customers, models trained with XGBoost, four pipelines |
| `deploy/mlflow/` | The MLflow server: the record of training runs, versions and model files |
| `infra/terraform/` | Everything in AWS |
| `design/access-catalog/` | The 35 landing and log-in designs the team can choose from |
| `scripts/` | `dev.sh` starts Nexus locally; `maps.sh` downloads the street map; `ci-test.sh` runs every check |

## Run it on your computer

You need Docker. Nothing else has to be installed.

```bash
scripts/dev.sh
```

Then open http://localhost:5180 and create an account. The first start takes a few minutes while images, packages and the street map download.

| Address | What |
|---|---|
| http://localhost:5180 | Portal |
| http://localhost:8180/api/docs | API, with every endpoint documented |
| http://localhost:8281 | MLflow, with its own login: user `nexus-service`, password in `.env` |
| http://localhost:8280 | Airflow, with its own login: user `nexus`, password in `.env` |
| `localhost:5480` | Postgres (user `nexus`, password `nexus`, database `nexus`) |

Changes to files under `portal/`, `api/`, `kpi/` and `blocks/` show up without restarting. `scripts/dev.sh --reset` starts again from an empty database. Running, Nexus uses about 2.2 GB of memory, up to 1.5 GB more while pipelines run, and can never pass 7.2 GB.

The first start writes random passwords for the tools to `.env`, which git ignores. Keep that file: without it the tools cannot open their databases again, except after `--reset`.

The street map is our own copy of OpenStreetMap in `portal/public/maps/streets.pmtiles`, which git ignores, so the portal never contacts an outside map server. It has the whole country down to the main roads, and every street of one main city per state. `scripts/maps.sh` downloads it again with newer streets. To add a city, add a line to `CITIES` in `scripts/maps/build_streets.py`. The credit "© OpenStreetMap" on the maps must stay.

To work inside a ready-made environment with Python, Node, Terraform and the AWS CLI, open the folder in VS Code and choose "Reopen in Container".

The variable `NEXUS_ENVIRONMENT` says what an installation is for: `local`, `dev` or `production`. The database remembers the first answer for ever, and refuses sample data in production.

## See it with sample data

```bash
scripts/seed.sh
```

In about two minutes this creates the project "Credit card default" and adds every account of this computer to it as owner, with one map of each kind, two saved comparisons and four pipelines with a month of runs. It really trains three XGBoost models on a few thousand invented customers, evaluates them on eight past months, and records the training in MLflow, together with 45 example runs that each try other settings. Run it after you create your account; running it again only adds what is missing.

| Option | What it does |
|---|---|
| `--refresh` | Creates the project again, with months up to today |
| `--remove` | Takes it away |
| `--for USER` | Adds only that account |

A sample project in which a person changed something is never replaced or removed. The sample people `lucia.demo` (owner), `diego.demo` and `marta.demo` (editors) and `raul.demo` (viewer) can also sign in; their password is `NEXUS_SEED_PASSWORD` in `.env`. Only installations marked `local` or `dev` accept sample data. `scripts/dev.sh --seed` starts Nexus and does this in one step.

## First steps in the portal

1. **New project.** A project groups the models of one use case and the people who work on them.
2. **Register model.** Give it a name and say what kind of prediction it makes: binary, multi-class or regression.
3. **New evaluation.** Upload a `.csv` or `.parquet` file with one row per record, holding the model's prediction and what really happened. Nexus guesses which column is which; correct it if needed. A column with the state code gives the maps of the country; latitude and longitude give also municipalities, streets and drawn areas.
4. **Read the report**: KPIs, thresholds, KPIs by segment, charts and the map.
5. **Compare.** On the page of a model, tick two or more evaluations and choose **Compare**. Add or remove charts, and save the comparison for the project; it is then listed in the project's Evaluations tab.
6. **Maps.** In the project's Maps tab, choose **Add a map** and pick a kind by its picture.
7. **Versions and stages.** Add a version for each retraining, and choose the training run that made it. A project owner moves versions between development, candidate, production and retired.

Roles in a project: a viewer sees everything except single records on the maps, an editor also registers models, runs evaluations, saves comparisons, and adds and changes maps, an owner also manages people and stages. Someone who is not a member cannot open the project. Every change, and every time someone opens single records, is listed under the project's Activity tab.

## Maps

| Kind | What it is for |
|---|---|
| Country map | Compare the 32 states, beside a table in order |
| Country to street | Come closer: states, municipalities, hexagons, streets and single records |
| Your own areas | Join states or draw on the streets, and compare the KPIs of each area |
| 3D columns | See where more happened than the model predicted |

All of them share the model, month, KPI, version and colours, so changing the kind of a map keeps its numbers. A place with fewer than 5 records is hidden, and a KPI needs at least 30 cases; below that the maps show the average score.

To add a kind of map: write its component in `portal/src/tools/maps/`, add it with a picture to `map-kinds.ts` there, and add its name to `ToolKind` in `api/nexus_api/schemas.py`.

The borders are those of INEGI (Marco Geoestadístico, December 2025), simplified by `scripts/maps/build_places.py` into `kpi/nexus_kpi/data/places.json.gz`.

## Pipelines

A pipeline is a chain of blocks that Nexus runs by itself, for one model. Three kinds exist: **score** the customers of each day and check the result, **train** a new version and evaluate it, and **repeat** an evaluation. Airflow runs them; people work in Nexus.

| Screen | What it is for |
|---|---|
| Pipelines | All of them, with their last runs, and a switch to turn each on or off |
| A pipeline | Its runs and blocks as a grid, a diagram, or bars over time; its versions |
| Start and control | Start a run, stop it, run blocks again, mark a result with a reason, run past days |
| A block | The log of each try, its settings, and the data that came in and went out |
| Schedules | What will run and when, by month and by day, and what was missed |
| Engine | Whether Airflow and MLflow answer, and what is running or waiting for a place |

A viewer sees everything except the tables with single customers; editors and owners also change things. Every action is kept in the project's Activity tab.

A published pipeline never changes: another time or other settings make another version, and each run remembers its own. If Airflow is off, reading still works and the runs people ask for wait until it is back. Times that passed while this computer was off are shown as missed, and can be run as past days.

The blocks for scoring and training read the invented customers of the sample project. For the bank's data, write a block that reads it.

### To add a block

Write it in `blocks/nexus_blocks/` with `@block(...)`, as `check.py` does. Its inputs, outputs and settings are declared there, and the screens show them without changes. Use it in a pipeline in `templates.py`.

### Ports and adapters

Nexus never talks to Airflow or MLflow directly. It talks to a **port**, written in the words of Nexus, and an **adapter** translates.

| Port | Adapter | What passes through it |
|---|---|---|
| `PipelineEngine` in `api/nexus_api/pipelines/engine.py` | `api/nexus_api/pipelines/airflow/` | Publish, start, stop, run again, mark, read runs and logs |
| `Tracker` in `api/nexus_api/tracker.py` | `api/nexus_api/mlflow_tracker.py` | Send evaluations and stages, bring registered versions |
| `RunSource` in `api/nexus_api/training.py` | `MlflowRuns` in the same file | Read training runs for Compare |

For another engine, write a class with the methods of `PipelineEngine`, choose it in `_connect` of `engine.py`, and add it to the places in `api/tests/test_engine_contract.py`. The same tests then run against an engine in memory, the Airflow adapter over a simulated Airflow, and the new one. No screen changes, and a test fails if any other file knows Airflow.

With Nexus running, the same tests also run against the real tools. They use names of their own and remove what they made:

```bash
cd api
NEXUS_LIVE_AIRFLOW=yes NEXUS_LIVE_MLFLOW=yes ../.venv/bin/pytest -n0 -k real \
  tests/test_engine_contract.py tests/test_tracker.py
```

### What Nexus writes to MLflow

- Each finished evaluation, as a run in the experiment `<project>/<model>/evaluations`, with its KPIs. Never records of customers.
- The stage of each version, as a tag, and the alias `production` on the one that is in production in Nexus.

Versions that someone registers in MLflow as `<project>.<model>` appear in Nexus by themselves. A version that a person made in Nexus is never replaced: the one from MLflow takes the next free number, and its notes say so.

## Compare

| Chart | What it is for | Reads from |
|---|---|---|
| KPIs, Table | Which evaluation is better in each KPI, and by how much | Nexus |
| Real or luck | Whether a difference could change with other records | Nexus |
| Recipe finder | What the good training runs have in common, from settings to KPIs | MLflow and Nexus |
| Curves, Confusion matrices | ROC, calibration, scores... of all the evaluations together | Nexus |
| Settings, Learning curves | How each version was trained | MLflow |
| History | A KPI month after month, with its limit | Nexus |
| All KPIs at once, One KPI against another | What is won in one KPI and lost in another | Nexus |

"Real or luck" draws the records again 200 times and shows where 95 in 100 of the differences fall. It takes some seconds, and it does not cover the luck of training itself.

To add a chart: write its component in `portal/src/compare/`, add a line to `chart-kinds.tsx` and a drawing to `chart-pictures.tsx` there, and add its name to `ComparisonChart` in `portal/src/api/types.ts` and `api/nexus_api/schemas.py`.

### Training runs from MLflow

Nexus reads MLflow through its API; the browser never talks to MLflow, and the password stays on the server. For the runs of a model to appear:

- Record them in the experiment `<project>/<model>`, for example `sample-credit-card-default/card-default`. Only finished runs count, up to the newest 500.
- Settings are the parameters of the run. Learning curves are the metrics with steps, such as `train_auc` and `val_auc`.
- The training data of a version, shown at the top of Compare, comes from two parameters: `records` (or `customers`), how many it learned from, and `trained_on`, such as `2026-01-01 to 2026-05-31`.
- For the recipe finder, record the KPIs as `test/<name of the KPI>` (`test/auc`) and the file they were measured on in the tag `nexus.measured_on`. Runs are only compared when they were measured on the same file.

Without `NEXUS_MLFLOW_URL` these charts say that there is no connection, and the rest works. For another tracking tool, write a class with the two methods of `RunSource` in `api/nexus_api/training.py` and choose it in `get_source`; no screen changes.

## Add a KPI, a chart or a model type

Each is one new file in `kpi/nexus_kpi/`; nothing existing is edited.

```python
# kpi/nexus_kpi/kpis/expected_loss.py
from nexus_kpi.registry import Scored, kpi


@kpi(
    "expected_loss",
    label="Expected loss",
    model_types=("binary",),
    needs=("prediction", "exposure"),
    higher_is_better=False,
    unit="number",
)
def expected_loss(data: Scored) -> float:
    """Sum of probability of default times the amount exposed."""
    return float((data.numbers("prediction") * data.numbers("exposure")).sum())
```

The KPI then appears in the portal for binary models whenever a column is chosen for `exposure`. Charts use `@graphic` and the helpers in `kpi/nexus_kpi/charts/_spec.py`; model types use `model_type(...)`. A separate package can register the same way through the `nexus_kpi.plugins` entry point group.

## Checks

```bash
scripts/ci-test.sh
```

It runs lint, formatting and tests for `kpi/`, `api/`, `blocks/` and `seed/`, the tests of `orchestration/` when its image is on the computer, lint, types, formatting, tests and build for `portal/`, and Terraform validation. It needs Python with `uv`, Node 22 or newer, and Terraform. The same script runs in AWS for every pull request.

## Branches

| Branch | Purpose |
|---|---|
| `main` | Production |
| `develop` | Development environment |
| `feature/ip70574/<name>` | New functionality |
| `fix/ip70574/<name>` | Bug fixes |

Work on a `feature/` or `fix/` branch, push it, and open a pull request into `develop`. A pull request can be merged only after its tests pass. `develop` is promoted to `main` the same way.

## AWS

Nothing is deployed at the moment: the platform is being built locally first, so AWS only holds the repository and runs the pull-request tests. See [infra/terraform/README.md](infra/terraform/README.md).

## Not built yet

- Blocks that read the bank's own data, and a screen to build a pipeline block by block.
- Messages by mail or chat when a run fails; today the Pipelines screen says which ones need a person.
- Deleting the files of old runs.
- Connections to Hive and Databricks; today an evaluation reads an uploaded file.
- Single sign-on; today accounts are a user and a password kept in the database.
- The AWS deployment of this platform. The Terraform under `infra/terraform/envs` still describes the earlier proof of concept on Kubernetes, kept under the tag `michelangelo-poc`.
