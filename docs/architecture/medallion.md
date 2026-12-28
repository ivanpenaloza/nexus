# The medallion: bronze, silver and gold

Where every file of Nexus is, who writes it, who reads it, and what is checked on the way. On one computer the levels are folders. On the server in AWS each one is a bucket of S3, which the programs see as a folder.

![The data: bronze, silver, gold and ml](12-data.svg)

## The levels

| Level | What it has | Who can write in it |
|---|---|---|
| **Bronze** | Each file exactly as it arrived, and its bad rows in quarantine | The API, when someone uploads a file. The Clean pipeline writes the quarantine |
| **Silver** | The same rows, clean: right types, nothing repeated, customer ids changed for codes | The Clean pipeline |
| **Gold** | Tables ready to use by several models, and the scores of the customers | The pipeline of each gold table. The API writes the scores |
| `ml`, which is not part of the medallion | Training sets, the log of each run, the code and the model of each training | The training set pipelines, every run, and the API for what the editor makes |

Each level is a bucket of its own, so the one with the real ids can be locked apart from the others.

## Every path

`<organization>` is `NEXUS_ORGANIZATION` in `.env`, and the environment is `local`, `dev` or `production`. On a computer the buckets are folders inside `/data`. In S3 their names also end in `-<account>-us-west-2-an`.

```
<organization>-nexus-local-bronze/
  raw/<project>/<table>/version=v0003/accounts.csv
  quarantine/<project>/<table>/version=v0003/part-00000.parquet

<organization>-nexus-local-silver/
  <project>/<table>/version=v0003/part-00000.parquet

<organization>-nexus-local-gold/
  <project>/<table>/version=v0002/part-00000.parquet
  <project>/<model>-predictions/model_version=4/date=2026-12-27/run=<run>/part-00000.parquet
  <project>/<model>-performance/version=v0004/part-00000.parquet                                 planned

<organization>-nexus-local-ml/
  training-sets/<project>/<model>/version=v0005/split={train,validation,test}/part-00000.parquet
  runs/<pipeline>/<run>/<block>/try-1/{log.jsonl,result.json}
  code/<project>/<fingerprint of the files>.tar.gz
  models/<project>/<model>/training=<code>/{model.ubj,model.pkl}
  mlflow/projects/<project>/<model>/                                                             planned
```

**Only `blocks/nexus_blocks/lake.py` builds these paths**, also the planned ones, and `blocks/tests/test_lake.py` compares each one, letter by letter, with this tree. Files from before the medallion (`uploads`, `models`, `runs`) did not move.

## Versions

- A version is a folder that never changes. A new file, or new rules, make the next number.
- **`_manifest.json` is written last.** It has the SHA-256 of each file, the rows, the columns, who made it, when, in which run, and every version it was made from. In gold it also says from which table and column each feature comes (`origins`): a model in production is used only while its features still come from there. A folder without it does not exist for Nexus, so nobody reads half a table.
- A file, its quarantine and its clean version have the same number: version 3 of silver comes from version 3 of bronze.
- In gold and in the training sets, the same versions with the same settings do not make another version. A number can be missing when a run died half way.
- The version in use is the one made from the newest data, not the one with the highest number. An old run that is repeated never replaces newer data.
- When the files of a table only add rows, the table is all of them together, and a later file corrects the rows of an earlier one. A file cleaned again with other rules replaces itself and keeps its place. When each file has everything, only the newest can be cleaned again.
- Before using a file, its SHA-256 is compared with the manifest.

## From a file to a training set

| Step | Starts when | What is checked | If it fails |
|---|---|---|---|
| Into bronze | A person uploads a CSV or Parquet file | It opens; its size; it is not the same file again | The upload is refused, and nothing is kept |
| Bronze to silver (`data.clean`) | A file arrived | The columns of the rules, types, ranges, repeated rows, days in the future, and outcomes that could not be known yet when the file arrived | Bad rows go to quarantine with the reason. If there are too many (5% of the file, or 20% of one day, unless the rules say another limit), it stops and the last good version stays in use |
| Silver to gold (`data.join`) | One of its tables has a new clean version, or the gold table was just created | Joining adds no rows; for each day only what was already known that day; the files that make a table have the same columns, and codes from the same key; most rows find their match | It stops, and the last good version stays |
| Training set (`data.training_set`) | A person asks for it | The outcomes are complete, in all and in each day; no customer in two parts; the test is later than the training, with the days that an outcome takes in between | It stops |

Nexus starts each next pipeline itself, in the same transaction in which it writes down the new versions. If several files arrive together, they are joined once with the newest of each. If a pipeline is paused, it waits and then reads the newest. These pipelines follow their data, so they have no time and no past days.

## From a training set to the scores

| Step | Starts when | What is checked | If it fails |
|---|---|---|---|
| Training | A person presses **Train** in the editor | No passwords in the files; the libraries have a fixed version; the tests of the person pass; one result for each record | The training says why, and leaves no model |
| Version | A person presses **Make a version** | The model of that training scores the test, without seeing the answers. Nexus measures the KPIs and compares them with the limits of `nexus.yaml` | No version is made |
| Scores | A version made in the editor is in production and gold has a new version, or a person asks | One probability for each customer of the newest day | The earlier scores stay |

The code of people runs in a container of its own, `runner`, without network or passwords. It gets a copy of the training and validation data without the codes of the customers. The model file and the code stay in `ml`. MLflow gets a copy of the model only when it is from XGBoost (`model.ubj`): any other kind can have records of customers inside. The scores come out as numbers only, so nothing that the code writes is opened by Nexus.

## Customers

- **Ids become codes** between bronze and silver: `c_` and 24 letters and digits, calculated with `NEXUS_ID_KEY`. The same customer has the same code in every table of a project, and another one in another project. Only the block that cleans receives the key.
- **Keep `NEXUS_ID_KEY` safe.** With another key every customer gets another code, and new files no longer join with the old ones: Nexus stops and says it. It is never written in the storage, in a log or in git.
- **Personal columns** (names, telephones, emails) stay in bronze and never go to silver. Nexus proposes which ones they are from their names; the person who creates the table confirms it.
- Only editors and owners see rows. In those of the quarantine, ids and personal columns are hidden: the number of the row is enough to find it in the file. Each time is written in the activity of the project.
- The assistant reads names, versions and counts, never rows nor what the code of a model prints. MLflow receives settings, KPIs and the model, never rows. A model that keeps the records it learned from is refused.

## In S3

The paths are the same, and the code writes files as on a computer: S3 Files shows each bucket as a folder. The server opens the four levels.

- **A fifth bucket, `<organization>-nexus-dev-trainings`, is not part of the medallion.** It has only the folder of each long training while it runs, with its saved progress. The server and the machine of the long trainings share it, and that machine sees no other bucket.
- **What is deleted by mistake** stays in S3 for 7 days, and 1 day in the fifth bucket.
- **`_manifest.json` is still written only if it is not there.** On a computer, a hard link does it. S3 Files has no hard links, so `lake.py` first makes a symbolic link with that name, which only one can do, and then puts the file in its place.
- To ask for the tables with Athena, the folders `version=` are declared by hand. A crawler would also read versions without a manifest.

## Not built yet

- Performance in gold; the files of MLflow inside `ml`.
- Uploading files larger than the limit of the API (`NEXUS_MAX_UPLOAD_MB`).
- Deleting a table, or one person from every level.
- Telling Airflow which tables each run read and wrote (Assets), and the daily check that compares the files with Nexus and MLflow.
