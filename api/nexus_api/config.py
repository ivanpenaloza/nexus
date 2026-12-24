from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from environment variables prefixed with ``NEXUS_``."""

    model_config = SettingsConfigDict(env_prefix="NEXUS_")

    database_url: str = "sqlite:///./nexus.db"
    # Where uploaded files are kept: a folder, or later an s3:// address.
    storage_path: Path = Path("./data")
    session_hours: int = 12
    # OWASP's recommendation for PBKDF2-HMAC-SHA256; tests lower it to stay fast.
    password_iterations: int = 600_000
    max_upload_mb: int = 200
    # Evaluations run in the API process until the job runner exists.
    run_evaluations_inline: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
