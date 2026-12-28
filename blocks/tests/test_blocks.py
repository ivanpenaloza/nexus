import json
import subprocess
import sys

import pandas as pd
import pytest

from nexus_blocks import catalogue, files, templates
from nexus_blocks.definition import order, problems, run_pipeline, step_spec
from nexus_blocks.evaluate import score_shift
from nexus_blocks.step import WRONG, run_step

from .conftest import ABOUT, DAY

RUN = "organization-nexus-local-ml/runs/nexus-d000001/scheduled__2026-12-24"


def result(step, attempt=1):
    return files.read_json(f"{RUN}/{step}/try-{attempt}/result.json")


def test_the_catalogue_needs_no_machine_learning_library():
    heavy = "{'xgboost', 'mlflow', 'pandas', 'numpy', 'nexus_seed'}"
    code = (
        f"import sys, nexus_blocks as b; b.catalogue(); print(sorted({heavy} & set(sys.modules)))"
    )
    said = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert said.stdout.strip() == "[]"


def test_every_block_explains_itself_and_its_settings():
    for block in catalogue().values():
        assert block.about and "def " in block.code
        for field in block.fields():
            assert field["label"] != field["name"], f"{block.id}: {field['name']} has no title"
            json.dumps(field, default=str)


@pytest.mark.parametrize(
    "definition",
    [templates.scoring(3), templates.scoring(3, 2), templates.training()],
    ids=["one version", "two versions", "training"],
)
def test_the_templates_can_run(definition):
    assert problems(definition) == []


def test_scoring_ends_with_kpis_a_comparison_and_the_limits(run):
    ended = run(templates.scoring(3, 2))
    assert ended == dict.fromkeys(order(templates.scoring(3, 2)), 0)
    measured = result("evaluate")["metrics"]
    assert 0.6 < measured["auc"]["value"] < 0.95
    assert 0 <= measured["score_shift"]["value"] < 0.1
    report = files.read_json(result("evaluate")["outputs"]["report"]["key"])
    assert report["comparison"][0]["baseline"] == report["comparison"][0]["value"]
    rules = {rule["name"] for rule in result("check_limits")["rules"]}
    assert {"no_state", "complete_rows", "auc", "ks", "score_shift"} <= rules


def test_the_same_day_gives_the_same_numbers(run):
    run(templates.scoring(3))
    first = result("evaluate")["metrics"]
    run(templates.scoring(3))
    assert result("evaluate")["metrics"] == first


def test_a_file_with_gaps_stops_the_run_and_says_why(run):
    ended = run(templates.scoring(3, extract={"gaps_on": [DAY.isoformat()]}))
    assert ended == {"extract": WRONG}
    problem = result("extract")["error"]
    assert problem["setting"] == "max_no_state" and problem["share"] > problem["limit"]
    assert sum(part["rows"] for part in problem["parts"]) == round(
        problem["share"] * problem["rows"]
    )
    lines = (files.root() / RUN / "extract/try-1/log.jsonl").read_text().splitlines()
    assert json.loads(lines[0])["text"].startswith("Started Extract")
    assert any(json.loads(line)["level"] == "ERROR" for line in lines)


def test_a_setting_that_does_not_exist_is_refused(run):
    definition = templates.scoring(3)
    definition["steps"][0]["config"]["rowz"] = 3
    assert "rowz" in problems(definition)[0]["message"]
    assert run(definition) == {"extract": WRONG}


def test_wrong_connections_are_named():
    definition = templates.scoring(3, 2)
    definition["connections"] = [
        c for c in definition["connections"] if c["to"] != "features.records"
    ]
    assert problems(definition) == [
        {"step": "features", "message": "Nothing is connected to 'records'."}
    ]
    circle = templates.scoring(3)
    circle["connections"].append({"from": "features.features", "to": "features.known"})
    assert problems(circle)


def test_a_block_whose_input_is_gone_says_so(storage, models):
    definition = templates.scoring(3)
    spec = step_spec(definition, "features", pipeline=ABOUT, models=models)
    run = {"dag_id": "nexus-d000001", "run_id": "scheduled__2026-12-24", "as_of": "2026-12-24"}
    assert run_step({**spec, "run": {**run, "attempt": 1}}) == WRONG
    assert "left no file" in result("features")["error"]["message"]


def test_any_kind_of_model_can_repeat_an_evaluation(storage, run):
    pd.DataFrame({"said": [1.0, 2, 3, 4] * 20, "was": [1.1, 2.2, 2.9, 4.2] * 20}).to_csv(
        storage / "file.csv", index=False
    )
    definition = templates.repeat_evaluation(
        file="file.csv",
        filename="cash.csv",
        columns={"prediction": "said", "target": "was"},
        options={},
        segments=[],
        checks=[],
    )
    assert problems(definition) == []
    assert set(run(definition, kind="regression").values()) == {0}
    assert result("evaluate")["evaluation"]["columns"] == {"prediction": "said", "target": "was"}


def test_a_file_outside_the_storage_is_never_read(storage, run):
    definition = templates.repeat_evaluation(
        file="../../etc/passwd", filename="x", columns={}, options={}, segments=[], checks=[]
    )
    assert run(definition) == {"extract": WRONG}


def test_training_makes_a_version_and_an_evaluation(storage, monkeypatch):
    import mlflow

    monkeypatch.setenv("MLFLOW_ALLOW_FILE_STORE", "true")
    mlflow.set_tracking_uri(f"sqlite:///{storage}/mlflow.db")
    mlflow.set_registry_uri(f"sqlite:///{storage}/mlflow.db")
    monkeypatch.chdir(storage)
    ended = run_pipeline(
        templates.training(learning={"customers": 2000}),
        pipeline=ABOUT,
        models={},
        dag_id="nexus-d000001",
        run_id="scheduled__2026-12-24",
        as_of=DAY,
    )
    assert set(ended.values()) == {0}, result("train")["error"]
    made = result("train")["outputs"]["model"]
    assert made["version"] == 1
    kept = mlflow.MlflowClient().get_run(made["run_id"])
    assert kept.data.tags["nexus.pipeline_run"] == "scheduled__2026-12-24"
    assert kept.data.params["max_depth"] == "4"
    days = result("evaluate")["evaluation"]["days"]
    learned_until = files.read_json(f"{RUN}/extract/result.json")
    records = pd.read_parquet(files.root() / learned_until["outputs"]["records"]["key"])
    assert records["scored_on"].max() < days[0], "it is measured on customers it never saw"


def test_the_score_shift_is_zero_for_the_same_scores_and_large_for_others():
    scores = pd.Series(range(1000)) / 1000
    assert score_shift(scores, scores) == pytest.approx(0, abs=1e-9)
    assert score_shift(scores, scores * 0.5) > 0.25
