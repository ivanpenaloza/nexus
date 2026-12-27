"""What never leaves Nexus for the AI.

Tools give the model totals and names, never records of customers. This is the last filter, for
sentences that people or programs wrote and that could carry the number of a customer: notes,
the reason of a failure, and also what the person writes in the chat.
"""

import re

HIDDEN = "[hidden]"
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
# Words with four digits or more, such as C0001234 or 5512345678. Dates and 24,000 are kept.
NUMBERED = re.compile(r"\b(?=(?:[A-Za-z_]*\d){4,})[A-Za-z_\d]{5,}\b")
QUOTED = re.compile(r"'[^']*'|\"[^\"]*\"|«[^»]*»|“[^”]*”")
MOST_LETTERS = 600


def hide(text: str) -> str:
    """The same text without what could point at one customer."""
    return NUMBERED.sub(HIDDEN, EMAIL.sub(HIDDEN, text))


def people(text: str) -> str:
    """The same text with the name of each person instead of their email. Everything that is read
    for the AI goes through here (``tools.as_text``), so no address of anyone leaves Nexus."""
    return EMAIL.sub(lambda email: email[0].partition("@")[0], text)


def clean(text: str | None) -> str | None:
    """A sentence from the database, short and with nothing of one customer."""
    return hide(text)[:MOST_LETTERS] if text else text


def clean_problem(text: str | None) -> str | None:
    """Why something failed. Programs quote the value they choked on, so quotes go too."""
    return clean(QUOTED.sub(HIDDEN, text)) if text else text
