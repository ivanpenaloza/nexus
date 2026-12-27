"""A service that sends mail, without sending anything."""

from nexus_api.mail import Letter, MailDown, MailRefused


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[Letter] = []
        self.refuses: set[str] = set()
        self.is_down = False

    def send(self, letter: Letter) -> None:
        if self.is_down:
            raise MailDown("down")
        if letter.to in self.refuses:
            raise MailRefused("refused")
        self.sent.append(letter)
