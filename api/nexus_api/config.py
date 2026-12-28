from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from environment variables prefixed with ``NEXUS_``."""

    model_config = SettingsConfigDict(env_prefix="NEXUS_")

    database_url: str = "sqlite:///./nexus.db"
    # Which installation this is. Unset counts as production, the strictest one.
    environment: Literal["local", "dev", "production"] = "production"
    # The emails that can have an account, separated by commas, as in "bank.com". Unset, nobody can
    # sign up.
    email_domains: str = ""
    # Mail. Without a sender nothing is sent, and only a local installation lets people sign up.
    mail_from: str = ""
    mail_region: str = "us-west-2"
    # The AWS profile that can send it; empty where the machine itself is allowed to.
    mail_profile: str = ""
    # Where people open Nexus, for the links in the messages.
    portal_url: str = "http://localhost:5180"
    # Whether an owner can let anyone with the link open what they share, without an account.
    open_links: bool = True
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
    # Where Nexus leaves the code of people for the runner. Empty: the editor cannot train.
    jobs_folder: str = ""
    # What takes them from there: the container beside Nexus, or Kubernetes (deploy/kubernetes).
    jobs_place: Literal["folder", "kubernetes"] = "folder"
    # For Kubernetes. The folder of the long jobs, which Nexus and the machine that runs them share.
    # Empty: nobody can ask for a long training.
    long_jobs_folder: str = ""
    # The file that says how to reach the cluster; empty when Nexus is inside it.
    kubernetes_config: str = ""
    kubernetes_namespace: str = "nexus-jobs"
    # The image that runs the code. The same one has to be in every machine that runs jobs.
    runner_image: str = ""
    # What each kind of job asks for and can use, where it is not what kubernetes_jobs.py says:
    # {"long": {"cpu": "3", "most_cpu": "4", "memory": "12Gi", "most_memory": "14Gi"}}
    job_sizes: dict[str, dict[str, str]] = {}
    # How many hours a step or a pipeline can take, where long work is let finish. 0 is the limit of
    # each block, and a few hours for the whole pipeline. Each training is asked with it.
    longest_work_hours: int = Field(default=0, ge=0)
    # VS Code in the browser: where Nexus asks for a folder, where people see it, and what opens
    # both. Without a door there is only the simple editor.
    editor_door: str = ""
    editor_screen: str = ""
    editor_password: SecretStr = SecretStr("")
    # One container for everybody of a computer, or one Pod for each person in Kubernetes. For the
    # second: its image, where a Pod finds this API, and the folder with the home of each person.
    editors_place: Literal["beside", "kubernetes"] = "beside"
    editor_image: str = ""
    editor_api: str = ""
    editor_homes: str = "/editors"
    editor_namespace: str = "nexus-editors"
    # Whether a version needs someone else than its author to go to production.
    other_approver: bool = False
    # Where Nexus leaves the pipelines for Airflow to read.
    dags_folder: str = "./dags"
    timezone: str = "America/Mexico_City"
    # Where the choices of the assistant are kept in AWS Parameter Store, as in
    # /nexus-poc/assistant. What it says there is used instead of the settings below.
    assistant_parameters: str = ""
    # The assistant. Without a model it says that it is not connected, and the rest works.
    assistant_model: str = ""
    # Answers when the first model declines a question; empty for none.
    assistant_second_model: str = ""
    assistant_region: str = "us-west-2"
    # What one person can ask in a day, because every question is paid.
    assistant_remembered_messages: int = 30  # of a chat, read again with each question
    assistant_daily_questions: int = 100
    # Writing down what people say to the assistant, in the same region.
    speech: bool = False
    # Lists of technical terms kept in the speech service, separated by commas.
    speech_vocabulary: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
