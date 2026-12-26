"""Proposing a change. These tools change nothing: the person has to press the button."""

from nexus_api.assistant import proposals
from nexus_api.assistant.tools import Work, tool


def _add(change: type[proposals.Change]) -> None:
    def propose(work: Work, asked: proposals.Change) -> dict:
        written = proposals.write_down(work.db, work.caller, work.chat_id, asked)
        shown = proposals.out(written)
        work.show({"type": "proposal", "proposal": shown})
        return {
            "waiting_for_the_person_to_confirm": shown["title"],
            "details": shown["lines"],
            "note": "Nothing has been done yet. The button is already in the chat.",
        }

    propose.__annotations__ = {"work": Work, "asked": change}
    tool(
        "orchestrator",
        f"{change.about} It only writes it down, and the person confirms it with a button. It is "
        "refused when someone else created the project or the thing.",
        f"Preparing: {change.button.lower()}",
        name=f"propose_{change.name}",
    )(propose)


for each in proposals.KINDS.values():
    _add(each)
