from functools import lru_cache
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from environment variables prefixed with ``NEXUS_``."""

    model_config = SettingsConfigDict(env_prefix="NEXUS_")

    database_url: str = "sqlite:///./nexus.db"
    # Which installation this is. Unset counts as production, the strictest one.
    environment: Literal["local", "dev", "production"] = "production"
    # Where files are kept: file:///folder. s3:// arrives with the AWS step.
    storage_url: str = "file:./data"
    session_hours: int = 12
    # OWASP's recommendation for PBKDF2-HMAC-SHA256; tests lower it to stay fast.
    password_iterations: int = 600_000
    max_upload_mb: int = 200
    # Evaluations run in the API process until the job runner exists.
    run_evaluations_inline: bool = False
    # Where training runs are recorded. Without an address, Nexus works without them.
    mlflow_url: str = ""
    mlflow_user: str = ""
    mlflow_password: SecretStr = SecretStr("")
    # Airflow runs the pipelines. Without an address they can be seen but do not run.
    airflow_url: str = ""
    airflow_user: str = "nexus"
    airflow_password: SecretStr = SecretStr("")
    # Airflow's own screen, for whoever looks after the server; empty where nobody can open it.
    airflow_screen: str = ""
    # Where Nexus leaves the pipelines for Airflow to read.
    dags_folder: str = "./dags"
    timezone: str = "America/Mexico_City"


@lru_cache
def get_settings() -> Settings:
    return Settings()
