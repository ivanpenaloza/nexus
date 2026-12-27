# Nexus: instructions for AI coding assistants

Nexus is the bank's platform for every machine learning model: register a model, evaluate it on scored records, see its KPIs, charts and maps, compare evaluations, and run it every day in pipelines. It is never only a credit card tool; credit cards are just the sample project.

People work only in Nexus. MLflow (the record of training runs and versions) and Airflow (which runs the pipelines) work behind it.

`README.md` explains each feature in full. Read the section about the part you are changing before you start.

## Where things are

| Folder | What it is |
|---|---|
| `portal/` | Web screens: React 18, TypeScript, Vite, Base Web (`baseui`), TanStack Query, Plotly, MapLibre. The assistant is in `src/assistant/` |
| `api/` | API: Python, FastAPI, SQLAlchemy 2, Alembic, Postgres. Endpoints are in `nexus_api/routers/`, the assistant in `nexus_api/assistant/` |
| `kpi/` | KPI engine: one file per KPI, chart or model type |
| `blocks/` | The steps a pipeline is made of, and the pipeline templates |
| `orchestration/` | Airflow image, and the builder that turns a published pipeline into a DAG |
| `seed/` | The sample project: invented customers, real XGBoost models, pipelines. Also a practice project in the name of each person (`practice.py`) |
| `deploy/mlflow/` | The MLflow server |
| `infra/terraform/` | AWS. Only `stacks/assistant` is deployed: the role, the choices (Parameter Store) and the lists of words of the assistant. `envs/` still describes an older version |

## Commands

```bash
scripts/dev.sh        # start everything in Docker; portal on http://localhost:5180
scripts/seed.sh       # add the sample project to every account of this computer
scripts/ci-test.sh    # every check; it must pass before a pull request
```

`scripts/dev.sh --reset` deletes all local data. Never run it without asking.

To check only one part (`ci-test.sh` creates `.venv` the first time):

```bash
cd api && ../.venv/bin/python -m pytest -q      # the same in kpi, blocks and seed
cd api && ../.venv/bin/ruff check . && ../.venv/bin/ruff format --check .
cd portal && npm run lint && npm run typecheck && npm run format && npm run test
orchestration/tests/run.sh                      # needs the image that dev.sh builds
```

## Rules that are never broken

1. **Ports and adapters.** Nexus reaches Airflow, MLflow, the AI and any other outside tool only through an adapter. The ports are `PipelineEngine` (`api/nexus_api/pipelines/engine.py`), `Tracker` (`api/nexus_api/tracker.py`), `RunSource` (`api/nexus_api/training.py`), and `ChatModel`, `SpeechToText` and `ChoiceSource` (`model.py`, `speech.py` and `choices.py` in `api/nexus_api/assistant/`). The model and the limits of the assistant come from `get_choices()`, never from `get_settings()`. Never call a tool from a router, from the background loop or from the portal. New behaviour goes first into the port, in the words of Nexus, then into the adapter, then into the shared tests in `api/tests/test_engine_contract.py`, `test_tracker.py` or `test_assistant_contract.py`.
2. **Everything is validated with tests.** Every change comes with tests, and they are run before saying that it is finished. Never remove or weaken a test to make it pass.
3. **Customer data stays inside.** Never send records of customers to MLflow or to the AI. Places with fewer than 5 records stay hidden. Single records are only for editors and owners. The sample project uses only invented customers.
4. **No outside map servers.** Maps use our own copy of OpenStreetMap, and the credit "© OpenStreetMap" stays visible.
5. **No secrets in git.** Passwords are in `.env`, which git ignores.
6. **AWS.** Never run `terraform apply` or `terraform destroy` without showing the plan and getting a clear yes. Only the `nexus-poc` profile, in `us-west-2`.
7. **The assistant changes only what the person who asks created**, and only after they confirm it. It never deletes, publishes, or touches people, roles or stages. This is enforced in `ownership.py` and `proposals.py`, never only in the instructions of the AI.

## How to write code here

- Python: 3.11 or newer, type hints, lines of up to 100 characters, checked by ruff.
- TypeScript: file names in kebab-case, `import type` for types, single quotes, checked by eslint and prettier.
- Protect endpoints with `ProjectAccess("viewer" | "editor" | "owner")` and return errors with `fail(...)`, both in `api/nexus_api/deps.py`.
- Write every change that a person makes to the activity log, with `audit.record(...)` in the same transaction.
- A change in `models.py` needs a new migration in `api/migrations/versions/`, numbered after the last one. Never edit a migration that is already committed. The API applies them when it starts; if it is already running, `docker compose exec api alembic upgrade head`.
- When a response changes, change `api/nexus_api/schemas.py` and the portal types (`portal/src/api/types.ts` or `portal/src/pipelines/types.ts`) together.
- Take chart colours from `portal/src/theme/chart-colors.ts`, in their order.
- Text on the screens is plain, short English, without jargon.

## How to extend it

| To add | Do this |
|---|---|
| A KPI, chart or model type | One new file in `kpi/nexus_kpi/`; nothing existing is edited. Then update the words of the assistant (`assistant/words.py` says how) |
| A pipeline block | `@block(...)` in `blocks/nexus_blocks/`, then use it in `templates.py` |
| A chart in Compare | A component in `portal/src/compare/`, plus `chart-kinds.tsx`, `chart-pictures.tsx`, and `ComparisonChart` in `types.ts` and `schemas.py` |
| A kind of map | A component in `portal/src/tools/maps/`, plus `map-kinds.ts`, and `ToolKind` in `schemas.py` |
| A tool of the assistant | `@tool(...)` in `api/nexus_api/assistant/tools/`. It gives facts that are ready to say, with nothing left to convert or count. A new first word of what it says while it works, as "Reading", also goes in `portal/src/assistant/agents-in-words.ts`. A change it can propose: `@kind` in `proposals.py`, through `ownership.py` |
| A card in the chat | Its type in `portal/src/assistant/types.ts`, a component in `cards.tsx`, and `_in_words` in `memory.py` |
| A screen | Its route in `portal/src/app.tsx`, its path in `api/nexus_api/assistant/screens.py`, and the questions the chat offers there, with `@on` in `ideas.py` |
| Another pipeline engine | A class with the methods of `PipelineEngine`, chosen in `_connect`, that passes the contract tests |

## How screens should be

- A new analysis view is a tool that each project can add, not a fixed page.
- Compare with charts, never only with a table. Use plain titles, and do not write the results as sentences.
- Always say whether a number of records is training data or test data.
- Never open a page without a clear way back.
- The assistant's symbol stays where each person left it: its position is saved in their account. It turns under the pointer, and has no arrows beside it. The title of the chat does not repeat it. It never touches the edge or the scroll bar: its margin depends on the screen (`marginOf` in `place.ts`).
- The chat offers only questions that have an answer on the open screen: never a KPI that the project does not have. When something is not clear, the assistant asks back with buttons (`ask_person`), and it remembers the chat (`memory.py`).
- The bars of the microphone move only when a person speaks, never with noise (`voice.ts`). It stops at once when the person types, and nothing heard later replaces what is written.
- When a person asks for "all" of something, the assistant uses every one, and says what was left out and why. The evaluations of a year are the ones on records of that year, whenever the version was made (`tools/over_time.py`).
- The agents are lines, as in Claude Code, and never a diagram: "Asking Pipelines and engine", and pressing one opens what it was asked, did and answered (`agents.tsx`). "Asked 3 agents" shows all that were called, and only those. Everything there is written for the person, in their language.
- What is printed (`portal/src/print/`) waits for every chart. Mark what makes no sense on paper with `data-no-print`, and a chart that draws later with `data-chart`. All rules for paper go in `print.css`.
- Every new screen comes with sample content in `seed/`, so it is not empty after signing in.

## Git

Work on `feature/ip70574/<name>` or `fix/ip70574/<name>`, and open a pull request into `develop`. `develop` is promoted to `main`, which is production. Commit or push only when asked.

## When you finish a task

1. Run the checks of the parts you changed, and report any that fail.
2. Update `README.md` if the way to use, run or extend Nexus changed.
3. Update this file if something it says is no longer true, or if the next person needs a new rule, command, folder or port. Correct the existing line instead of adding a history of changes, and keep the file under about two pages.
