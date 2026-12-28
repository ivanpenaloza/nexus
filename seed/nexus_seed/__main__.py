import argparse
import os
import sys

from nexus_api.db import new_session

from nexus_seed import making, medallion, pipelines, practice, seed, tracking
from nexus_seed.story import Story


def main() -> int:
    ask = argparse.ArgumentParser(prog="seed.sh", description="Sample projects for local and dev.")
    ask.add_argument("--profile", required=True, choices=["local", "dev"], help=argparse.SUPPRESS)
    ask.add_argument(
        "--for",
        dest="users",
        action="append",
        metavar="EMAIL",
        help="add only this account to the project (locally, everyone is added)",
    )
    ask.add_argument("--refresh", action="store_true", help="create it again, up to today")
    ask.add_argument("--remove", action="store_true", help="take the sample project away")
    choices = ask.parse_args()
    password = os.environ.get("NEXUS_SEED_PASSWORD", "")
    if len(password) < 16:
        print("NEXUS_SEED_PASSWORD is missing: start the seed with scripts/seed.sh.")
        return 1
    users = choices.users if choices.users or choices.profile == "local" else []

    with new_session() as db:
        try:
            seed.confirm_place(db, choices.profile)
            if choices.remove:
                gone = seed.remove(db)
                practice.remove(db)
                print("The sample project is gone." if gone else "There was no sample project.")
                as_of = None
            else:
                if choices.refresh and seed.remove(db):
                    practice.remove(db)
                    _in_mlflow(tracking.remove)
                as_of = seed.seed(db, password=password, users=users)
                medallion.add(db, Story(as_of))
                practice.add(db, Story(as_of), users)
                practice.add_data(db, Story(as_of))
        except seed.Refused as why:
            print(why)
            return 1
        if as_of is None:
            _in_mlflow(tracking.remove)
        else:
            _in_mlflow(lambda: _models(db, Story(as_of)))
            try:
                making.add(db)  # its numbers go on after those of MLflow
            except making.Failed as why:
                print(f"The sample trainings could not be made. The rest is ready. ({why})")
                return 1
    return 0


def _models(db, story: Story) -> None:
    runs = tracking.record(story)
    seed.link_runs(db, runs)
    pipelines.add(db, story)  # they score with the models that MLflow has
    practice.add_pipelines(db, story, runs)


def _in_mlflow(step) -> None:
    if not os.environ.get("MLFLOW_TRACKING_URI"):
        return
    try:
        step()
    except Exception as problem:  # noqa: BLE001 - Nexus is complete without it
        reason = str(problem).splitlines()[0][:200]
        print(f"MLflow did not answer, so nothing changed there. Run this again later. ({reason})")


if __name__ == "__main__":
    sys.exit(main())
