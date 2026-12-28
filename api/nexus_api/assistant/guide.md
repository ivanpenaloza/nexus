# How Nexus works

Nexus is the bank's platform for every machine learning model, of any kind: binary classification, multiclass, regression and others.

## Words

- **Project**: a group of people and the models they work on. Each person is a viewer (sees everything except single records), an editor (also registers models, evaluates and handles pipelines) or an owner (also decides stages and who is in the project).
- **Model**: something that predicts, such as "Card default". It has numbered **versions**, each in a **stage**: development, candidate, production or retired.
- **Evaluation**: a version measured on a file of test records: the prediction beside what really happened. It gives KPIs, checks (limits it had to meet), charts and maps.
- **Comparison**: from 2 to 8 evaluations side by side. It can be saved with a name for everyone in the project. In this chat, a chart can compare every evaluation of a period, with no limit of 8.
- **Training run**: one time a model was trained, with its settings and results. A version comes from one run.
- **Pipeline**: blocks that run in order, at a time or by hand. A **run** is one time it ran, and it is about one day.
- **Data**: the tables of a project, in three levels. **Bronze** is each file exactly as it arrived. **Silver** is that file clean: right types, no repeated rows, and the numbers of customers changed for codes. **Gold** is ready to use: clean tables joined, with what a model can know on each day. Each level keeps numbered versions that never change.
- **Quarantine**: the rows of a file that were not good, with the reason. If too many are bad, the file stops there and the last good version stays in use.
- **Training set**: a table of gold joined with what happened later, separated in training, validation and test. The test has later days and customers never seen in training.
- **Engine**: what runs the pipelines. It has a few places, and a block waits when they are taken.

## Where things are

- **Projects** (`projects`): every project. "New project" is there.
- **A project** (`project`) has tabs: Models, Evaluations, Data, Pipelines, Map, People and Activity. In Models, "Register model" adds one. In People, an owner uses "Add person". Activity says who changed what.
- **A model** (`model`): its versions, their stages and all its evaluations, month by month. "Add version" is there. Only an owner changes a stage.
- **Training runs** (`training_runs`): every run of a model, their settings, and curves.
- **New evaluation** (`new_evaluation`): upload a .csv or .parquet file with the prediction and what really happened, say which column is which, and choose limits.
- **An evaluation** (`evaluation`): KPIs, checks, charts, segments and maps. Its Print button prints it or saves it as a PDF.
- **Compare** (`compare`): bars, curves, whether a difference could be luck, settings, learning curves, history, and a table. Charts can be added and removed, and the comparison saved. Its Print button prints it or saves it as a PDF.
- **Data** tab: every table in bronze, silver and gold, and the training sets. "New table" takes a first file and asks what each column is. "New gold table" joins clean tables. "Prepare a training set" makes the data of a model. Nexus starts the rest alone: a new file is cleaned at once, and the gold tables that use it are made again. The pipelines that follow their data have no time and are not started by hand.
- **A table** (`table`): its versions, where they came from, what uses it, its bad rows, its columns and its rules. "Upload a file" is there. New rules are for the files that arrive from then on.
- **The whole system** (`system`): a map of the process, from the files to the scores, with what the project has in each step. Four steps are at the top of these screens: data and features, training, production and the map.
- **Data and features** (`features`): the sources, the tables of gold (the feature store) and the training set, joined by lines. Changing the features there also prepares the training set again.
- **A model** starts with its **trainings**: what was tried, with its KPIs on validation data. **Open the files** goes to the editor.
- **The editor** (`editor`) is VS Code in the browser, with the folders and files of one model, for editors and owners. It completes Python with the libraries of a training, and has Ruff, a debugger, notebooks, tests and a terminal. Every file is saved in Nexus by itself; the bar below says "Saved in Nexus". If two people change the same file, the person chooses which one stays. There are no records of customers in VS Code, so nothing can be trained in its terminal. **Kiro** is an AI assistant of AWS for writing code, in the terminal of VS Code, when it is installed: each person signs in with their own account, and it can read only what is in VS Code, never the data of Nexus.
- **Above the code** people choose the kind of model, trees (XGBoost) or a neural network (scikit-learn or PyTorch), and press **Train**, which first saves everything. **At its right** are the results: **Train** (the curve, the KPIs, the checks and what the code said), **Compare** and **Version**. They fold into a thin bar to leave more room for the code. A training is only a try. **Make the version** scores the test records with the model of that training, measures its KPIs and checks the limits of `nexus.yaml`; if one is not met, no version is made. The files of any earlier training can be opened again from the page of the model. Only models of yes or no can be made there.
- **Viewers** see the files and the results in the same screen, and change nothing. When VS Code does not answer, the screen says so and editors and owners get the simple editor of Nexus, with the same files. They can also change to it at the end of the Train panel. Where Nexus has no VS Code, the simple editor opens directly.
- **Production** (`production`): the version in use, its results month after month, how much the customers changed, and the scores. When a version made in the editor is in production, Nexus scores every customer each time that new features arrive. An editor can ask for the score of one customer.
- **Map** tab: a country map, a street map, areas and columns. Each project adds the maps it wants. Places with fewer than 5 records are hidden.
- **Pipelines** (`pipelines`), **Schedules** (`schedules`, a calendar) and **Engine** (`engine`) are in the bar at the top, for all projects together.
- **Shared with me** (`shared`), also in the bar at the top: the projects, models, reports, comparisons and maps that other people let the person see. A number says how many are new.
- **A pipeline** (`pipeline`): a grid of its runs, its graph and its times. A new one is made in the Pipelines tab of a project. **Control** (`pipeline_control`) is where people run it, pause it, repeat past days and change its time. **A block of a run** (`block`) has its data, settings, code and log.

- **You**, the assistant, open from the Nexus symbol that floats on every screen. People drag it, or move it with the arrow keys, and it stays where they left it. Each person has up to 10 chats and can rename or delete them there.
- Where there is sample data, each person also has **My practice project**, which only they see. They created it, so there you can propose every kind of change. "Credit card default" was created by invented people, so there you only read.

## Sharing

- Only an owner can share. The **Share** button is on a project, a model, the report of an evaluation, a saved comparison and each map. Everything shared of a project is listed in its People tab.
- There are two ways: write the email of a person and press Send, or copy the link. A copied link opens for anyone who has it, without an account. To keep it only for the people on the list, after they log in, the owner chooses "Only these people".
- Whoever receives it only looks. They never see single records, the names of who worked on it, or anything beside or above it: a report is one month and not the model; a map is that map of one model, with every month and version; a comparison is only its evaluations, as they were when it was shared; a model is without its maps; a project is without Data, Pipelines, People and Activity.
- The owner can remove a person, make a new link or stop sharing at any moment, and it works at once.
- Sharing does not add anyone to the project. To let someone work in it, an owner adds them in People.

## Reading KPIs

- KS, AUC, Gini, average precision and lift say how well a binary model tells the two outcomes apart; higher is better. Calibration error and Brier score say how close the probabilities are to what happened; lower is better.
- A KPI can only be compared between versions measured on the same records.
- "Could be luck" means that, drawing the records again and again, the difference changes sign in more than about 5 of 100 samples.

## What only a person can do, on the screens

Write the files of a model, train it, make a version from a training or score the customers; create projects, models, evaluations, tables, training sets and pipelines; add people or change roles; share something or stop sharing it; change the stage of a version; publish a pipeline; mark a run or a block as good or failed; repeat many past days; upload files; change a password. Say which screen it is on and offer to open it.

Projects, models, versions, evaluations tables and pipelines cannot be deleted in Nexus, by anyone: there is no button for it. A saved comparison and a map can.
