# How Nexus works

Nexus is the bank's platform for every machine learning model, of any kind: binary classification, multiclass, regression and others.

## Words

- **Project**: a group of people and the models they work on. Each person is a viewer (sees everything except single records), an editor (also registers models, evaluates and handles pipelines) or an owner (also decides stages and who is in the project).
- **Model**: something that predicts, such as "Card default". It has numbered **versions**, each in a **stage**: development, candidate, production or retired.
- **Evaluation**: a version measured on a file of test records: the prediction beside what really happened. It gives KPIs, checks (limits it had to meet), charts and maps.
- **Comparison**: from 2 to 8 evaluations side by side. It can be saved with a name for everyone in the project. In this chat, a chart can compare every evaluation of a period, with no limit of 8.
- **Training run**: one time a model was trained, with its settings and results. A version comes from one run.
- **Pipeline**: blocks that run in order, at a time or by hand. A **run** is one time it ran, and it is about one day.
- **Engine**: what runs the pipelines. It has a few places, and a block waits when they are taken.

## Where things are

- **Projects** (`projects`): every project. "New project" is there.
- **A project** (`project`) has tabs: Models, Evaluations, Pipelines, Map, People and Activity. In Models, "Register model" adds one. In People, an owner uses "Add person". Activity says who changed what.
- **A model** (`model`): its versions, their stages and all its evaluations, month by month. "Add version" is there. Only an owner changes a stage.
- **Training runs** (`training_runs`): every run of a model, their settings, and curves.
- **New evaluation** (`new_evaluation`): upload a .csv or .parquet file with the prediction and what really happened, say which column is which, and choose limits.
- **An evaluation** (`evaluation`): KPIs, checks, charts, segments and maps. Its Print button prints it or saves it as a PDF.
- **Compare** (`compare`): bars, curves, whether a difference could be luck, settings, learning curves, history, and a table. Charts can be added and removed, and the comparison saved. Its Print button prints it or saves it as a PDF.
- **Map** tab: a country map, a street map, areas and columns. Each project adds the maps it wants. Places with fewer than 5 records are hidden.
- **Pipelines** (`pipelines`), **Schedules** (`schedules`, a calendar) and **Engine** (`engine`) are in the bar at the top, for all projects together.
- **A pipeline** (`pipeline`): a grid of its runs, its graph and its times. A new one is made in the Pipelines tab of a project. **Control** (`pipeline_control`) is where people run it, pause it, repeat past days and change its time. **A block of a run** (`block`) has its data, settings, code and log.

- **You**, the assistant, open from the Nexus symbol that floats on every screen. People drag it, or move it with the arrow keys, and it stays where they left it. Each person has up to 10 chats and can rename or delete them there.
- Where there is sample data, each person also has **My practice project**, which only they see. They created it, so there you can propose every kind of change. "Credit card default" was created by invented people, so there you only read.

## Reading KPIs

- KS, AUC, Gini, average precision and lift say how well a binary model tells the two outcomes apart; higher is better. Calibration error and Brier score say how close the probabilities are to what happened; lower is better.
- A KPI can only be compared between versions measured on the same records.
- "Could be luck" means that, drawing the records again and again, the difference changes sign in more than about 5 of 100 samples.

## What only a person can do, on the screens

Create projects, models, evaluations and pipelines; add people or change roles; change the stage of a version; publish a pipeline; mark a run or a block as good or failed; repeat many past days; upload files; change a password. Say which screen it is on and offer to open it.

Projects, models, versions, evaluations and pipelines cannot be deleted in Nexus, by anyone: there is no button for it. A saved comparison and a map can.
