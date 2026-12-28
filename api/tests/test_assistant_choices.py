"""Where the model, the speech service and the limits of the assistant are chosen."""

import logging

import boto3
import pytest
from botocore.stub import Stubber

from nexus_api import config
from nexus_api.assistant import choices, model, speech
from nexus_api.assistant.choices import Choices, ChoicesDown, Kept
from nexus_api.assistant.parameter_store import ParameterStore

SONNET = "us.anthropic.claude-sonnet-4-6"
PATH = "/nexus-poc/assistant"


class FakeSource:
    name = "Test source"

    def __init__(self, **kept: str) -> None:
        self.kept, self.reads, self.is_down = kept, 0, False

    def read(self) -> dict[str, str]:
        self.reads += 1
        if self.is_down:
            raise ChoicesDown("nobody answers")
        return dict(self.kept)


def store(*answers, error: str = "") -> ParameterStore:
    client = boto3.client(
        "ssm", region_name="us-west-2", aws_access_key_id="x", aws_secret_access_key="x"
    )
    stub = Stubber(client)
    for number, kept in enumerate(answers):
        asked = {"Path": PATH} | ({"NextToken": str(number)} if number else {})
        more = {"NextToken": str(number + 1)} if number + 1 < len(answers) else {}
        named = [{"Name": f"{PATH}/{k}", "Type": "String", "Value": v} for k, v in kept.items()]
        stub.add_response("get_parameters_by_path", {"Parameters": named} | more, asked)
    if error:
        stub.add_client_error("get_parameters_by_path", error)
    stub.activate()
    return ParameterStore("us-west-2", f"{PATH}/", client)


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    for name in ("MODEL", "SECOND_MODEL", "DAILY_QUESTIONS", "PARAMETERS"):
        monkeypatch.delenv(f"NEXUS_ASSISTANT_{name}", raising=False)
    connect = choices._connect  # a test can put another in its place
    config.get_settings.cache_clear()
    connect.cache_clear()
    yield
    config.get_settings.cache_clear()
    connect.cache_clear()


# What every source does ---------------------------------------------------------------


@pytest.mark.parametrize(
    "source",
    [FakeSource(model=SONNET, speech="true"), store({"model": SONNET}, {"speech": "true"})],
    ids=["test", "parameter-store"],
)
def test_a_source_gives_every_choice_by_its_name(source):
    assert source.read() == {"model": SONNET, "speech": "true"}


@pytest.mark.parametrize("error", ["AccessDeniedException", "ThrottlingException"])
def test_parameter_store_that_does_not_answer(error):
    with pytest.raises(ChoicesDown):
        store(error=error).read()


def test_with_old_keys_the_symbol_stays_and_nexus_says_not_connected(
    ada, old_aws_keys, monkeypatch
):
    with pytest.raises(ChoicesDown, match="too old"):
        ParameterStore("us-west-2", PATH).read()
    monkeypatch.setenv("NEXUS_ASSISTANT_PARAMETERS", PATH)
    config.get_settings.cache_clear()
    choices._connect.cache_clear()
    answer = ada.get("/assistant")
    assert answer.status_code == 200, answer.text
    assert answer.json()["connected"] is False
    assert "place" in answer.json()


def test_the_keys_that_dev_sh_leaves_when_it_ends_are_no_keys(old_aws_keys, tmp_path):
    (tmp_path / "keys.json").write_text("{}\n")
    with pytest.raises(ChoicesDown):
        ParameterStore("us-west-2", PATH).read()


def test_an_empty_path_is_a_mistake_and_not_a_choice():
    with pytest.raises(ChoicesDown, match="nothing in /nexus-poc/assistant"):
        store({}).read()


# What Nexus understands ----------------------------------------------------------------


def test_the_choices_are_understood():
    kept = {
        "model": f" {SONNET} ",
        "second-model": "none",
        "daily-questions": "40",
        "remembered-messages": "12",
        "speech": "true",
        "speech-vocabulary": "nexus-es, nexus-en",
        "something-else": "1",
    }
    before = Choices(second_model="another")
    assert choices.understood(kept, before) == Choices(
        model=SONNET,
        second_model="",
        daily_questions=40,
        remembered_messages=12,
        speech=True,
        speech_vocabulary=("nexus-es", "nexus-en"),
    )


def test_one_written_wrongly_leaves_the_one_there_was(caplog):
    kept = {"model": SONNET, "daily-questions": "many", "speech": "maybe"}
    kept["remembered-messages"] = "5000"  # each one is paid for with every question
    found = choices.understood(kept, Choices(daily_questions=70, speech=True))
    assert found == Choices(model=SONNET, daily_questions=70, speech=True)
    assert "daily-questions" in caplog.text and "speech" in caplog.text


def test_a_change_is_noticed_without_starting_again(caplog):
    caplog.set_level(logging.INFO)
    source, time = FakeSource(model=SONNET), [0.0]
    kept = Kept(source, clock=lambda: time[0])
    assert [kept.get().model for _ in range(3)] == [SONNET] * 3
    assert source.reads == 1
    source.kept["model"] = "us.anthropic.claude-sonnet-5-6"
    time[0] = choices.SECONDS_KEPT - 1
    assert kept.get().model == SONNET
    time[0] = choices.SECONDS_KEPT
    assert kept.get().model == "us.anthropic.claude-sonnet-5-6"
    assert "changed" in caplog.text


def test_when_it_fails_the_last_choices_stay():
    source, time = FakeSource(model=SONNET), [0.0]
    kept = Kept(source, clock=lambda: time[0])
    kept.get()
    source.is_down = True
    time[0] = choices.SECONDS_KEPT
    assert kept.get().model == SONNET
    assert kept.get().model == SONNET
    assert source.reads == 2  # it does not ask again for every question
    source.is_down, source.kept["model"] = False, "another"
    time[0] += choices.SECONDS_TO_TRY_AGAIN
    assert kept.get().model == "another"


def test_when_it_never_answered_the_settings_are_used(monkeypatch):
    monkeypatch.setenv("NEXUS_ASSISTANT_MODEL", SONNET)
    config.get_settings.cache_clear()
    source = FakeSource()
    source.is_down = True
    assert Kept(source).get().model == SONNET


# What it changes ----------------------------------------------------------------


def test_without_a_place_they_are_the_settings():
    assert choices.get_choices() == Choices()
    assert model.get_model() is None
    assert speech.get_speech() is None


def test_the_model_and_the_speech_are_the_chosen_ones(monkeypatch):
    source = FakeSource(model=SONNET, speech="true", **{"speech-vocabulary": "nexus-es"})
    time = [0.0]
    kept = Kept(source, clock=lambda: time[0])
    monkeypatch.setattr(choices, "_connect", lambda: kept)
    first = model.get_model()
    assert first.model == SONNET
    assert model.get_model() is first  # the connection is kept
    assert speech.get_speech().request["vocabulary_names"] == "nexus-es"
    source.kept |= {"model": "another", "speech": "false"}
    time[0] = choices.SECONDS_KEPT
    assert model.get_model().model == "another"
    assert speech.get_speech() is None


def test_the_limit_of_questions_is_the_chosen_one(ada, monkeypatch):
    kept = Kept(FakeSource(**{"daily-questions": "7"}))
    monkeypatch.setattr(choices, "_connect", lambda: kept)
    assert ada.get("/assistant").json()["questions_a_day"] == 7
