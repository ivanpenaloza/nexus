# Nexus: instructions for AI coding assistants

Nexus is the bank's platform for every machine learning model: register a model, evaluate it on scored records, see its KPIs, charts and maps, compare evaluations, and run it every day in pipelines. It is never only a credit card tool; credit cards are just the sample project.

People work only in Nexus. MLflow (the record of training runs and versions) and Airflow (which runs the pipelines) work behind it.

`README.md` explains each feature in full. Read the section about the part you are changing before you start.

## Where things are

| Folder | What it is |
|---|---|
| `portal/` | Web screens: React 18, TypeScript, Vite, Base Web (`baseui`), TanStack Query, Plotly, MapLibre. The assistant is in `src/assistant/`, sharing in `src/sharing/`, the Data tab in `src/data/`, and the four screens where models are made in `src/making/` |
| `api/` | API: Python, FastAPI, SQLAlchemy 2, Alembic, Postgres. Endpoints are in `nexus_api/routers/`, the assistant in `nexus_api/assistant/`, and what makes models in `nexus_api/making/` (files, trainings, versions, scoring; `loop.py` moves them on). Tables of the medallion: `tables.py` (what people do) and `pipelines/datasets.py` (what runs leave, and which pipeline starts next) |
| `kpi/` | KPI engine: one file per KPI, chart or model type |
| `blocks/` | The steps a pipeline is made of, and the pipeline templates. The medallion is here: `lake.py` (every path and version), `bronze.py`, `rules.py`, and the blocks `data_clean.py`, `data_join.py` and `data_training.py` |
| `runner/` | The container that runs the code of people: no network, no passwords, limits. The exact versions of the libraries are in its `pyproject.toml` |
| `editor/` | VS Code in the browser (code-server), one container on this computer, and a Pod for each person on the server. `nexus_editor/` keeps its folder and Nexus equal (`mirror.py`), answers to both (`door.py`), and ends the programs that nobody uses (`programs.py`); `extension/` has Saved in Nexus and Kiro, in plain JavaScript; `extensions.txt` has the exact extensions, only from Open VSX. `fix_vscode.py` corrects VS Code while the image is built, and changes its address so that browsers ask for it again; it says why each correction is there, and `vscode-frame.tsx` hears what one of them says. After a change here: `docker compose --profile editor up -d --build editor` |
| `orchestration/` | Airflow image, and the builder that turns a published pipeline into a DAG |
| `seed/` | The sample project: invented customers, real XGBoost models, pipelines, and trainings of the editor (`making.py`). Also a practice project in the name of each person (`practice.py`) |
| `deploy/mlflow/` | The MLflow server |
| `deploy/server/` | Nexus on its server in AWS: what changes from `docker-compose.yml`; `nexus.sh`, which starts it, turns it off, and turns on the machine of the long trainings; `cluster.sh` (K3s); `long.sh`, for that machine; and `gate/`, which takes each person to their VS Code. `scripts/server.sh` does everything from a computer |
| `deploy/kubernetes/` | What Kubernetes needs: `base` for the trainings and `editors` for VS Code, with `k3s` (the server) or `eks` (later). Its README has the settings |
| `infra/terraform/` | AWS. `stacks/server` is the server with K3s, its database, the files in S3 and the machine of the long trainings; `scripts/server.sh` writes its `roles.auto.tfvars`, never by hand. `stacks/assistant` has the role, the choices (Parameter Store) and the lists of words of the assistant. `stacks/mail` has the sender and the role for mail; its addresses go in a `terraform.tfvars` that git ignores. `envs/` still describes an older version |
| `docs/architecture/` | The architecture in diagrams, from today to the North Star. The prices are in `docs/costs.md`, made from `source/costs.mjs`: every other text says the same ones. `medallion.md` has every path of the data. `index.html` is the interactive page. Every diagram is made from `source/`, except `composer/`: templates to look at in AWS Infrastructure Composer, never to create, and `14-flowchart.png`: a picture to make again after changing the flowchart (its README says how) |
| `design/model-pipelines/` | The chosen design of how models are made: map, data and features, training, production. It is built in `src/making/`. `index.html` is made from `source/` with `node design/model-pipelines/source/build.mjs` |

## Commands

```bash
scripts/dev.sh        # start everything in Docker; portal on http://localhost:5180
scripts/seed.sh       # add the sample project to every account of this computer
scripts/ci-test.sh    # every check; it must pass before a pull request
scripts/check-computer.sh  # can Nexus run on this computer? What is missing
scripts/server.sh install  # Nexus in AWS from a fresh clone; again, it goes on where it stopped. Alone, it lists the rest
```

`scripts/dev.sh --reset` deletes all local data. Never run it without asking.

Start Nexus only with `scripts/dev.sh`, and leave it running: it also renews the AWS keys of the assistant, which last one hour. With `docker compose up` alone, the assistant stops answering after that hour. Containers that tests start need `--label com.docker.compose.project=nexus-tests`, or they can disturb the Nexus that is running.

To install Nexus, on a laptop or in AWS, follow `docs/deploy.md`; the skill `/deploy-nexus` does it (`.github/skills/`).

To check only one part (`ci-test.sh` creates `.venv` the first time):

```bash
cd api && ../.venv/bin/python -m pytest -q      # the same in kpi, blocks, seed, runner and editor
cd api && ../.venv/bin/ruff check . && ../.venv/bin/ruff format --check .
cd portal && npm run lint && npm run typecheck && npm run format && npm run test
orchestration/tests/run.sh                      # needs the image that dev.sh builds
runner/tests/container.sh                       # hostile code cannot leave; needs the image too
node --test editor/tests/*.test.js && editor/tests/container.sh   # VS Code; needs the image too
scripts/tests/editors.sh                        # after changing deploy/kubernetes/editors, person_editors.py or editor/: 1 minute, the same
scripts/tests/kubernetes.sh                     # after changing deploy/kubernetes, kubernetes_jobs.py or the runner: 7 minutes, needs k3d and kubectl
node docs/architecture/source/build.mjs         # makes the diagrams again after changing their source
```

## Rules that are never broken

1. **Ports and adapters.** Nexus reaches Airflow, MLflow, the AI and any other outside tool only through an adapter. The ports are `PipelineEngine` (`api/nexus_api/pipelines/engine.py`), `Tracker` (`api/nexus_api/tracker.py`), `RunSource` (`api/nexus_api/training.py`), `Mailer` (`api/nexus_api/mail.py`), `JobRunner` (`api/nexus_api/making/jobs.py`), `Editors` (`api/nexus_api/making/editors.py`), and `ChatModel`, `SpeechToText` and `ChoiceSource` (`model.py`, `speech.py` and `choices.py` in `api/nexus_api/assistant/`). The model and the limits of the assistant come from `get_choices()`, never from `get_settings()`. Never call a tool from a router, from the background loop or from the portal. New behaviour goes first into the port, in the words of Nexus, then into the adapter, then into the shared tests in `api/tests/test_engine_contract.py`, `test_tracker.py`, `test_jobs_contract.py`, `test_editors_contract.py`, `test_mail_contract.py` or `test_assistant_contract.py`.
2. **Everything is validated with tests.** Every change comes with tests, and they are run before saying that it is finished. Never remove or weaken a test to make it pass. The tests also run in AWS, in UTC: "today" is the day of the bank (`calendar.day_of`), never `date.today()`. That computer is about five times slower, so a test never depends on how long something takes.
3. **Customer data stays inside.** Never send records of customers to MLflow or to the AI. Places with fewer than 5 records stay hidden. Single records are only for editors and owners: `_without_records` in `routers/evaluations.py` takes them out of a report, so a chart with a point for each record must be of type `scatter` or `map`. The sample project uses only invented customers. The AI never gets the email of anyone, only the part before the @ (`as_text` in `assistant/tools/__init__.py`).
4. **No outside map servers.** Maps use our own copy of OpenStreetMap, and the credit "© OpenStreetMap" stays visible.
5. **No secrets in git.** Passwords are in `.env`, which git ignores.
6. **AWS.** Never run `terraform apply` or `terraform destroy` without showing the plan and getting a clear yes. Only the `nexus-poc` profile, in `us-west-2`. `install`, `prepare` and `apply` of `scripts/server.sh` are only for a person: they ask for a yes in their terminal.
7. **The assistant changes only what the person who asks created**, and only after they confirm it. It never deletes, publishes, or touches people, roles or stages. This is enforced in `ownership.py` and `proposals.py`, never only in the instructions of the AI.
8. **A share only reads, and shows one thing and what is inside it.** Only `api/nexus_api/sharing.py` decides what it reaches. `routers/shared.py` has only `GET`, and endpoints of projects never accept the key of a link. The Data tab is never shared. Every new address goes in `REACH` in `api/tests/test_sharing.py`. Single records, names of authors and reasons of failures never come out. The key goes in a header, never in an address of the API or in a log.

9. **The code of people runs only in the runner**, never in the API or Airflow, and nobody else opens a model file that is not XGBoost's own (`model.ubj`), nor sends it to MLflow: it can have customers inside. It gets no ids of customers, and the test records only without their answers: Nexus measures the KPIs. What it says is not trusted (`told.py`), and it never goes to viewers, MLflow or the AI. The supervisor reads as root what that code left: it follows no link and waits for nothing. VS Code has a terminal and internet, so data never goes there, and from its network only the API can be reached (`editor/tests/container.sh` and `scripts/tests/editors.sh` check it). On the server it has another address than Nexus, never the same: there the code of people could read the session. Its key opens one model, only in `routers/editor.py`. A version scores only with the features that it learned from (`_what_changed` in `scoring.py`).
10. **Medallion: bronze, silver, gold.** Always those names. Only `blocks/nexus_blocks/lake.py` builds a path or writes a version; its test compares every path with the agreed ones, so change `medallion.md` with it. A version never changes, and exists only when its `_manifest.json` is there. Bronze keeps the file as it arrived and is the only level with real ids and personal columns. `NEXUS_ID_KEY` goes only to `data.clean`. Pipelines that follow data are started only by Nexus, in the transaction that writes the versions down. Such a run is asked only with `ask` in `pipelines/datasets.py`, after `hold`, so two files that end at once neither repeat it nor miss it. Functions in `tables.py` do not commit: the router does.

11. **A change never breaks what already works.** Before changing something, look for who uses it (screens, API, pipelines, assistant, scripts, `docker-compose.yml`) and what it needs to keep running. Afterwards, run every check, and open Nexus in the browser to see that the main functions still work: sign in, projects, the assistant answers, Compare, pipelines, Data and the model editor. If something will be removed, replaced, deprecated or no longer used, tell the person **before** doing it: what it is, why, and what to use instead. Name it again in the last message and in the pull request. A function that disappears without a word is a bug.
12. **No stale code.** When something new takes the place of something old, the old one goes away in the same change, everywhere: screens, API, tests, libraries, texts, and also on the server in AWS (`scripts/server.sh publish`). Never leave two ways of doing the same thing "for later". If the old one cannot go yet, say why and ask. Before finishing, search for the names of what was removed: nothing may use them.

## How to write code here

- Python: 3.11 or newer, type hints, lines of up to 100 characters, checked by ruff.
- TypeScript: file names in kebab-case, `import type` for types, single quotes, checked by eslint and prettier.
- Protect endpoints with `ProjectAccess("viewer" | "editor" | "owner")` and return errors with `fail(...)`, both in `api/nexus_api/deps.py`.
- People log in with their email (`emails.py`), confirmed with a code sent by mail (`sign_up.py`). When no mail reaches a person, `scripts/server.sh account MAIL` lets them create it on the screen without a code, once and in the next hour (`let_in.py`). `Account.email` is always lower case, and it is what `created_by` and the activity log keep. Sample people are `@nexus.example`: they never sign up nor get mail.
- Write every change that a person makes to the activity log, with `audit.record(...)` in the same transaction.
- A change in `models.py` needs a new migration in `api/migrations/versions/`, numbered after the last one. Never edit a migration that is already committed. The API applies them when it starts; if it is already running, `docker compose exec api alembic upgrade head`.
- When a response changes, change `api/nexus_api/schemas.py` and the portal types (`portal/src/api/types.ts` or `portal/src/pipelines/types.ts`) together.
- The editor is VS Code (code-server) in a frame, `vscode-frame.tsx`. Train, Compare and Version are of Nexus, beside it (`workbench.tsx`, `results.tsx`), never inside: the code of people could press them there. A new endpoint that changes or trains the files calls `_settle` before, so that VS Code saves what is on its screen. Test it as a person does: with a real mouse and keyboard, going out to the page of Nexus and back, because the keyboard goes from one to the other (`keep-keyboard.ts`). Close test windows: each one uses about 700 MB of its 4 GB. It is the only editor: never add another one, nor a way to write files beside it. Viewers only read them, as plain text (`read-files.tsx`). Update VS Code alone, as `README.md` says. Tools for VS Code need a licence that allows it: never the store of Microsoft, Pylance or Copilot there, and never an API key of a person. Each one signs in to Kiro with their own account. The icons of its files come from Material Icon Theme (`portal/file-icons.ts` serves them, `file-icon.tsx` chooses); never draw others.
- Take chart colours from `portal/src/theme/chart-colors.ts`, in their order.
- Text on the screens is plain, short English, without jargon.

## How to extend it

| To add | Do this |
|---|---|
| A KPI, chart or model type | One new file in `kpi/nexus_kpi/`; nothing existing is edited. Then update the words of the assistant (`assistant/words.py` says how) |
| A pipeline block | `@block(...)` in `blocks/nexus_blocks/`, then use it in `templates.py` |
| A level of data or a check on it | A block with `@block(...)` that publishes with `Step.publish`, its template, and what reads it in `pipelines/datasets.py`. Then `medallion.md` |
| A library for the code of models | Its exact version in `runner/pyproject.toml`, and `runner/requirements.lock` made again (its first lines say how); the first `uv.lock` of each model follows. Also in `LIBRARIES` (`runner/nexus_runner/__init__.py`), and in `LATER` (`making/checks.py`): without that, every model that already exists stops training. PyTorch is the build without graphics card, from its own index, which each Dockerfile that installs the runner names |
| A kind of model in the editor | `KINDS` in `making/recipe.py`, its settings and code in `starter.py`, and `ModelKind` and `KINDS` in the portal |
| A tool with its logo on the map | `portal/src/making/map/technologies.tsx`, with the logo that its project publishes, unchanged, and `uses` in `parts.ts`. Only where that tool really does the work |
| A chart in Compare | A component in `portal/src/compare/`, plus `chart-kinds.tsx`, `chart-pictures.tsx`, and `ComparisonChart` in `types.ts` and `schemas.py` |
| A kind of map | A component in `portal/src/tools/maps/`, plus `map-kinds.ts`, and `ToolKind` in `schemas.py`. If it draws municipalities or hexagons, also `WITH_TOWNS` or `WITH_HEXAGONS` in `sharing.py` |
| A tool of the assistant | `@tool(...)` in `api/nexus_api/assistant/tools/`. It gives facts that are ready to say, with nothing left to convert or count. A new first word of what it says while it works, as "Reading", also goes in `portal/src/assistant/agents-in-words.ts`. A change it can propose: `@kind` in `proposals.py`, through `ownership.py` |
| A card in the chat | Its type in `portal/src/assistant/types.ts`, a component in `cards.tsx`, and `_in_words` in `memory.py` |
| A screen | Its route in `portal/src/app.tsx`, its path in `api/nexus_api/assistant/screens.py`, and the questions the chat offers there, with `@on` in `ideas.py` |
| Something in a share | Its endpoint in `routers/shared.py`, through `Reach`; its path in `portal/src/sharing/open-share.ts`. Shared pages are those of the project, with a client that only reads: hide what makes no sense there with `useOpenShare()`, and links that leave with `useCanOpen()` |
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
- One question is used to show Nexus to stakeholders: "A question that shows the agents at work", in `README.md`. It must always call the three specialists, and the training one only when the best version is known. After changing `agents.py`, `screens.py` or `tools/`, ask it again with the real AI, and correct that section if what is seen changes.
- A copied link opens for anyone who has it, also when the thing is already shared with some people. **Copy link** opens it, and the window says so before. Only an owner who has just pressed "Only these people" copies a closed one.
- What is printed (`portal/src/print/`) waits for every chart. Mark what makes no sense on paper with `data-no-print`, and a chart that draws later with `data-chart`. All rules for paper go in `print.css`.
- Every new screen comes with sample content in `seed/`, so it is not empty after signing in.

## Git

Commit only when asked. When it is asked, do the whole path, every time and in this order:

1. **Start from the latest.** `git fetch aws`, then a new branch from `aws/develop`, named after what was done: `feature/ip70574/<name of the feature>` or `fix/ip70574/<name of the fix>`. Never use again a branch that is already merged, and never commit on `develop` or `main`.
2. **Check that it is up to date** before each commit and again before the pull request: `git merge-base --is-ancestor aws/develop HEAD`. If it fails, `develop` has moved: rebase on `aws/develop` and run the checks again.
3. `scripts/ci-test.sh` passes, then commit and push the branch to `aws`.
4. Open a pull request into `develop`, in CodeCommit. CodeBuild runs `ci-test.sh` and writes the result there.
5. Wait for that result. If it fails, correct it on the same branch and wait again. Never merge without it.
6. Merge with fast-forward, and update the local `develop`. The next branch starts from there.
7. Deploy what was merged. Today nothing is deployed, so the work ends at step 6. Later `develop` is promoted to `main`, which is production, also with a pull request, and each new branch must contain the latest merge of both.

The steps above name the repository of the proof of concept: the remote `aws` (CodeCommit), with CodeBuild. It was deleted with the rest of AWS on 2026-12-29. The code is in GitHub (`origin`), in `develop` and `main`. Until the company gives its own repository, there are no automatic tests: `scripts/ci-test.sh` must pass on the computer, and ask the person where to push.

## Where it is going

The proof of concept ended, approved, and everything it had in AWS was deleted on 2026-12-29: today Nexus runs only on computers. `scripts/server.sh install` creates it again in any account. That stage is a server in AWS with Docker Compose for Nexus, K3s for the trainings, a managed PostgreSQL, the files in S3 seen as folders, and a machine only for long trainings, off until one waits. Later EKS, with a group of machines for each kind of work: platform, editors, trainings, long. `docs/architecture/infrastructure.md` says where each step is and when it is finished. Only invented data until the security review. It is on from Monday to Friday, 8:00 to 18:00, but **work that is running always finishes**. A long training goes on in its own machine with the server off. For any other work the server asks `python -m nexus_api.busy` before it turns off, so a new kind of work must be counted there, and its limit of time follows `NEXUS_LONGEST_WORK_HOURS` (the runner gets no settings: each job says it). Always give prices with those hours, the assistant and tax: the ones of `docs/costs.md`. Nothing important is kept only inside k3s; Kubernetes is reached only through ports (`JobRunner`: a folder and the `runner` container on a computer, Pods on the server; and `Editors`: one container for a computer, or a Pod for each person on the server, three at once; the others wait. VS Code on the computer of each person is not built); what differs between k3s and EKS goes in settings, never in the code. An answer 504 means "the server is off" in AWS: the API never gives it. Making models follows four pipelines that meet only in what they store: data, features (one feature store, read by both training and production), training (trees, or neural networks with scikit-learn or PyTorch), and production. The four are built, for binary models: a training is only a try; a version is made from it only if the test meets the limits of `nexus.yaml`; and Nexus scores every customer with the version in production when new features arrive (`making/scoring.py`). Pipelines of Airflow refuse those versions. An approved design is not finished until it works in Nexus: say first what is only a design. `docs/architecture/README.md` has the stages. When a part, a port, a price or a stage changes, change its diagram in `source/` too. The architecture looks like Infrastructure Composer: always white, never a dark mode, lines only between ports and never over a card (the build checks it).

## When you finish a task

1. Run the checks of the parts you changed, and report any that fail. Check in the browser that the rest still works (rule 11), and say what is no longer there.
2. Update `README.md` if the way to use, run or extend Nexus changed.
3. Update this file if something it says is no longer true, or if the next person needs a new rule, command, folder or port. Correct the existing line instead of adding a history of changes, and keep the file under about two pages.
