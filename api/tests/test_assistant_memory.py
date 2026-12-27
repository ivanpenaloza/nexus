"""What it remembers of a chat, and the questions it asks before it answers."""

import json

import pytest

from nexus_api import config, db
from nexus_api.assistant.model import ModelDown, Reply, ToolCall
from nexus_api.models import ChatMessage
from tests.test_assistant import ask, chat_of, said, shown

RISK = {"project": "retail-risk"}


def context(model) -> dict:
    """What the orchestrator got beside the last question."""
    return json.loads(model.talks[-1].heard[-1].split("\n")[1])


def earlier(model) -> dict:
    return context(model).get("earlier_in_this_chat", {})


@pytest.fixture
def remembers(monkeypatch):
    def change(number: int) -> None:
        monkeypatch.setenv("NEXUS_ASSISTANT_REMEMBERED_MESSAGES", str(number))
        config.get_settings.cache_clear()

    yield change
    monkeypatch.undo()
    config.get_settings.cache_clear()


# Memory ----------------------------------------------------------------


def test_the_number_of_messages_it_remembers_is_chosen(ada, model, remembers):
    remembers(4)
    assert ada.get("/assistant").json()["remembered_messages"] == 4
    chat = chat_of(ada)
    model.script = ["r1", "r2", "r3", "r4"]
    for text in ("q1", "q2", "q3"):
        ask(ada, chat, text)
        assert "older_messages_you_do_not_see" not in earlier(model)
    ask(ada, chat, "q4")
    assert [one.text for one in model.talks[-1].before] == ["q2", "r2", "q3", "r3"]
    assert earlier(model) == {"older_messages_you_do_not_see": 2}
    assert len(shown(ada, chat)) == 8  # the person still sees them all


@pytest.mark.parametrize(("number", "remembered"), [(0, []), (3, ["q2", "r2"])])
def test_it_never_starts_in_the_middle_of_an_exchange(ada, model, remembers, number, remembered):
    remembers(number)
    chat = chat_of(ada)
    model.script = ["r1", "r2", "r3"]
    for text in ("q1", "q2", "q3"):
        ask(ada, chat, text)
    assert [one.text for one in model.talks[-1].before] == remembered


def test_each_chat_has_its_own_memory(ada, model):
    model.script = ["r1", "r2"]
    ask(ada, chat_of(ada), "about pipelines")
    other = ada.post("/assistant/chats").json()["id"]
    ask(ada, other, "hello")
    assert model.talks[-1].before == [] and earlier(model) == {}


def test_it_knows_what_it_showed(ada, model, evaluated):
    chat = chat_of(ada)
    model.script = [
        [("best_version", RISK | {"kpi": "ks"})],
        "Version 3.",
        [("open_screen", RISK | {"screen": "evaluation", "evaluation": 5})],
        "Open.",
        "Version 2.",
    ]
    ask(ada, chat, "the best by KS?")
    ask(ada, chat, "open it")
    ask(ada, chat, "and the second one?")
    ranking, opened = earlier(model)["shown_oldest_first"]
    assert [row["version"] for row in ranking["best_first"]] == [
        "Card default v3",
        "Card default v2",
        "Card default v1",
    ]
    assert ranking["best_first"][1]["evaluation"] == 4
    assert opened == {"opened": "August 2026", "at": "/p/retail-risk/evaluations/5"}


def test_it_knows_whether_a_change_was_confirmed(ada, model, evaluated):
    chat = chat_of(ada)
    save = RISK | {"evaluations": [4, 5], "title": "Two and three"}
    model.script = [[("propose_save_comparison", save)], "Press it.", "1", "2"]
    events = ask(ada, chat, "save it")
    proposal = next(e["proposal"] for e in events if e["type"] == "proposal")
    ask(ada, chat, "is it saved?")
    assert earlier(model)["shown_oldest_first"][0]["state"] == "open"
    ada.post(f"/assistant/proposals/{proposal['id']}/confirm")
    ask(ada, chat, "and now?")
    assert earlier(model)["shown_oldest_first"][0]["state"] == "confirmed"


def test_try_again_is_understood_after_a_failure(ada, model):
    chat = chat_of(ada)
    model.script = [ModelDown("busy"), "Here it is."]
    ask(ada, chat, "compare 1 and 3 for customer C0001234")
    ask(ada, chat, "try again")
    assert earlier(model)["question_that_got_no_answer"] == "compare 1 and 3 for customer [hidden]"
    assert "C0001234" not in model.heard


def test_the_memory_is_only_for_the_orchestrator(ada, model, evaluated):
    chat = chat_of(ada)
    task = {"specialist": "models", "in_short": "Count them", "task": "Count them"}
    ask_models = [("ask_specialists", {"tasks": [task]})]
    model.script = [[("best_version", RISK | {"kpi": "ks"})], "Version 3.", ask_models, "Three."]
    model.specialists = {"Count": ["Three."]}
    ask(ada, chat, "the best by KS?")
    ask(ada, chat, "how many?")
    specialist = model.talks[-1]
    assert specialist.instructions.startswith("You are the specialist")
    assert "earlier_in_this_chat" not in "".join(map(str, specialist.heard))


# Asking back ----------------------------------------------------------------

WHICH = {"question": "The best by which KPI?", "options": ["By KS", "By AUC", "By KS"]}


def test_it_asks_and_waits_for_the_answer(ada, model, evaluated):
    chat = chat_of(ada)
    model.script = [[("evaluations", RISK)], [("ask_person", WHICH)]]
    events = ask(ada, chat, "which one is the best?")
    assert model.script == []  # the model is not asked again until the person answers
    assert said(events) == "The best by which KPI?"
    assert events[-1]["type"] == "done"
    kept = shown(ada, chat)[-1]
    assert (kept["text"], kept["state"]) == ("The best by which KPI?", "done")
    assert kept["cards"] == [{"kind": "choices", "options": ["By KS", "By AUC"]}]
    assert [step["state"] for step in kept["steps"]] == ["done"]

    model.script = ["Version 3."]
    ask(ada, chat, "By KS")
    assert [one.text for one in model.talks[-1].before] == [
        "which one is the best?",
        "The best by which KPI?",
    ]
    assert earlier(model)["shown_oldest_first"] == [{"offered_as_answers": ["By KS", "By AUC"]}]


def test_the_question_is_not_written_twice(ada, model):
    calls = [ToolCall("call-0", "ask_person", WHICH)]
    model.script = [Reply("There are two. By which KPI?", "tools", calls)]
    chat = chat_of(ada)
    assert said(ask(ada, chat, "the best?")) == "There are two. By which KPI?"
    assert shown(ada, chat)[-1]["cards"][0]["kind"] == "choices"
    model.script = [Reply("There are two.", "tools", calls)]
    assert said(ask(ada, chat, "the best?")) == "There are two.\n\nThe best by which KPI?"


def test_a_question_can_have_no_options(ada, model):
    model.script = [[("ask_person", {"question": "For which day?"})]]
    chat = chat_of(ada)
    assert said(ask(ada, chat, "run it")) == "For which day?"
    assert shown(ada, chat)[-1]["cards"] == []


def test_a_question_that_is_not_right_can_be_written_again(ada, model):
    wrong = {"question": "Which one?", "options": [str(n) for n in range(9)]}
    model.script = [[("ask_person", wrong)], [("ask_person", {"question": "Which one?"})]]
    assert said(ask(ada, chat_of(ada), "open it")) == "Which one?"
    assert model.results[0].is_error


def test_a_specialist_cannot_ask_the_person(ada, model):
    tasks = {"tasks": [{"specialist": "models", "in_short": "Look", "task": "Look"}]}
    model.script = [[("ask_specialists", tasks)], "Done."]
    model.specialists = {"Look": [[("ask_person", WHICH)], "No."]}
    assert said(ask(ada, chat_of(ada), "hello")) == "Done."


def test_old_chats_without_cards_are_read(ada, model):
    chat = chat_of(ada)
    with db.new_session() as session:
        session.add(ChatMessage(chat_id=chat, who="person", text="q"))
        session.add(ChatMessage(chat_id=chat, who="assistant", text="r", cards=[{"kind": "x"}]))
        session.commit()
    model.script = ["ok"]
    ask(ada, chat, "again")
    assert earlier(model) == {}


def test_it_remembers_which_evaluations_were_in_a_chart_over_time(ada, model, evaluated):
    chat = chat_of(ada)
    year = {"records_from": "2026-01-01", "records_to": "2026-12-31"}
    model.script = [[("compare_over_time", RISK | year)], "Five.", "Yes."]
    ask(ada, chat, "compare all of 2026")
    ask(ada, chat, "are those all?")
    (chart,) = earlier(model)["shown_oldest_first"]
    assert chart["chart_over_time"] == "5 evaluations of Card default"
    assert chart["evaluations"] == {
        "Card default v1": 2,
        "Card default v2": 2,
        "Card default v3": 1,
    }
    assert sorted(chart["ids"]) == [1, 2, 3, 4, 5]
