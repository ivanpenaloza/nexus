"""Chats and questions, with a scripted model instead of a real one."""

import json
import re
import threading
import time
from pathlib import Path

import pytest

from nexus_api import db
from nexus_api.assistant import agents, chats
from nexus_api.assistant import speech as speech_port
from nexus_api.assistant.memory import Memory
from nexus_api.assistant.model import ModelDown, ModelRefused, Reply
from nexus_api.assistant.tools import tools_of
from nexus_api.models import Account, AssistantDay
from nexus_api.routers import assistant as routes


def chat_of(person) -> int:
    """The person's only chat, made the first time."""
    found = person.get("/assistant/chats").json()
    return found[0]["id"] if found else person.post("/assistant/chats").json()["id"]


def ask(person, chat: int, text: str, path: str = "/", search: str = "") -> list[dict]:
    body = {"text": text, "path": path, "search": search}
    answer = person.post(f"/assistant/chats/{chat}/questions", json=body)
    assert answer.status_code == 200, answer.text
    assert answer.headers["content-type"].startswith("text/event-stream")
    return [
        json.loads(part.removeprefix("data: "))
        for part in answer.text.split("\n\n")
        if part.startswith("data: ")
    ]


def shown(person, chat: int) -> list[dict]:
    return person.get(f"/assistant/chats/{chat}").json()["messages"]


def said(events: list[dict]) -> str:
    return "".join(e["text"] for e in events if e["type"] == "said").strip()


# Without a model ----------------------------------------------------------------


def test_nexus_works_without_an_assistant(ada):
    state = ada.get("/assistant").json()
    assert (state["connected"], state["speech"], state["place"]) == (False, False, None)
    chat = chat_of(ada)
    answer = ada.post(f"/assistant/chats/{chat}/questions", json={"text": "hola"})
    assert answer.status_code == 503
    assert shown(ada, chat) == []


def test_only_someone_signed_in(client):
    for method, path in [("GET", ""), ("GET", "/chats"), ("POST", "/chats"), ("PUT", "/place")]:
        assert client.request(method, f"/api/assistant{path}").status_code == 401


# The symbol ----------------------------------------------------------------


def test_the_symbol_is_where_it_was_after_signing_in_again(client, ada, grace):
    assert ada.put("/assistant/place", json={"x": 0.12, "y": 0.87}).status_code == 200
    client.post("/api/accounts/log-out", headers={"Authorization": f"Bearer {ada.token}"})
    body = {"email": "ada@bank.com", "password": "correct horse"}
    ada.token = client.post("/api/accounts/log-in", json=body).json()["token"]
    assert ada.get("/assistant").json()["place"] == {"x": 0.12, "y": 0.87}
    assert grace.get("/assistant").json()["place"] is None


@pytest.mark.parametrize("place", [{"x": 1.2, "y": 0}, {"x": -0.1, "y": 0}, {"x": 0.5}])
def test_the_symbol_stays_inside_the_window(ada, place):
    assert ada.put("/assistant/place", json=place).status_code == 422


# Chats ----------------------------------------------------------------


def test_chats_are_private(ada, grace, model):
    chat = chat_of(ada)
    for method, path in [("GET", ""), ("DELETE", ""), ("PATCH", ""), ("POST", "/questions")]:
        body = {"title": "mine", "text": "hola"} if method in ("PATCH", "POST") else None
        answer = grace.request(method, f"/assistant/chats/{chat}{path}", json=body)
        assert answer.status_code == 404, method
    assert grace.get("/assistant/chats").json() == []


def test_the_eleventh_chat_asks_which_one_to_delete(ada):
    made = [ada.post("/assistant/chats").json()["id"] for _ in range(10)]
    eleventh = ada.post("/assistant/chats")
    assert eleventh.status_code == 409
    assert eleventh.json()["detail"]["error"] == "too-many-chats"
    assert ada.delete(f"/assistant/chats/{made[3]}").status_code == 204
    assert ada.post("/assistant/chats").status_code == 201
    assert len(ada.get("/assistant/chats").json()) == 10


def test_a_chat_is_named_after_its_first_question_and_can_be_renamed(ada, model):
    model.script = ["Hola.", "Sí."]
    chat = chat_of(ada)
    long = "compara las versiones de 2026 de card default y dime cuál es la mejor de todas"
    ask(ada, chat, long)
    title = ada.get("/assistant/chats").json()[0]["title"]
    assert title.startswith("compara las versiones") and title.endswith("…") and len(title) <= 61
    ada.patch(f"/assistant/chats/{chat}", json={"title": "Versiones"})
    ask(ada, chat, "¿seguro?")
    assert ada.get("/assistant/chats").json()[0]["title"] == "Versiones"


# Questions ----------------------------------------------------------------


def test_an_answer_arrives_in_pieces_and_is_kept(ada, model):
    model.script = ["KS es la mayor distancia."]
    chat = chat_of(ada)
    events = ask(ada, chat, "¿qué es KS?")
    assert events[0]["type"] == "asked"
    assert events[0]["question"]["text"] == "¿qué es KS?"
    assert len([e for e in events if e["type"] == "said"]) == 5
    assert events[-1]["type"] == "done"
    kept = shown(ada, chat)
    assert [m["who"] for m in kept] == ["person", "assistant"]
    assert kept[1]["text"] == said(events) == "KS es la mayor distancia."
    assert events[-1]["kept"] == kept[1]


def test_the_chat_is_remembered_and_the_screen_is_known(ada, model, evaluated):
    chat = chat_of(ada)
    model.script = ["Hola.", "Claro."]
    ask(ada, chat, "hola")
    ask(ada, chat, "¿cuál es mejor?", "/p/retail-risk/compare", "?ids=1,2")
    talk = model.talks[-1]
    assert [(one.who, one.text) for one in talk.before] == [
        ("person", "hola"),
        ("assistant", "Hola."),
    ]
    context = json.loads(model.talks[-1].heard[-1].split("\n")[1])
    assert context["person"] == "ada"
    assert context["on_their_screen"] == {
        "screen": "compare",
        "project": "retail-risk",
        "evaluations": [1, 2],
        "title": "Compare 2 evaluations",
    }


def test_the_project_is_known_before_anything_is_chosen(ada, model, evaluated):
    model.script = ["Hola."]
    ask(ada, chat_of(ada), "compare", "/p/retail-risk/compare")
    seen = json.loads(model.talks[-1].heard[-1].split("\n")[1])["on_their_screen"]
    assert (seen["screen"], seen["project"]) == ("compare", "retail-risk")


def test_the_screen_of_a_project_you_are_not_in_says_nothing(ada, grace, model, evaluated):
    model.script = ["Hola."]
    ask(grace, chat_of(grace), "¿qué es esto?", "/p/retail-risk/evaluations/1")
    assert "retail-risk" not in model.heard
    assert json.loads(model.talks[-1].heard[-1].split("\n")[1])["on_their_screen"] == {}


def test_the_instructions_never_change_so_they_can_be_kept_by_the_service(ada, grace, model):
    model.script = ["1", "2"]
    ask(ada, chat_of(ada), "hola")
    ask(grace, chat_of(grace), "hola", "/pipelines")
    first, second = model.talks
    assert first.instructions == second.instructions
    assert first.tools == second.tools


def test_a_question_that_got_no_answer_does_not_break_the_chat(ada, model):
    chat = chat_of(ada)
    model.script = [ModelDown("busy"), "Ya estoy."]
    events = ask(ada, chat, "uno")
    assert events[-1]["type"] == "problem"
    assert "not answering" in events[-1]["message"]
    ask(ada, chat, "dos")
    assert model.talks[-1].before == []
    assert [m["state"] for m in shown(ada, chat)] == ["done", "failed", "done", "done"]


@pytest.mark.parametrize(
    ("turn", "words"),
    [
        (ModelRefused("no access"), "does not accept Nexus"),
        (KeyError("a secret detail"), "Something went wrong in Nexus"),
    ],
)
def test_problems_are_told_in_plain_words(ada, model, turn, words):
    model.script = [turn]
    events = ask(ada, chat_of(ada), "hola")
    assert words in events[-1]["message"]
    assert "secret" not in json.dumps(events)


def test_declined_and_cut_answers_say_so(ada, model):
    model.script = [Reply("", "declined"), Reply("Son", "too_long")]
    chat = chat_of(ada)
    assert said(ask(ada, chat, "uno")) == "I cannot help with that."
    assert said(ask(ada, chat, "dos")).startswith("Son\n\nThe answer was too long")


def test_a_hundred_questions_a_day(ada, model, monkeypatch):
    monkeypatch.setenv("NEXUS_ASSISTANT_DAILY_QUESTIONS", "2")
    from nexus_api import config

    config.get_settings.cache_clear()
    model.script = ["1", "2"]
    chat = chat_of(ada)
    ask(ada, chat, "uno")
    ada.delete(f"/assistant/chats/{chat}")  # deleting chats does not give questions back
    chat = chat_of(ada)
    ask(ada, chat, "dos")
    assert ada.get("/assistant").json()["questions_left"] == 0
    third = ada.post(f"/assistant/chats/{chat}/questions", json={"text": "tres"})
    assert third.status_code == 429


def test_what_was_used_is_counted_and_not_what_was_said(ada, model):
    model.script = [[("projects", {})], "Ninguno."]
    ask(ada, chat_of(ada), "mis proyectos")
    with db.new_session() as session:
        day = session.query(AssistantDay).one()
    assert (day.questions, day.tokens_new, day.tokens_written) == (1, 11, 44)


@pytest.mark.parametrize("text", ["", "   ", "x" * 4001])
def test_a_question_has_a_size(ada, model, text):
    chat = chat_of(ada)
    answer = ada.post(f"/assistant/chats/{chat}/questions", json={"text": text})
    assert answer.status_code == 422


# While it answers ----------------------------------------------------------------


def job(model, person: str = "ada", text: str = "hola") -> agents.Job:
    with db.new_session() as session:
        caller = session.query(Account).filter_by(email=f"{person}@bank.com").one()
        chat = chats.create(session, caller)
        chats.ask(session, chat, caller, text)
        events: list[dict] = []
        made = agents.Job(model, caller.id, chat.id, text, Memory(), "/", "", events.append)
        made.events = events
        return made


def test_stopping_keeps_what_was_said(ada, model):
    work = job(model)

    def stop_in_the_middle(_told):
        return "uno dos tres cuatro"

    model.script = [stop_in_the_middle]
    plain = work.emit

    def emit(event):
        plain(event)
        if event["type"] == "said" and "dos" in event["text"]:
            work.stop.set()

    work.emit = emit
    work.run()
    kept = shown(ada, work.chat_id)[-1]
    assert (kept["text"], kept["state"]) == ("uno dos", "stopped")
    model.script = ["Sigo."]
    assert said(ask(ada, work.chat_id, "sigue")) == "Sigo."


def test_one_answer_at_a_time_in_a_chat(ada, model):
    work = job(model)
    answer = ada.post(f"/assistant/chats/{work.chat_id}/questions", json={"text": "otra"})
    assert answer.json()["detail"]["error"] == "still-answering"
    model.script = ["Hola."]
    work.run()
    model.script = ["Otra."]
    ask(ada, work.chat_id, "otra")


def test_a_chat_deleted_while_it_answers(ada, model):
    work = job(model)
    model.script = ["Hola."]
    ada.delete(f"/assistant/chats/{work.chat_id}")
    work.run()
    assert work.events[-1] == {"type": "done", "kept": None}


def test_it_does_not_use_tools_for_ever(ada, model, monkeypatch):
    monkeypatch.setattr(agents, "MOST_TURNS", 3)
    model.script = [[("projects", {})]] * 3 + ["Ya."]
    assert said(ask(ada, chat_of(ada), "hola")) == "Ya."
    assert "You cannot use more tools" in model.heard
    model.script = [[("projects", {})]] * 9
    events = ask(ada, chat_of(ada), "hola")
    assert "took too long" in events[-1]["message"]


def test_an_answer_has_a_limit_of_time(ada, model, monkeypatch):
    monkeypatch.setattr(agents, "MOST_SECONDS", -1)
    model.script = ["Hola."]
    assert "took too long" in ask(ada, chat_of(ada), "hola")[-1]["message"]


def test_a_sign_of_life_while_it_thinks(ada, model, monkeypatch):
    monkeypatch.setattr(routes, "QUIET_SECONDS", 0.05)
    model.script = [lambda _: time.sleep(0.3) or "Hola."]
    chat = chat_of(ada)
    text = ada.post(f"/assistant/chats/{chat}/questions", json={"text": "hola"}).text
    assert ": still working\n\n" in text


# The orchestrator and its specialists ---------------------------------------------------------


def test_specialists_work_at_the_same_time(ada, model, evaluated):
    both = threading.Barrier(2, timeout=10)

    def together(_told):
        both.wait()
        return [("read_project", {"project": "retail-risk"})]

    def also(_told):
        both.wait()
        return [("pipelines", {})]

    model.specialists = {"modelos": [together, "Hay uno."], "pipelines": [also, "Ninguno."]}
    tasks = [
        {"specialist": "models", "in_short": "Leer los modelos", "task": "lee los modelos"},
        {"specialist": "pipelines", "in_short": "Leer lo demás", "task": "lee los pipelines"},
    ]
    model.script = [[("ask_specialists", {"tasks": tasks})], "Resumen."]
    events = ask(ada, chat_of(ada), "revisa todo")
    assert said(events) == "Resumen."
    answers = json.loads(model.talks[0].heard[-2].text)
    assert [a["found"] for a in answers] == ["Hay uno.", "Ninguno."]
    steps = events[-1]["kept"]["steps"]
    assert [s["agent"] for s in steps][0] == "orchestrator"
    assert {s["agent"] for s in steps} == {"orchestrator", "models", "pipelines"}
    assert all(s["state"] == "done" for s in steps)
    assert ["Reading the project retail-risk"] in [s["did"] for s in steps]
    assert {t.effort for t in model.talks[1:]} == {"low"}


def test_a_specialist_knows_what_is_on_the_screen(ada, model, evaluated):
    """Without it, the real model looked for names that do not exist."""
    model.specialists = {"mira": ["Listo."]}
    tasks = [{"specialist": "training", "in_short": "Mirar", "task": "mira"}]
    model.script = [[("ask_specialists", {"tasks": tasks})], "ok"]
    ask(ada, chat_of(ada), "revisa", path="/p/retail-risk/models/card-default")
    told = model.talks[1].heard[-1]
    assert told.endswith("</context>\n\nmira")
    assert "card-default" in told


def test_a_specialist_only_has_its_own_tools(ada, model):
    model.specialists = {"mira": [[("propose_pause_pipeline", {}), ("projects", {})], "no"]}
    tasks = [{"specialist": "pipelines", "in_short": "Mirar", "task": "mira"}]
    model.script = [[("ask_specialists", {"tasks": tasks})], "ok"]
    ask(ada, chat_of(ada), "hola")
    assert [r.is_error for r in model.talks[1].heard if hasattr(r, "is_error")] == [True, True]


def test_when_one_specialist_fails_the_others_still_help(ada, model):
    model.specialists = {"uno": [ModelDown("busy")], "dos": ["Bien."]}
    tasks = [
        {"specialist": "models", "in_short": "Lo primero", "task": "uno"},
        {"specialist": "training", "in_short": "Lo segundo", "task": "dos"},
    ]
    model.script = [[("ask_specialists", {"tasks": tasks})], "Falta una parte."]
    events = ask(ada, chat_of(ada), "revisa")
    assert events[-1]["type"] == "done"
    assert sorted(s["state"] for s in events[-1]["kept"]["steps"]) == ["done", "done", "failed"]


def test_the_person_sees_what_was_asked_and_answered(ada, model, evaluated):
    facts = (
        "Listo.\n\n@@ La **versión 3** es la mejor. @@\n\nretail-risk, card-default, evaluation 7"
    )
    model.specialists = {"best_version": [[("read_project", {"project": "retail-risk"})], facts]}
    task = "Use best_version on retail-risk by ks"
    tasks = [{"specialist": "models", "in_short": "Buscar la mejor versión", "task": task}]
    model.script = [[("ask_specialists", {"tasks": tasks})], "La 3."]
    events = ask(ada, chat_of(ada), "¿cuál es la mejor?")
    own, step = events[-1]["kept"]["steps"]
    assert step["asked"] == "Buscar la mejor versión"
    assert step["answer"] == "La versión 3 es la mejor."
    assert step["did"] == ["Reading the project retail-risk"]
    assert (own["asked"], own["answer"]) == ("", "")
    assert "best_version" not in json.dumps([e for e in events if e["type"] == "agent"])
    # The orchestrator still gets everything, and the specialist knows in which language to write.
    assert json.loads(model.talks[0].heard[-2].text)[0]["found"] == facts.replace("@@", "")
    assert "Buscar la mejor versión" in "".join(map(str, model.talks[1].heard))


def test_a_specialist_is_told_the_language_of_the_person(ada, model):
    """The real one once answered in Spanish to a question in English."""
    model.specialists = {"look": ["@@ None. @@"]}
    tasks = [{"specialist": "pipelines", "in_short": "Look", "task": "look"}]
    model.script = [[("ask_specialists", {"tasks": tasks, "language": "English"})], "ok"]
    ask(ada, chat_of(ada), "is it ready?")
    assert '"write_to_the_person_in": "English"' in model.talks[1].heard[-1]


def test_a_task_without_words_for_the_person_is_written_again(ada, model):
    tasks = [{"specialist": "models", "task": "uno"}]
    model.script = [[("ask_specialists", {"tasks": tasks})], "ok"]
    ask(ada, chat_of(ada), "revisa")
    assert model.results[0].is_error
    assert "in_short" in model.results[0].text


def test_what_a_specialist_answers_is_short_for_the_person():
    assert agents._for_the_person("Hm.\n@@ One.\nTwo. @@ Three.") == "One. Two."
    assert agents._for_the_person("@@\n\nOne.\n\nTwo.") == "One."  # it forgot the second mark
    long = agents._for_the_person("@@ " + "word " * 200)
    assert len(long) <= agents.MOST_ANSWER + 1
    assert long.endswith("word…")


def test_an_introduction_is_never_shown_as_the_answer():
    """The real model wrote one instead of what it had found."""
    assert (
        agents._for_the_person("Here is a clear summary of the 4 pipelines.\n\nOne failed.") == ""
    )
    assert agents._for_the_person("") == ""


def test_the_chat_can_say_what_every_tool_did():
    """While it works it says "Reading…", and then "Read…": the portal has both words."""
    portal = Path(__file__).parents[2] / "portal/src/assistant/agents-in-words.ts"
    if not portal.exists():
        pytest.skip("the portal is not here")
    words = re.findall(r"(\w+ing): '", portal.read_text(encoding="utf-8"))
    tools = tools_of("orchestrator", *agents.SPECIALISTS)
    said = {re.match(r"\w+", t.doing)[0] for t in tools} | {"Giving", "Asking"}
    assert said <= set(words)


# Speech ----------------------------------------------------------------

SECOND = b"\0\0" * 16_000


def speak(client, token, pieces, end: bool = True) -> list[dict]:
    with client.websocket_connect("/api/assistant/speech") as socket:
        socket.send_text(json.dumps({"token": token}))
        got = [socket.receive_json()]
        if got[0]["type"] != "ready":
            return got
        for piece in pieces:
            socket.send_bytes(piece)
        if end:
            socket.send_text("end")
        while got[-1]["type"] not in ("done", "problem"):
            got.append(socket.receive_json())
        return got


def test_speech_is_written_while_it_is_said(client, ada, speech):
    got = speak(client, ada.token, [SECOND] * 3)
    assert [g.get("text") for g in got if g["type"] == "heard"] == [
        "compara",
        "compara las",
        "compara las versiones",
        "compara las versiones",
    ]
    assert [g["is_final"] for g in got if g["type"] == "heard"][-1] is True
    with db.new_session() as session:
        assert session.query(AssistantDay).one().speech_seconds == 3


def test_technical_terms_arrive_as_nexus_writes_them(client, ada, speech):
    speech.words = "enseña la curva rock".split()
    got = speak(client, ada.token, [SECOND] * 4)
    assert [g["text"] for g in got if g["type"] == "heard"][-1] == "enseña la curva ROC"


def test_speech_needs_a_session(client, ada, speech):
    assert speak(client, "not a token", [SECOND])[0]["message"] == "Log in to continue."
    assert speech.bytes == 0


def test_speech_has_a_limit(client, ada, speech, monkeypatch):
    monkeypatch.setattr(routes, "MOST_SPEECH_A_DAY", 2)
    speak(client, ada.token, [SECOND] * 5, end=False)
    assert speech.bytes == 2 * len(SECOND)
    assert "used the microphone a lot" in speak(client, ada.token, [SECOND])[0]["message"]


def test_speech_that_fails_or_is_not_there(client, ada, speech, monkeypatch):
    speech.is_down = True
    assert "go on writing" in speak(client, ada.token, [SECOND])[-1]["message"]
    monkeypatch.setattr(speech_port, "_connect", lambda: None)
    assert "not connected" in speak(client, ada.token, [])[-1]["message"]
