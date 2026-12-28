"""What only Kubernetes can do wrong: not answering, losing a machine, running things twice.

What every place must do is in ``test_jobs_contract.py``; a real cluster, in
``scripts/tests/kubernetes.sh``.
"""

import errno
import io
import os
import re
import shutil
import time
from dataclasses import replace
from pathlib import Path

import pytest
import yaml

from nexus_api.config import Settings, get_settings
from nexus_api.making import jobs
from nexus_api.making.folder_jobs import FolderJobs
from nexus_api.making.kubernetes_jobs import MEMORY, SIZES, connect
from tests.test_jobs_contract import CODE, SLOW, TRAIN, InKubernetes, job, table, until, wait

REPOSITORY = Path(__file__).parents[2]
SLOWLY = CODE | {"training/own.py": SLOW}
# Goes on until the test says so.
WAITS = TRAIN.replace(
    "    return Model()",
    """
    import os, time
    while not os.path.exists(settings["gate"]):
        time.sleep(0.02)
    return Model()""",
)


@pytest.fixture
def place(tmp_path):
    made = InKubernetes(tmp_path)
    yield made
    made.close()


def long(id="one", files=SLOWLY, **more):
    return job(id, files=files, place="long", most_hours=168, **more)


def names(place) -> list[str]:
    """The jobs that Kubernetes has."""
    return [one.job for one in place.fake.pods.values()]


# What is asked of Kubernetes ---------------------------------------------------------------


def test_a_pod_has_the_limits_of_the_container_and_sees_only_its_folder(place):
    place.runner.start(job("train-1"))
    [asked] = place.fake.created
    pod = asked["spec"]["template"]["spec"]
    [box] = pod["containers"]
    here = yaml.safe_load((REPOSITORY / "docker-compose.yml").read_text())["services"]["runner"]
    limits = box["securityContext"]
    assert limits["capabilities"] == {"drop": here["cap_drop"], "add": here["cap_add"]}
    assert limits["readOnlyRootFilesystem"] is here["read_only"] is True
    assert here["security_opt"] == ["no-new-privileges:true"]
    assert limits["allowPrivilegeEscalation"] is False
    assert limits["seccompProfile"] == {"type": "RuntimeDefault"}
    assert "env" not in box and "envFrom" not in box and "environment" not in here
    assert pod["automountServiceAccountToken"] is pod["enableServiceLinks"] is False
    assert pod["serviceAccountName"] == "runner"
    assert not {"hostNetwork", "hostPID", "hostIPC", "hostUsers"} & set(pod)
    assert box["volumeMounts"][0] == {
        "name": "jobs",
        "mountPath": "/jobs/train-1",
        "subPath": "train-1",
    }
    kinds = [set(volume) - {"name"} for volume in pod["volumes"]]
    assert kinds == [{"persistentVolumeClaim"}, {"emptyDir"}, {"emptyDir"}]
    assert box["imagePullPolicy"] == "IfNotPresent"
    assert asked["spec"]["backoffLimit"] == 0 and pod["restartPolicy"] == "Never"


def test_each_job_goes_to_the_machines_of_its_group(place, tmp_path):
    place.runner.start(job("a"))
    place.runner.start(long("b"))
    model = tmp_path / "model.pkl"
    model.write_bytes(b"x")
    place.runner.start(job("c", kind="score", tables={"records": table}, model=model))
    pods = [one["spec"]["template"]["spec"] for one in place.fake.created]
    assert [pod["nodeSelector"] for pod in pods] == [
        {"nexus/trainings": "yes"},
        {"nexus/long": "yes"},
        {"nexus/trainings": "yes"},
    ]
    claims = [pod["volumes"][0]["persistentVolumeClaim"]["claimName"] for pod in pods]
    assert claims == ["jobs", "long-jobs", "jobs"]
    asked = [pod["containers"][0]["resources"]["requests"] for pod in pods]
    assert [(one["cpu"], one["memory"]) for one in asked] == [
        ("1", "3Gi"),
        ("700m", "2500Mi"),
        ("250m", "1Gi"),
    ]
    assert [pod.get("priorityClassName") for pod in pods] == [None, None, "nexus-score"]
    # A machine that nobody hears keeps its Pods for ever: there is no "tolerationSeconds".
    away = [one for one in pods[1]["tolerations"] if one["effect"] == "NoExecute"]
    assert len(away) == 2 and not any("tolerationSeconds" in one for one in away)
    group = {"key": "nexus/group", "operator": "Equal", "value": "long", "effect": "NoSchedule"}
    assert group in pods[1]["tolerations"]


def test_the_names_are_always_good_and_new_each_time(place):
    for id in ("train-" + "f" * 32, "a" * 200, "a" * 39 + "-b", "0"):
        place.runner.start(job(id))
        name = place.fake.created[-1]["metadata"]["name"]
        assert re.fullmatch(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?", name) and len(name) <= 52
        assert place.runner.progress(id).state == "waiting"
    all_ = [one["metadata"]["name"] for one in place.fake.created]
    assert len(set(all_)) == len(all_) == 4


def test_the_sizes_are_a_setting(tmp_path):
    settings = Settings(
        jobs_folder=str(tmp_path), runner_image="x", job_sizes={"long": {"cpu": "3"}}
    )
    assert connect(settings).sizes["long"] == replace(SIZES["long"], cpu="3")
    assert connect(settings).sizes["train"] == SIZES["train"]
    for wrong in ({"large": {}}, {"long": {"gpu": "1"}}):
        with pytest.raises(ValueError, match="NEXUS_JOB_SIZES"):
            connect(settings.model_copy(update={"job_sizes": wrong}))


def test_the_settings_choose_the_place(tmp_path, monkeypatch):
    for name in ("JOBS_PLACE", "RUNNER_IMAGE", "KUBERNETES_CONFIG", "LONG_JOBS_FOLDER"):
        monkeypatch.delenv(f"NEXUS_{name}", raising=False)  # of whoever runs the tests

    def chosen(**settings):
        for name, value in settings.items():
            monkeypatch.setenv(f"NEXUS_{name.upper()}", str(value))
        get_settings.cache_clear()
        jobs._connect.cache_clear()
        return jobs.get_runner()

    try:
        assert isinstance(chosen(jobs_folder=tmp_path), FolderJobs)
        assert not jobs.get_runner().has_long()
        with pytest.raises(ValueError, match="NEXUS_RUNNER_IMAGE"):
            chosen(jobs_place="kubernetes")
        there = chosen(runner_image="nexus-runner:1", kubernetes_config=tmp_path / "nothing")
        assert not there.has_long()
        assert not chosen(long_jobs_folder=tmp_path).has_long()  # the same folder is not another
        there = chosen(long_jobs_folder=tmp_path / "long")
        assert there.has_long()
        # Nexus can start before the cluster: there is no file to reach it yet.
        assert there.libraries() is None and there.progress("one") is None
        assert there.ended() == []
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
        jobs._connect.cache_clear()


# When it does not answer ---------------------------------------------------------------


def test_nothing_changes_while_kubernetes_does_not_answer(place, tmp_path):
    runner, gate = place.runner, tmp_path / "gate"
    place.on()
    until(runner.libraries)
    files = CODE | {"training/own.py": WAITS}
    runner.start(job(files=files, settings={"turns": 3, "gate": str(gate)}))
    wait(place, "one", ["running"])
    place.fake.is_down = True
    until(lambda: runner.libraries() is None)
    runner.start(job("two"))  # it is asked when it answers
    for _ in range(20):
        assert runner.progress("one").state == "running"
        assert runner.progress("two").state == "waiting"
        time.sleep(0.02)
    gate.touch()
    assert wait(place, "one").state == "finished"  # the folder says it
    assert runner.ended() == ["one"]
    place.fake.is_down = False
    assert until(runner.libraries)
    assert wait(place, "two").state == "finished"
    until(lambda: runner.ended() and "one" not in names(place))


def test_what_was_forgotten_while_it_did_not_answer_goes_away_later(place):
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    place.fake.is_down = True
    place.runner.forget("one")
    assert place.runner.progress("one") is None
    place.fake.is_down = False
    time.sleep(place.times.quiet * 2)
    until(lambda: place.runner.libraries() and "one" not in names(place))


def test_another_api_goes_on_with_what_the_last_one_left(place):
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    place.runner = place.another_api()
    assert place.runner.progress("one").state == "running"
    place.runner.start(job(files=SLOWLY))
    assert len([one for one in place.fake.created if one["metadata"]["name"][:4] == "one-"]) == 1
    # One that ended between: the folder was made, and nobody told Kubernetes.
    place.runner.folders["short"].start(job("two"))
    place.runner = place.another_api()
    place.runner.stop("one")
    assert wait(place, "two").state == "finished"


def test_the_shared_folder_can_be_away_for_a_while(place, tmp_path):
    """Nexus sees an empty folder where the shared one was. The Pod still has it."""
    place.on()
    place.runner.start(long())
    wait(place, "one", ["running"])
    nothing = FolderJobs(tmp_path / "nothing")
    nothing.root.mkdir()
    later = place.another_api()
    shared = later.folders["long"]
    for runner in (place.runner, later):
        runner.folders["long"] = nothing
        for _ in range(10):
            assert runner.progress("one").state == "running"
            time.sleep(0.02)
        runner.folders["long"] = shared
    place.runner.stop("one")
    assert wait(place, "one").state == "stopped"


def remembered_as_missing(monkeypatch, *paths: Path) -> None:
    """As a folder of the network: a file that another machine wrote is not there until somebody
    opens its folder."""
    hidden = {str(path) for path in paths}

    def looking(real):
        def look(path, *args, **more):
            if isinstance(path, str | Path) and str(path) in hidden:
                raise FileNotFoundError(errno.ENOENT, "it is missing", str(path))
            return real(path, *args, **more)

        return look

    def opened(folder, real=os.scandir):
        hidden.difference_update({one for one in hidden if str(Path(one).parent) == str(folder)})
        return real(folder)

    monkeypatch.setattr(os, "stat", looking(os.stat))
    monkeypatch.setattr(io, "open", looking(io.open))
    monkeypatch.setattr(os, "scandir", opened)


def test_what_the_other_machine_has_just_written_is_not_taken_as_missing(place, monkeypatch):
    """It would be a lost training, and it would be done again after days."""
    place.on()
    place.runner.start(long(files=CODE))
    out = place.fake.folders["long-jobs"] / "one/out"
    until(lambda: all(one.phase == "Succeeded" for one in place.fake.pods.values()))
    late = place.another_api()
    late.times = replace(place.times, long_end=0)  # it decides at the first look
    model = next(out.glob("model.*"))
    with monkeypatch.context() as patch:
        remembered_as_missing(patch, out / "end.json", out / "started", model)
        assert not (out / "end.json").exists() and not model.is_file()
        ended = late.progress("one")
        assert (ended.state, ended.was_lost) == ("finished", False)
    with monkeypatch.context() as patch:
        remembered_as_missing(patch, model)
        assert late.left("one") == model


# When a machine goes away ---------------------------------------------------------------


@pytest.mark.parametrize("reason", ["Evicted", "Error"])
def test_a_pod_that_was_taken_away_is_a_lost_job(place, reason):
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    place.fake.cut(reason)
    ended = wait(place, "one")
    assert ended.was_lost and "The code" not in ended.problem
    assert "one" not in names(place)


def test_a_job_whose_machine_was_deleted_is_lost(place):
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    [name] = [name for name, one in place.fake.pods.items() if one.job == "one"]
    place.fake.delete_namespaced_job(
        name, "nexus-jobs", propagation_policy="Background", grace_period_seconds=0
    )
    assert wait(place, "one").was_lost


def test_code_that_uses_all_the_memory_is_not_a_lost_job(place):
    """Kubernetes ends the supervisor with it. Asking again would only fail again, after hours."""
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    place.fake.cut("OOMKilled")
    ended = wait(place, "one")
    assert (ended.state, ended.problem, ended.was_lost) == ("failed", MEMORY, False)


def test_a_long_job_that_ended_while_the_server_was_off_is_taken_though_its_machine_is_off(
    place, tmp_path
):
    gate = tmp_path / "gate"
    place.on()
    files = CODE | {"training/own.py": WAITS}
    place.runner.start(long(files=files, settings={"turns": 1, "gate": str(gate)}))
    wait(place, "one", ["running"])
    # The server turns off, the job ends, and its machine turns off before the server is back.
    place.fake.is_away = {"long"}
    gate.touch()
    until((place.fake.folders["long-jobs"] / "one/out/end.json").exists)
    place.runner = place.another_api()
    ended = place.runner.progress("one")
    assert ended.state == "finished" and place.runner.left("one").name.startswith("model.")
    assert "one" not in names(place)


def test_a_machine_that_is_away_is_waited_for_and_then_the_job_goes_on_in_another(place):
    place.on()
    place.runner.start(long())
    wait(place, "one", ["running"])
    began = time.monotonic()
    place.fake.is_away = {"long"}
    time.sleep(place.times.away / 4)
    assert place.runner.progress("one").state == "running"
    place.fake.is_away = set()  # it came back in time
    time.sleep(place.times.away * 1.5)
    assert place.runner.progress("one").state == "running"
    place.fake.is_away = {"long"}
    assert wait(place, "one").was_lost and time.monotonic() - began > place.times.away
    place.fake.is_on["long"], place.fake.is_away = False, set()
    place.runner.again("one")
    assert place.runner.progress("one").state == "waiting"
    place.on()
    wait(place, "one", ["running"])


# Waiting, stopping and forgetting ---------------------------------------------------------


def test_a_long_job_waits_for_its_machine_and_the_next_one_for_its_turn(place):
    place.fake.is_on["trainings"] = True
    place.runner.start(long())
    until(lambda: place.runner.progress("one").waits_for == "machine")
    place.on()
    wait(place, "one", ["running"])
    assert place.runner.progress("one").waits_for is None
    place.runner.start(long("two"))
    until(lambda: place.runner.progress("two").waits_for == "turn")
    place.runner.start(job("short"))  # it has its own machines
    assert wait(place, "short").state == "finished"


def test_one_that_nobody_runs_yet_is_stopped_at_once(place):
    for one in (job("a"), long("b")):
        place.runner.start(one)
        place.runner.stop(one.id)
        assert place.runner.progress(one.id).state == "stopped"
    assert place.fake.pods == {} and sorted(place.runner.ended()) == ["a", "b"]


def test_stopping_reaches_a_job_whose_pod_died(place):
    """Nobody asks for its progress any more: the training is already stopped in the database."""
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    place.fake.is_on["trainings"] = False
    place.fake.cut()
    place.runner.folders["short"].stop("one")
    until(lambda: place.runner.ended() == ["one"])
    ended = place.runner.progress("one")
    assert (ended.state, ended.was_lost) == ("stopped", False)


def test_forgetting_a_job_that_runs_ends_it(place):
    place.on()
    place.runner.start(job(files=SLOWLY))
    wait(place, "one", ["running"])
    [process] = [one.process for one in place.fake.pods.values() if one.job == "one"]
    place.runner.forget("one")
    assert process.poll() is not None and place.runner.progress("one") is None
    # The same name can be asked again, as the scores that were lost do.
    place.runner.start(job())
    assert wait(place, "one").state == "finished"


def test_without_a_shared_folder_there_are_no_long_jobs(place):
    del place.runner.folders["long"]
    assert not place.runner.has_long()
    with pytest.raises(ValueError, match="no place for long"):
        place.runner.start(long())


# What it costs ---------------------------------------------------------------


def test_the_shared_folder_is_not_read_each_time_that_somebody_looks(place, monkeypatch):
    place.on()
    place.runner.start(long())
    wait(place, "one", ["running"])
    place.runner.times = replace(place.times, long_folder=60)
    place.runner.progress("one")
    place.runner.ended()
    read = []
    shared = place.runner.folders["long"]
    for name in ("progress", "about", "is_stopping", "ended", "stopping", "has"):
        real = getattr(shared, name)
        monkeypatch.setattr(shared, name, lambda *a, n=name, r=real: (read.append(n), r(*a))[1])
    time.sleep(place.times.long_folder * 2)
    for _ in range(50):
        assert place.runner.progress("one").state == "running"
        place.runner.ended()
    assert len(read) <= 5, read
    monkeypatch.undo()
    place.runner.stop("one")  # what a person does is seen at once
    place.runner.times = place.times
    place.runner._reads.clear()
    assert wait(place, "one").state == "stopped"


def test_kubernetes_is_not_asked_for_each_job(place):
    place.runner.times = replace(place.times, look=60)
    for n in range(5):
        place.runner.start(job(f"job-{n}"))
    place.runner.progress("job-0")
    before = place.fake.calls
    for _ in range(20):
        for n in range(5):
            place.runner.progress(f"job-{n}")
    assert place.fake.calls == before


def test_the_libraries_are_written_once_for_each_image(place):
    assert place.runner.libraries() is None
    place.on()
    found = until(place.runner.libraries)
    assert found[0].startswith("Python ")
    made = len(place.fake.created)
    assert place.another_api().libraries() == found and len(place.fake.created) == made
    new = place.another_api()
    new.image = "nexus-runner:2"
    until(new.libraries)
    assert len(place.fake.created) == made + 1
    shutil.rmtree(place.fake.folders["jobs"])  # it is asked again if somebody deletes it
    place.fake.folders["jobs"].mkdir()
    assert until(place.another_api().libraries) == found
