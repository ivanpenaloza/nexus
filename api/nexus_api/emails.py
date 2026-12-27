"""The emails that people log in with. Which domains are accepted is a setting of each place."""

import re

from nexus_api.config import get_settings

MOST_LETTERS = 254  # the longest address that mail accepts
# The people of the sample projects. ``.example`` never belongs to anyone, so it gets no mail.
SAMPLE_DOMAIN = "nexus.example"
ADDRESS = re.compile(r"[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+")


def tidy(email: str) -> str:
    """As it is kept: "Ada@Bank.com" and "ada@bank.com" are one person."""
    return email.strip().lower()


def domains() -> list[str]:
    listed = get_settings().email_domains.split(",")
    return [one.strip().lower().lstrip("@") for one in listed if one.strip()]


def is_sample(email: str) -> bool:
    return email.endswith(f"@{SAMPLE_DOMAIN}")


def problem(email: str) -> str | None:
    """Why this address cannot have an account, in words for the person; None if it can."""
    if not domains():
        return "This Nexus does not say yet which emails it accepts. Tell whoever looks after it."
    ends = " or ".join(f"@{domain}" for domain in domains())
    if len(email) > MOST_LETTERS or not ADDRESS.fullmatch(email):
        return f"Write a complete email that ends in {ends}."
    if email.rpartition("@")[2] not in domains() or is_sample(email):
        return f"Use an email that ends in {ends}."
    return None
