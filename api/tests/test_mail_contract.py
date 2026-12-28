"""What every service that sends mail must do. A new adapter joins ``SERVICES`` and passes."""

import boto3
import pytest
from botocore.exceptions import EndpointConnectionError
from botocore.stub import Stubber

from nexus_api import config, mail
from nexus_api.mail import Letter, MailDown, MailRefused
from nexus_api.ses import SesMailer, client_for
from tests.fake_mail import FakeMailer

LETTER = Letter("ada@bank.com", "Your code", "It is 123456. ¡Hola!")


class Fake:
    def __init__(self):
        self.mailer = FakeMailer()

    def refuse(self):
        self.mailer.refuses.add(LETTER.to)

    def go_down(self):
        self.mailer.is_down = True

    def works(self):
        pass

    def sent(self):
        return self.mailer.sent


class Ses:
    """The real adapter, with the answers of SES written by hand and checked against its API."""

    def __init__(self):
        client = boto3.client(
            "sesv2", region_name="us-west-2", aws_access_key_id="x", aws_secret_access_key="x"
        )
        self.stub = Stubber(client)
        self.stub.activate()
        self.mailer = SesMailer(client, "nexus@bank.com")

    def works(self):
        said = {
            "Subject": {"Data": LETTER.subject, "Charset": "UTF-8"},
            "Body": {"Text": {"Data": LETTER.text, "Charset": "UTF-8"}},
        }
        asked = {
            "FromEmailAddress": "nexus@bank.com",
            "Destination": {"ToAddresses": [LETTER.to]},
            "Content": {"Simple": said},
        }
        self.stub.add_response("send_email", {"MessageId": "1"}, asked)

    def refuse(self):
        self.stub.add_client_error("send_email", "MessageRejected", "Email address not verified")

    def go_down(self):
        self.stub.add_client_error("send_email", "TooManyRequestsException", "slow down")

    def sent(self):
        self.stub.assert_no_pending_responses()
        return [LETTER]


SERVICES = [Fake, Ses]


@pytest.fixture(params=SERVICES, ids=lambda service: service.__name__)
def service(request):
    return request.param()


def test_a_letter_is_handed_over_as_it_is(service):
    service.works()
    assert service.mailer.send(LETTER) is None
    assert service.sent() == [LETTER]


def test_an_address_it_does_not_send_to_is_told_apart(service):
    service.refuse()
    with pytest.raises(MailRefused):
        service.mailer.send(LETTER)


def test_a_service_that_cannot_send_now_is_told_apart(service):
    service.go_down()
    with pytest.raises(MailDown):
        service.mailer.send(LETTER)


@pytest.mark.parametrize("code", ["AccessDeniedException", "ExpiredTokenException"])
def test_ses_without_permission_is_a_service_that_is_down(code):
    ses = Ses()
    ses.stub.add_client_error("send_email", code, "no")
    with pytest.raises(MailDown):
        ses.mailer.send(LETTER)


def test_no_network_is_a_service_that_is_down_and_the_address_is_not_logged(caplog):
    class Unplugged:
        def send_email(self, **_):
            raise EndpointConnectionError(endpoint_url="https://email.example")

    with pytest.raises(MailDown):
        SesMailer(Unplugged(), "nexus@bank.com").send(LETTER)
    ses = Ses()
    ses.stub.add_client_error("send_email", "MessageRejected", f"{LETTER.to} is not verified")
    with pytest.raises(MailRefused):
        ses.mailer.send(LETTER)
    assert "MessageRejected" in caplog.text
    assert LETTER.to not in caplog.text


def test_without_a_sender_there_is_no_mail(monkeypatch):
    monkeypatch.setenv("NEXUS_MAIL_FROM", "")
    config.get_settings.cache_clear()
    assert mail.get_mailer() is None
    monkeypatch.setenv("NEXUS_MAIL_FROM", "nexus@bank.com")
    config.get_settings.cache_clear()
    assert isinstance(mail.get_mailer(), SesMailer)
    config.get_settings.cache_clear()
    mail._open.cache_clear()


def test_with_old_keys_the_service_is_down(old_aws_keys):
    with pytest.raises(MailDown):
        SesMailer(client_for("us-west-2", ""), "nexus@bank.com").send(LETTER)
