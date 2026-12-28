"""AWS Parameter Store. Nothing else in Nexus knows its library."""

from __future__ import annotations

from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from nexus_api.assistant.choices import ChoicesDown

# A person can be waiting for the answer, so it does not try for long.
QUICK = Config(connect_timeout=3, read_timeout=3, retries={"total_max_attempts": 2})


class ParameterStore:
    name = "AWS Parameter Store"

    def __init__(self, region: str, path: str, client: Any = None) -> None:
        self.region, self.path, self.client = region, path.rstrip("/"), client

    def read(self) -> dict[str, str]:
        """The parameters under the path, by the last part of their names."""
        try:
            # The credentials are the ones AWS finds by itself; Nexus never holds them.
            self.client = self.client or boto3.client("ssm", region_name=self.region, config=QUICK)
            pages = self.client.get_paginator("get_parameters_by_path").paginate(Path=self.path)
            found = [parameter for page in pages for parameter in page["Parameters"]]
        except (BotoCoreError, ClientError) as problem:
            raise ChoicesDown(str(problem)) from problem
        except RuntimeError as problem:  # what the library says when the keys are too old
            if "credentials" not in str(problem):
                raise
            raise ChoicesDown("the keys of AWS are too old") from problem
        if not found:
            raise ChoicesDown(f"there is nothing in {self.path}")
        return {one["Name"].rpartition("/")[2]: one["Value"] for one in found}
