# Nexus

The bank's platform for every model: register a model, evaluate it on scored records, see its KPIs, charts and maps, compare evaluations, run it every day, and keep a record of who changed what.

## What is in this repository

| Folder | What it is |
|---|---|
| `portal/` | The web screens (React, TypeScript, Vite) |
| `api/` | The API (Python, FastAPI, Postgres): accounts, projects, models, evaluations, activity log |
| `kpi/` | The KPI engine: one file per KPI, chart or model type |
| `blocks/` | The steps a pipeline is made of: clean, join and separate data; extract, prepare, train, score, evaluate, check |
| `runner/` | Runs the code that people write for their models, alone: no network, no passwords, with limits |
| `editor/` | VS Code in the browser, with what a model needs: its extensions, Kiro, and the program that saves the files in Nexus |
| `orchestration/` | Airflow: its image, and the small builder that turns a published pipeline into a DAG |
| `seed/` | The sample project: invented customers, models trained with XGBoost, four pipelines |
| `deploy/mlflow/` | The MLflow server: the record of training runs, versions and model files |
| `infra/terraform/` | Everything in AWS |
| `deploy/server/` | How Nexus runs on its server in AWS, with K3s for the trainings, and the machine of the long trainings |
| `deploy/kubernetes/` | What Kubernetes needs to run the trainings: `base`, the same everywhere, with `k3s` or `eks` |
| `docs/deploy.md` | How to install it, step by step |
| `docs/architecture/` | The architecture, from today to the North Star: an interactive page, AWS and UML diagrams |
| `design/access-catalog/` | The 35 landing and log-in designs the team can choose from |
| `design/model-pipelines/` | The design of how models are made, as interactive screens to show to an audience. Open `index.html` |
| `scripts/` | `dev.sh` starts Nexus locally; `maps.sh` downloads the street map; `ci-test.sh` runs every check |

## Run it on your computer

You need Docker. Nothing else has to be installed. On a new computer, `scripts/check-computer.sh` says what is missing.

```bash
scripts/dev.sh
```

Then open http://localhost:5180 and create an account with your email. For now it has to be a Gmail address; see [Accounts and mail](#accounts-and-mail). The first start takes a few minutes while images, packages and the street map download.

| Address | What |
|---|---|
| http://localhost:5180 | Portal |
| http://localhost:8180/api/docs | API, with every endpoint documented |
| http://localhost:8281 | MLflow, with its own login: user `nexus-service`, password in `.env` |
| http://localhost:8280 | Airflow, with its own login: user `nexus`, password in `.env` |
| http://localhost:5280 | VS Code. Open it from the files of a model, in Nexus |

The database has no port on the computer. To look inside: `docker compose exec db psql -U nexus`.

Changes to files under `portal/`, `api/`, `kpi/` and `blocks/` show up without restarting. `scripts/dev.sh --reset` starts again from an empty database. Running, Nexus uses about 2.3 GB of memory, up to 1.5 GB more while pipelines run and up to 2 GB more while a model trains. Each window of VS Code uses about 1.4 GB more, until a minute or two after it is closed. It can never pass 13.2 GB.

The first start writes random passwords for the tools to `.env`, which git ignores. Keep that file: without it the tools cannot open their databases again, except after `--reset`. It also has `NEXUS_ID_KEY`, which changes the ids of customers for codes: with another key, new files no longer join with the old ones. `NEXUS_ORGANIZATION` in the same file is the first word of the name of every bucket (up to 13 lower-case letters, digits or hyphens). Choose it before uploading data, because the files do not follow a new name.

The street map is our own copy of OpenStreetMap in `portal/public/maps/streets.pmtiles`, which git ignores, so the portal never contacts an outside map server. It has the whole country down to the main roads, and every street of one main city per state. `scripts/maps.sh` downloads it again with newer streets. To add a city, add a line to `CITIES` in `scripts/maps/build_streets.py`. The credit "© OpenStreetMap" on the maps must stay.

To work inside a ready-made environment with Python, Node, Terraform and the AWS CLI, open the folder in VS Code and choose "Reopen in Container".

The variable `NEXUS_ENVIRONMENT` says what an installation is for: `local`, `dev` or `production`. The database remembers the first answer for ever, and refuses sample data in production.

## See it with sample data

```bash
scripts/seed.sh
```

In about three minutes this creates the project "Credit card default" and adds every account of this computer to it as owner, with one map of each kind, two saved comparisons, four pipelines with a month of runs, and data in bronze, silver and gold with a training set. The model has its files, six trainings that really ran in Nexus (trees, neural networks and PyTorch), and a version that waits for the yes of an owner. Each account also gets "My practice project", which only that person sees and which is created in their name, so they can try every change that the assistant can prepare, and one example chat. In **Shared with me** they find a report, a comparison and a map that Lucía shared with them. It really trains three XGBoost models on a few thousand invented customers, evaluates them on eight past months, and records the training in MLflow, together with 45 example runs that each try other settings. Run it after you create your account; running it again only adds what is missing.

| Option | What it does |
|---|---|
| `--refresh` | Creates the project again, with months up to today |
| `--remove` | Takes it away |
| `--for EMAIL` | Adds only that account |

A sample project in which a person changed something is never replaced or removed. The sample people `lucia@nexus.example` (owner), `diego@nexus.example` and `marta@nexus.example` (editors) and `raul@nexus.example` (viewer) can also log in; their password is `NEXUS_SEED_PASSWORD` in `.env`. Only installations marked `local` or `dev` accept sample data. `scripts/dev.sh --seed` starts Nexus and does this in one step.

## Accounts and mail

People log in with their email. `NEXUS_EMAIL_DOMAINS` says which ones can have an account, separated by commas: `gmail.com` while Nexus is developed, and later the domain of the company. If it is empty, nobody can sign up. Nobody can sign up with `nexus.example`, the domain of the sample people.

Whoever signs up receives a code of 6 digits, which works for 15 minutes and 5 tries. Without that step, anyone could write the email of a colleague and see what was given to them. Without mail, a `local` installation creates the account at once, and any other refuses.

To connect mail on your computer:

1. Copy `terraform.tfvars.example` to `terraform.tfvars` in `infra/terraform/stacks/mail`, and write the address that Nexus sends from. Git ignores that file.
2. Create what it needs, after reading the plan:

   ```bash
   cd infra/terraform/stacks/mail
   terraform init -backend-config=../../backend.hcl
   terraform apply -var-file=../../terraform.tfvars
   terraform output -raw env >> ../../../../.env
   ```

3. Open the message that AWS sends to that address, and accept it.
4. Run `scripts/dev.sh` again. The container gets keys that last an hour and can only send from that address.

A new account of AWS is in test mode: 200 messages a day, and **only to addresses that accepted a message from AWS**. Add them to `test_receivers` in the same file. Leaving test mode is a request to AWS, best made with the domain of the company. Mail sent from a Gmail address through Amazon can arrive in the spam folder.

## First steps in the portal

1. **New project.** A project groups the models of one use case and the people who work on them.
2. **Register model.** Give it a name and say what kind of prediction it makes: binary, multi-class or regression.
3. **New evaluation.** Upload a `.csv` or `.parquet` file with one row per record, holding the model's prediction and what really happened. Nexus guesses which column is which; correct it if needed. A column with the state code gives the maps of the country; latitude and longitude give also municipalities, streets and drawn areas.
4. **Read the report**: KPIs, thresholds, KPIs by segment, charts and the map.
5. **Compare.** In the project's Evaluations tab, or on the page of a model, tick two or more evaluations and choose **Compare**. Add or remove charts, and save the comparison for the project; it is then listed at the top of that tab.
6. **Maps.** In the project's Maps tab, choose **Add a map** and pick a kind by its picture.
7. **Data.** In the project's Data tab, upload a file and say what each column is; see [Data](#data-bronze-silver-and-gold).
8. **Make the model** in Nexus, from its data to its scores; see [Making a model](#making-a-model).
9. **Versions and stages.** A version is made from a training, or added for a model that was trained somewhere else. A project owner moves versions between development, candidate, production and retired.

Roles in a project: a viewer sees everything except single records (on the maps, and in charts with a point for each record), an editor also registers models, writes their files, trains them, scores customers, runs evaluations, saves comparisons, and adds and changes maps, an owner also manages people and stages. Someone who is not a member cannot open the project. An owner also shares. Every change, and every time someone opens single records, is listed under the project's Activity tab.

## Sharing

An owner can show one thing to somebody without adding them to the project. The **Share** button is on the project, a model, the report of an evaluation, a saved comparison and each map.

| What is shared | They see | They do not see |
|---|---|---|
| Project | All its models, evaluations, comparisons and maps, also later ones | Pipelines, People, Activity |
| Model | Its versions, training runs and evaluations, and can compare them | Other models, the maps |
| Report | That report | Any other month, the model, the project |
| Comparison | Its name and its evaluations, as they were when it was shared | Any other evaluation or training run |
| Map | That map of one model, with every month and version | The reports, other maps, other models |

**They can only look.** Nobody sees single records or who made each thing, and places with fewer than 5 records stay hidden.

There are two ways, and both can be used at once:

- **Send** it to the email of a person. They receive a message with the link when mail is connected (see [Accounts and mail](#accounts-and-mail)), and find it in **Shared with me**, in the bar at the top. They log in with that email; without an account, it waits until they create one.
- **Copy link.** The link you copy opens for anyone who has it, without an account. To keep it only for the people on the list, choose **Only these people**, before or after copying it. The people of the project can always open it. A map opens with the month, KPI, version and state that the owner had the last time they shared it.

Removing a person, making a new link or **Stop sharing** works at once. The People tab lists everything that is shared of the project, and Activity says who shared what.

| Setting of the API | What it does |
|---|---|
| `NEXUS_PORTAL_URL` | The address of the portal, for the links in the messages. `http://localhost:5180` if it is not set |
| `NEXUS_OPEN_LINKS` | `false` takes away "Anyone with the link", also from the links that are already open |

A link only works where Nexus can be reached: on your computer, only there.

The API of shares is apart from that of projects: `routers/shared.py` has only `GET`, and `sharing.py` is the only place that says what a share reaches. To show something new in a share, add its address there and to `REACH` in `api/tests/test_sharing.py`, which tries every address with the five kinds; a test fails if one is missing.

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

## Data: bronze, silver and gold

The **Data** tab of a project has its tables, in the three levels of a medallion. Every version is kept and never changes.

| Level | What it is |
|---|---|
| **Bronze** | Each file exactly as it arrived |
| **Silver** | The same file, clean: right types, nothing repeated, and the ids of customers changed for codes |
| **Gold** | Clean tables joined, ready for several models. For each day, only what was already known that day |

1. **New table.** Choose a CSV or Parquet file. Nexus proposes what each column is, and you correct it: the customer, the day, numbers, personal data. These are the rules of the table.
2. **The rest happens alone.** Nexus cleans each file when it arrives, and then makes again every gold table that uses it.
3. **Bad rows go to quarantine**, with the reason. If there are too many, the file stops there and the last good version stays in use.
4. **New gold table** joins clean tables. **Prepare a training set** joins one with what happened later, and separates training, validation and test. The test has later days, and no customer is in two parts.

Personal data, such as names and telephones, stays in bronze. Changing the rules is only for the files that arrive from then on; an old file can be cleaned again with them, as a new version. The data of a project is never part of what is shared.

Every path, and what is checked in each step: [docs/architecture/medallion.md](docs/architecture/medallion.md).

## Making a model

Four screens, joined by the steps at the top of each one. Open them from a project, with **The whole system**, or from the page of a model.

| Screen | What it is for |
|---|---|
| **The whole system** | A map of the process, from the files to the scores, with what the project has in each step, and the logo of each tool that does the work |
| **Data and features** | The sources, the features (tables of gold) and the training set. Take out a source or a feature and see what changes. Press a card to see what it is, why it stopped, and the steps, the log and the code that made it |
| **Training** | The trainings of the model, first on its page, and its files in the editor |
| **Production** | The version in use, its results month after month, how much the customers changed, and the scores |

1. **Prepare the training set** in Data and features.
2. **Create the files.** On the page of the model, Nexus writes the first ones, and they work as they are. Create, rename, move and delete folders and files as you need, in the editor. They are saved by themselves.
3. **Train.** Choose trees (XGBoost), a neural network (scikit-learn) or a PyTorch network, change the settings in `nexus.yaml`, and press **Train**. The curves and the log appear while it runs. A training is only a try. It keeps exactly the files and the data that it used, so its files can be opened again later.
4. **Compare** the trainings, on validation data.
5. **Make a version.** Nexus scores the test records with the model of that training, measures the KPIs itself, and compares them with the limits of `nexus.yaml`. If one is not met, no version is made.
6. **Put it in production.** An owner does it; an editor can ask an owner. From then on, Nexus scores every customer each time that new features arrive, and keeps the scores in gold.

| File | What it says |
|---|---|
| `nexus.yaml` | What to train, with which settings, and the limits of a version |
| `training/columns.py` | The features the model learns from |
| `features/more.py` | Features calculated from others, the same way in training and in production |
| `training/trees.py`, `training/network.py`, `training/pytorch.py` | The code that trains: with XGBoost, scikit-learn or PyTorch |
| `inference/predict.py` | The code that scores |
| `tests/` | Tests, which run before each training |
| `uv.lock` | The version of each library |

### The editor

It is VS Code in the browser, with the files of the model, for editors and owners. Everything else is around it.

| Where | What |
|---|---|
| Above | The kind of model, and **Train**. It first saves what you have written, also what you had not saved. If VS Code does not say that it saved, Nexus tells you and does not train with old text |
| **Train**, **Compare** and **Version**, at the right | The curve, the KPIs, the checks and what the code said; the trainings beside each other; and making a version. They fold into a thin bar, to give the code more room, and stay as you left them |
| Files | The same ones as in Nexus. What you save appears in Nexus in a second or two, and the other way round. The bar below says **Saved in Nexus** |
| Autocomplete | Of Python, with exactly the libraries that a training has |
| **Kiro**, in the bar below | The AI assistant of AWS for code, in the terminal. The first time it asks how to sign in and gives a link and a code |
| Run and debug | **▷** above the code, or F5 to stop at a breakpoint. A file of any folder finds the others of the model, as in a training (`from features.more import add`) |
| Extensions | Python, Pyright (basedpyright), Ruff, the debugger, Jupyter, Error Lens, autoDocstring, Python Indent, YAML, TOML and Material Icon Theme. Others can be added from Open VSX |

- **Viewers** see the same screen, and read the files without VS Code.
- **When VS Code does not answer**, the screen says so and gives the simple editor of Nexus, with the same files. If the page stays empty, press **Change to the simple editor**, at the end of the **Train** panel. Where there is no VS Code, that one opens directly. It will go away when every place where Nexus runs has VS Code.
- **If two people change the same file**, nothing is lost: VS Code shows both texts and asks which one stays.
- **There is no data in VS Code**, on purpose. It has a terminal and internet, so records of customers never go there, and neither does what the code says while it trains. To try the code with data, press **Train**. To try something in the terminal or in a notebook, invent a small table.
- **When its server starts again**, VS Code opens again by itself, with what you had written. If it does not come back in a minute, the page keeps the text and says so: do not close it, and press **Try again**.
- **The first time that you copy or paste a file, or paste in the terminal**, the browser asks for the clipboard. Press **Allow**. In the terminal, copy with Ctrl+Shift+C and paste with Ctrl+Shift+V.
- **What you leave running in a terminal** ends some minutes after you close the page of the model.
- **Results that are not text**, as a picture or a `.npy`, and files over 200 KB stay only in VS Code, which says so. They do not stop **Train**, but code that Nexus does not have does.
- **A training has only the libraries of `uv.lock`.** What you install with `pip` in the terminal works there, and not in a training. To add one for everybody, see [What to know](#what-to-know).
- New files in folders that tools make (`env`, `venv`, `node_modules`, `__pycache__`, and those that begin with a point) and empty folders are not saved in Nexus.
- The key that VS Code has opens only the files of one model, and ends with the session of the person.
- **Licences.** VS Code here is code-server, which is open source (MIT) and uses the Open VSX store. The store of Microsoft is only for Microsoft's own VS Code, so Pylance and GitHub Copilot are not here.
- **Kiro needs an account and a licence.** On your own computer you can use a personal account. For the code of a company, use only the subscription of the company. To leave Kiro out, write `NEXUS_EDITOR_KIRO=no` in `.env` and start `scripts/dev.sh` again.
- On one computer there is one VS Code for everybody who uses it, with one terminal and one login of Kiro. On the server of AWS each person has their own, a Pod of Kubernetes with the same image (`person_editors.py`). It ends 10 minutes after they close it, and what they had there stays. Three people can have it open at once; while it is full, the others get the simple editor. It has another address, so the code of people never shares one with the session of Nexus.

**To update VS Code**, once a month, or in days when there is a security problem:

1. Make a change with only that: never together with the libraries of the models (`runner/pyproject.toml`), which stop every model until its `uv.lock` has them.
2. In `editor/Dockerfile`, write the new version of code-server and its two sha256. In `editor/extensions.txt`, the exact version of each extension, from Open VSX.
3. Keep the image of before (`docker tag`), to go back to it if something goes wrong.
4. Copilot comes inside code-server, and `editor/Dockerfile` takes it out. Look at whether the new version brings more of it.
5. `editor/fix_vscode.py` corrects what does not work in VS Code inside a page and has no setting: New File after pressing something outside it, coming back when its server starts again, and signing out. If the new version has other text there, the image is not built, and the file says what each correction is for.
6. Build it with another name, run `NEXUS_EDITOR_IMAGE=<name> editor/tests/container.sh`, and look at it in the browser: completing, Ruff, the debugger, a notebook, the files in both directions, and Train. Press Compare or Train at the right, and then New File with a file of a folder open: the box for the name has to appear. Last, write something and run `docker restart nexus-editor-1` at once: VS Code has to come back alone, with that text.

### What to know

- **The code runs alone.** The `runner` container, which on the server is a Pod of Kubernetes for each training, has no network and no passwords, and each training has limits of time, memory and disk. The network is closed two times: by the container, and by the kernel for each program of that code. The code never gets the ids of customers, nor the test records with their answers.
- **Changing the features never changes a version in silence.** The version in production gets only the features that it learned from, so adding others is safe. If one of them is taken out, or comes from another place, Nexus stops scoring with that version and says why in Production.
- If the runner stops while it scores the customers, Nexus asks for the scores again, three times at most.
- **Only models of yes or no** (binary) can be made here. The others are registered and evaluated as before.
- `NEXUS_OTHER_APPROVER=true` stops the person who made a version from putting it in production. It is off by default.
- The libraries are those of `runner/pyproject.toml`: XGBoost, scikit-learn, PyTorch, pandas, NumPy and PyArrow. To add one, write its exact version there, make `runner/requirements.lock` again with the command of its first lines, and start `scripts/dev.sh` again.
- **A training that is cut goes on from its saved progress**, saved every 10 minutes and when its machine turns off. The files that Nexus writes already do it. With trees it is `callbacks=[track]`. In a network, the loop is `for epoch in track.epochs(settings["epochs"], network, optimizer):`, without `optimizer` in scikit-learn. With `for epoch in range(...)`, as in older models, the training works and starts from zero after a cut. Only what is given to `track.epochs` is saved, with the best model and the curve.
- **PyTorch** runs on the processor, without a graphics card. A network gives one number for each record, before the sigmoid, and `track(epoch, prepare, network)` draws its curve and says when to stop. The files of a model from before PyTorch go on as they were; pressing **PyTorch network** adds its code, and its version to `uv.lock`.

## Pipelines

A pipeline is a chain of blocks that Nexus runs by itself. Three kinds are for one model: **score** the customers of each day and check the result, **train** a new version and evaluate it, and **repeat** an evaluation. The others **follow the data**: Nexus makes them with the tables and starts them when a file arrives, so they have no time of their own. Airflow runs them; people work in Nexus.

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

The blocks for scoring and training still read the invented customers of the sample project, and cannot use versions made in the editor: Nexus scores with those by itself.

### To add a block

Write it in `blocks/nexus_blocks/` with `@block(...)`, as `check.py` does. Its inputs, outputs and settings are declared there, and the screens show them without changes. Use it in a pipeline in `templates.py`.

### Ports and adapters

Nexus never talks to Airflow, MLflow or the service that sends mail directly. It talks to a **port**, written in the words of Nexus, and an **adapter** translates.

| Port | Adapter | What passes through it |
|---|---|---|
| `PipelineEngine` in `api/nexus_api/pipelines/engine.py` | `api/nexus_api/pipelines/airflow/` | Publish, start, stop, run again, mark, read runs and logs |
| `Tracker` in `api/nexus_api/tracker.py` | `api/nexus_api/mlflow_tracker.py` | Send trainings with their models, evaluations and stages; bring registered versions |
| `RunSource` in `api/nexus_api/training.py` | `MlflowRuns` in the same file | Read training runs for Compare |
| `JobRunner` in `api/nexus_api/making/jobs.py` | On a computer `folder_jobs.py`, and on the server `kubernetes_jobs.py`, both beside it | Run the code of a model, follow it, stop it |
| `Editors` in `api/nexus_api/making/editors.py` | `one_editor.py` on a computer and `person_editors.py` in Kubernetes, beside it | Open the files of a model in VS Code |
| `Mailer` in `api/nexus_api/mail.py` | `api/nexus_api/ses.py` | Send a message |

For another engine, write a class with the methods of `PipelineEngine`, choose it in `_connect` of `engine.py`, and add it to the places in `api/tests/test_engine_contract.py`. The same tests then run against an engine in memory, the Airflow adapter over a simulated Airflow, and the new one. No screen changes, and a test fails if any other file knows Airflow.

With Nexus running, the same tests also run against the real tools. They use names of their own and remove what they made:

```bash
cd api
NEXUS_LIVE_AIRFLOW=yes NEXUS_LIVE_MLFLOW=yes ../.venv/bin/pytest -n0 -k real \
  tests/test_engine_contract.py tests/test_tracker.py
```

### What Nexus writes to MLflow

- Each finished evaluation, as a run in the experiment `<project>/<model>/evaluations`, with its KPIs. Never records of customers.
- Each finished training of the editor, as a run in the experiment `<project>/<model>`, with its settings and curves. The model file goes too when it is from XGBoost; any other kind can have records of customers inside, so it stays in Nexus. Its version is registered when it is made.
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

## The assistant

A chat that answers questions about what is in Nexus, opens screens, compares versions, finds the best one under a rule, prints reports and prepares changes. Press the Nexus symbol that floats on every screen to open it. Drag the symbol, or move it with the arrow keys: it stays where you left it, also after logging out and on another computer.

Ask by writing or with the microphone, which writes what you say in the box so you can correct it. While it answers, a line says which agent it is asking and what that agent is doing. Press an agent to see what it was asked, what it did and what it answered; when the answer is ready, press "Asked 3 agents" to see all of them. The chat stays open while it opens screens, and gives you a way back.

- **It reads Nexus live, as the person who asks.** Nothing is copied to another database. Chats are in Postgres, up to 10 for each person, and only their owner can read them.
- **It changes nothing by itself.** The AI can only write a proposal. Nexus does it when the person confirms it, once, within 10 minutes, and the Activity tab says that it was through the assistant.
- **It only changes what that person created**: both the project and the thing. An owner of someone else's project can read it here, and change it on the screens. Deleting, people, roles, stages, publishing, marking results and passwords are never possible.
- **Records of customers never reach the AI**, nor places with fewer than 5 of them, nor the detail of an error in the code. Customer numbers, telephones and e-mails are also taken out of what people write in the chat; a name written by hand cannot be recognised, so do not write one.
- **The best version is calculated by Nexus**, on the same test records for every version, and says whether the lead could be luck.

| Part | File in `api/nexus_api/assistant/` |
|---|---|
| Ports, and their adapters | `model.py` with `bedrock.py` (Claude in Amazon Bedrock); `speech.py` with `transcribe.py` (Amazon Transcribe); `choices.py` with `parameter_store.py` (AWS Parameter Store) |
| The orchestrator and its specialists | `agents.py` |
| What it can read | `tools/`, one file for each specialist |
| What it can propose, and for whom | `proposals.py`, `ownership.py` |
| The questions that the chat offers on each screen | `ideas.py` |
| What it remembers of a chat | `memory.py` |
| The screens it can open | `screens.py` |
| What it knows about using Nexus | `guide.md` |

Its screens are in `portal/src/assistant/`: `symbol.tsx`, `chat-window.tsx`, `agents.tsx` (a line for each agent, with its words in `agents-in-words.ts`), `cards.tsx` (rankings, comparisons, changes to confirm), `over-time.tsx` (every evaluation of a period) and `use-microphone.ts`. `place.ts` keeps the symbol away from the edges and the scroll bar, with a margin that depends on the screen: 16 pixels on a phone, up to 36 on a large one. `voice.ts` tells a voice from noise, so the bars of the microphone move only when someone speaks: not with keys, a hum or music, and if no word is understood in 2 seconds they stop. `use-conversation.ts` holds the answer that is being written.

### A question that shows the agents at work

This is the example for showing Nexus to stakeholders. One question has three parts, each for a different agent, so the orchestrator pattern can be seen: one agent coordinates, and others do the work.

Before you start: Nexus runs with `scripts/dev.sh`, the assistant is connected (see below), and your account has the [sample project](#see-it-with-sample-data).

1. Open the project **Credit card default**: `http://localhost:5180/p/sample-credit-card-default`
2. Open the chat with the floating symbol, and press **+** to start a new chat.
3. Paste this question:

   ```text
   Review this project: which version is the best by KS, how was that version trained, and did any of its pipelines fail? Ask your three specialists.
   ```

| What you see | What it shows |
|---|---|
| "Reading your question" | The orchestrator decides which agents to ask |
| "Asking 2 agents": **Models and evaluations** and **Pipelines and engine** | They work at the same time, because neither needs the other |
| "Asking 1 agent": **Training runs** | It comes afterwards, because the orchestrator first had to learn which version is the best |
| "Writing the answer", and then "Asked 3 agents" | The orchestrator joins what they found. It takes about 35 seconds |

Press an agent, while it works or afterwards, to see what it was asked, what it did and what it answered. With the sample data, version 3 is the best, with a KS of 47.4% against 45.4% for version 2 on the same test records; it was trained with XGBoost on 12,000 customers; and two pipelines have a failed run: "Branch applications daily", because about 16% of its rows had no state, and "Clean new files", because 9.0% of the rows of a file were not good. The limit of both is 5%.

Then ask something simple, to show the difference: `How many versions does this model have?` No agent is called: the orchestrator reads it by itself in about 3 seconds.

The AI decides each time whom to ask and how to say it, so the words, the seconds and sometimes the order change. "Ask your three specialists" makes it call all of them. Try it once before a presentation: the sample pipelines keep running every day, so the newest run can be another one.

### Connect it on your computer

Without this it says that it is not connected, and the rest of Nexus works.

Its AWS keys last one hour, and `scripts/dev.sh` renews them while it runs. If Nexus was started with `docker compose up` alone, or your AWS sign-in ended, its symbol stays on the screen, and the chat says that it is not connected or that the AI service does not accept Nexus. Sign in to AWS, and start `scripts/dev.sh` if it is not running: in about a minute it works again, without opening the page again.

1. In the AWS account of the proof of concept, accept the agreement of the Claude model in Amazon Bedrock. Today it is **Sonnet 4.6**, the strongest that suits it among those open in this account. New accounts have a limit of 0 tokens a minute for Opus 4.7, Sonnet 5 and later, which only AWS Sales can raise; `aws service-quotas list-service-quotas --service-code bedrock` shows it. Opus 5.6 also needs AWS to keep questions and answers for 30 days.
2. Create what it needs, after reading the plan:

   ```bash
   cd infra/terraform/stacks/assistant
   terraform init -backend-config=../../backend.hcl
   terraform apply -var-file=../../terraform.tfvars
   terraform output -raw env >> ../../../../.env
   ```

3. Run `scripts/dev.sh` again. The container gets keys that last an hour and only allow asking those models, writing down speech and reading its parameters. They are renewed only while `scripts/dev.sh` runs.

The microphone works without that agreement. If a question is answered with "The AI service does not accept Nexus", the agreement or the limit is missing: the log of the API says why. With Sonnet 4.6, 65 real questions cost $3.36, about 5 cents each.

A person can ask 100 questions a day and confirm 20 changes an hour.

### Change its model or its limits

They are in AWS Parameter Store, under `/nexus-poc/assistant`. Nexus reads them every five minutes, so nothing has to be started again.

| Parameter | What it is | It starts with |
|---|---|---|
| `model` | The Claude model that answers | `us.anthropic.claude-sonnet-4-6` |
| `second-model` | Answers when the first one declines, or `none` | `none` |
| `region` | Where Bedrock and Transcribe are used | `us-west-2` |
| `daily-questions` | The most questions of each person in a day | `100` |
| `remembered-messages` | How many messages of the open chat, questions and answers, it reads again with each question: from 0 to 100. More of them cost more | `30` |
| `speech` | Whether the microphone is on: `true` or `false` | `true` |
| `speech-vocabulary` | The lists of technical terms of Transcribe | `nexus-en,nexus-es` |

```bash
aws ssm put-parameter --profile nexus-poc --region us-west-2 --overwrite \
  --name /nexus-poc/assistant/daily-questions --value 50
```

A new model also has to be in `models` of `stacks/assistant/variables.tf`, which is what the role allows. Terraform creates the parameters and then leaves the values that people write. If AWS does not answer, Nexus keeps the last values it read. A value written wrongly is not used, and the log of the API says so.

Without `NEXUS_ASSISTANT_PARAMETERS`, or before the first answer of AWS, Nexus uses the settings of `.env`: `NEXUS_ASSISTANT_MODEL`, `NEXUS_ASSISTANT_SECOND_MODEL`, `NEXUS_ASSISTANT_DAILY_QUESTIONS`, `NEXUS_ASSISTANT_REMEMBERED_MESSAGES`, `NEXUS_SPEECH` and `NEXUS_SPEECH_VOCABULARY`.

### How it talks

- **It offers questions about the open screen**, and only ones that have an answer there: why a pipeline failed, if one did; the best version by KS, if two versions have it on the same records; how to register the first model, in an empty project. Nexus chooses them, not the AI, so they come at once and cost nothing.
- **It asks back.** It works in steps (think, use a tool, look at the result, go on). When a question can mean several things, or something is missing, it looks for it first, and then asks one thing with buttons for the answers (`ask_person` in `agents.py`).
- **It remembers the chat**: the last `remembered-messages`, the rankings and screens it showed, and whether a change was confirmed. A line in the chat shows from where it remembers. Each chat has its own memory.
- **"All" means all.** For the evaluations of a year or of some months, `compare_over_time` takes every one of them, also of versions made before, and draws a line for each version. Two versions are compared only in the months that both were measured on the same records. What is left out is named, with the reason. Compare still holds 8, so with more the chart stays in the chat.
- **Typing stops the microphone** at once. What was heard stays in the box, and nothing heard later replaces it.
- **The chat shows only the agents that were called**, each with a sentence for the person: what it was asked (`in_short` of `Task`) and what it found, which the specialist writes between two marks (`MARK` in `agents.py`). The names that only the tools use stay between the agents. A simple question has no agents, so its line opens what the orchestrator read.

### To extend it

- **A new screen**: its path in `screens.py`, and its questions with `@on(...)` in `ideas.py`. A test fails if one is missing.

- **A card in the chat**: its type in `portal/src/assistant/types.ts`, a component in `cards.tsx`, the tool that shows it with `work.show(...)`, and how the chat remembers it, in `_in_words` of `memory.py`.
- **A tool**: a function with `@tool(...)` in the file of its specialist. It finds the project with `work.project(...)`, which checks the person's role.
- **A change**: a class with `@kind` in `proposals.py`. It must find things through `ownership.py`.
- **Another AI or speech service**: a class with the methods of the port, chosen in `_connect`, that passes `api/tests/test_assistant_contract.py`.
- **A new KPI** has to be understood when it is said: run `python -m nexus_api.assistant.words` as that file says. A term that the service writes as it sounds ("rock curve") is put right by `SOUNDS_LIKE`, in the same file.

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

It runs lint, formatting and tests for `kpi/`, `api/`, `blocks/`, `seed/`, `runner/` and `editor/`, the tests of `orchestration/` when its image is on the computer, lint, types, formatting, tests and build for `portal/`, and Terraform validation. It needs Python with `uv`, Node 22 or newer, and Terraform. The same script runs in AWS for every pull request.

## Branches

| Branch | Purpose |
|---|---|
| `main` | Production |
| `develop` | Development environment |
| `feature/ip70574/<name>` | New functionality |
| `fix/ip70574/<name>` | Bug fixes |

For each change, make a new `feature/` or `fix/` branch from the latest `develop`, push it, and open a pull request into `develop`. The branch must contain the latest merge, and a pull request can be merged only after its tests pass. `develop` is promoted to `main` the same way.

## AWS

**[docs/deploy.md](docs/deploy.md) is the step by step**, from an empty laptop to Nexus on a server of AWS. In GitHub Copilot, `/deploy-nexus` follows it, and stops where a person has to decide.

One command, `scripts/server.sh install`, creates everything from a clone. A person reads the plan and says yes. It makes one server with Nexus and a small Kubernetes (K3s) for the trainings, a database managed by AWS, the files in S3, seen as folders, and one machine only for long trainings, which is off until one waits.

**The whole infrastructure costs about $85 a month** for 10 people, with the tests, the assistant and tax. The hours of the machine of the long trainings are apart: $0.07 each. Later, with EKS, it is $258. Every line, for each plan: **[docs/costs.md](docs/costs.md)**.

It is on from Monday to Friday, 8:00 to 18:00. At 18:00 it turns itself off, but never while a short training, a pipeline or an evaluation is running. A long training goes on in its own machine with the server off, and saves its progress every 10 minutes ([how](#what-to-know)).

`NEXUS_LONGEST_WORK_HOURS` says how long that work can take. The server gives it 7 days. On a computer it is not set, and the limits are 20 minutes for a training, 30 for each step and 6 hours for a pipeline.

The parts, and the way to EKS: [docs/architecture/infrastructure.md](docs/architecture/infrastructure.md). The Terraform: [infra/terraform/README.md](infra/terraform/README.md).

## Not built yet

- VS Code on the computer of each person, with an extension of Nexus. On the server, VS Code in the browser has room for three people at once.
- In the editor: branches, models that are not of yes or no, and training again by itself or telling the owners when the AUC falls.
- Sources that are not files: the map of Data and features shows Data lake and Databases as not connected.
- A screen to build a pipeline block by block.
- Deleting a table, or one customer from every level.
- Messages by mail or chat when a run fails; today the Pipelines screen says which ones need a person.
- Deleting the files of old runs.
- Connections to Hive and Databricks; today an evaluation reads an uploaded file.
- Letting whoever receives a share change something; today they only look.
- Single sign-on; today accounts are an email and a password kept in the database, and nobody can change a forgotten password.
- EKS, with a group of machines for each kind of work: [infrastructure.md](docs/architecture/infrastructure.md) says how. Only the Kubernetes files of the trainings are written. The Terraform under `infra/terraform/envs` still describes the earlier proof of concept, kept under the tag `michelangelo-poc`.
