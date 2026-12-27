"""Sending mail. Nexus only knows this port; the service behind it is an adapter.

To use another service, write a class with the methods of ``Mailer``, choose it in ``_connect``
and add it to ``tests/test_mail_contract.py``.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Protocol

from fastapi import Depends

from nexus_api.config import get_settings


@dataclass(frozen=True)
class Letter:
    to: str
    subject: str
    text: str


class MailProblem(Exception):
    """It was not sent."""


class MailRefused(MailProblem):
    """The service does not send to this address. Trying again does not help."""


class MailDown(MailProblem):
    """The service did not answer, or does not accept Nexus now."""


class Mailer(Protocol):
    def send(self, letter: Letter) -> None:
        """Hand it to the service, or raise a ``MailProblem``."""


@lru_cache(maxsize=2)  # one connection, kept while the choice is the same
def _open(region: str, profile: str, sender: str) -> Mailer:
    from nexus_api.ses import SesMailer, client_for

    return SesMailer(client_for(region, profile), sender)


def _connect() -> Mailer | None:
    chosen = get_settings()
    if not chosen.mail_from:
        return None
    return _open(chosen.mail_region, chosen.mail_profile, chosen.mail_from)


def get_mailer() -> Mailer | None:
    """The service of this installation; None when it has none."""
    return _connect()


Mail = Annotated[Mailer | None, Depends(get_mailer)]
