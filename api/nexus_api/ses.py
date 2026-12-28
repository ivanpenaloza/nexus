"""Amazon SES behind the port ``Mailer``. Nothing else in Nexus knows it."""

import logging
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from nexus_api.mail import Letter, MailDown, MailRefused

logger = logging.getLogger(__name__)

# What SES answers about the address or the message. Anything else is about the service.
ABOUT_THE_ADDRESS = ("MessageRejected", "BadRequestException")


def client_for(region: str, profile: str) -> Any:
    """Someone waits for the answer on the screen, so it gives up soon."""
    session = boto3.Session(profile_name=profile or None, region_name=region)
    patience = Config(connect_timeout=3, read_timeout=8, retries={"total_max_attempts": 2})
    return session.client("sesv2", config=patience)


class SesMailer:
    def __init__(self, client: Any, sender: str) -> None:
        self.client, self.sender = client, sender

    def send(self, letter: Letter) -> None:
        def said(text: str) -> dict[str, str]:
            return {"Data": text, "Charset": "UTF-8"}

        try:
            self.client.send_email(
                FromEmailAddress=self.sender,
                Destination={"ToAddresses": [letter.to]},
                Content={
                    "Simple": {
                        "Subject": said(letter.subject),
                        "Body": {"Text": said(letter.text)},
                    }
                },
            )
        except ClientError as no:
            code = no.response.get("Error", {}).get("Code", "")
            # Only the kind of problem: the message of SES repeats the address.
            logger.warning("SES did not send a message: %s", code)
            if code in ABOUT_THE_ADDRESS:
                raise MailRefused(code) from no
            raise MailDown(code) from no
        except BotoCoreError as no:
            logger.warning("SES could not be reached: %s", type(no).__name__)
            raise MailDown(type(no).__name__) from no
        except RuntimeError as no:  # what the library says when the keys are too old
            if "credentials" not in str(no):
                raise
            logger.warning("SES could not be reached: the keys of AWS are too old")
            raise MailDown("old keys") from no
