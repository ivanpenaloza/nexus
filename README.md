# Nexus

The bank's platform for every model: register a model, evaluate it on scored records, see its KPIs, charts and maps, compare evaluations, and keep a record of who changed what.

## What is in this repository

| Folder | What it is |
|---|---|
| `portal/` | The web screens (React, TypeScript, Vite) |
| `api/` | The API (Python, FastAPI, Postgres): accounts, projects, models, evaluations, activity log |
| `kpi/` | The KPI engine: one file per KPI, chart or model type |
| `seed/` | The sample project: invented customers, models trained with XGBoost |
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
| `localhost:5480` | Postgres (user `nexus`, password `nexus`, database `nexus`) |

Changes to files under `portal/`, `api/` and `kpi/` show up without restarting. `scripts/dev.sh --reset` starts again from an empty database. Running, Nexus uses about 1.1 GB of memory and can never pass 3.5 GB.

The first start writes random passwords for the tools to `.env`, which git ignores. Keep that file: without it the tools cannot open their databases again, except after `--reset`.

The street map is our own copy of OpenStreetMap in `portal/public/maps/streets.pmtiles`, which git ignores, so the portal never contacts an outside map server. It has the whole country down to the main roads, and every street of one main city per state. `scripts/maps.sh` downloads it again with newer streets. To add a city, add a line to `CITIES` in `scripts/maps/build_streets.py`. The credit "© OpenStreetMap" on the maps must stay.

To work inside a ready-made environment with Python, Node, Terraform and the AWS CLI, open the folder in VS Code and choose "Reopen in Container".

The variable `NEXUS_ENVIRONMENT` says what an installation is for: `local`, `dev` or `production`. The database remembers the first answer for ever, and refuses sample data in production.

## See it with sample data

```bash
scripts/seed.sh
```

In about ten seconds this creates the project "Credit card default" and adds every account of this computer to it as owner, with one map of each kind. It really trains three XGBoost models on a few thousand invented customers, evaluates them on eight past months, and records the training in MLflow. Run it after you create your account; running it again only adds what is missing.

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
5. **Compare** two or more evaluations of a model side by side.
6. **Maps.** In the project's Maps tab, choose **Add a map** and pick a kind by its picture.
7. **Versions and stages.** Add a version for each retraining. A project owner moves versions between development, candidate, production and retired.

Roles in a project: a viewer sees everything except single records on the maps, an editor also registers models, runs evaluations, and adds and changes maps, an owner also manages people and stages. Someone who is not a member cannot open the project. Every change, and every time someone opens single records, is listed under the project's Activity tab.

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

It runs lint, formatting and tests for `kpi/` and `api/`, lint, types, formatting, tests and build for `portal/`, and Terraform validation. It needs Python with `uv`, Node 22 or newer, and Terraform. The same script runs in AWS for every pull request.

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

- Scheduled evaluations and a job runner outside the API process.
- Connections to Hive and Databricks; today an evaluation reads an uploaded file.
- The link between Nexus and MLflow. The server runs, but Nexus does not write to it yet.
- Single sign-on; today accounts are a user and a password kept in the database.
- The AWS deployment of this platform. The Terraform under `infra/terraform/envs` still describes the earlier proof of concept on Kubernetes, kept under the tag `michelangelo-poc`.
