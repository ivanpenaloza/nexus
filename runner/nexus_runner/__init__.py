"""Runs the code of people. Nexus leaves a job in a folder, and takes what it left from there.

/jobs/<job>/
  job.json          what to do; written last, so nobody begins half a job
  in/code/          the files of the person
  in/data/          train.parquet and validation.parquet, or records.parquet
  in/model/         the model, to score with it
  stop              somebody asked to stop it
  out/started       that it began
  out/events.jsonl  one line for each thing that happened: a check, a round, the result
  out/log.txt       what the code printed
  out/progress/     state.bin, what the training saved to go on from there, which only its own code
                    opens; and progress.json, {"at": <time>, "step": <number or null>}
  out/<file>        the model or the scores
  out/end.json      how it ended; written last. "lost" when the code was not to blame
/jobs/runner.json   that the runner is there, and its libraries

A job whose machine stopped is asked again without out/started and out/end.json. It goes on from
out/progress if it is there, and the curve and the log go on with it.

Only the supervisor touches this folder. The code of a person works on a copy, with a user of its
own that cannot see anything else, and what it leaves is never trusted.
"""

LIBRARIES = ("xgboost-cpu", "scikit-learn", "torch", "pandas", "numpy")
MODEL_FILES = ("model.ubj", "model.pkl")
# Only numbers of 8 bytes, one after another: there is nothing in it to open or to believe.
SCORES = "scores.f64"
MB = 1024 * 1024
LARGEST_FILE, LARGEST_MODEL = 512 * MB, 100 * MB
SAVED = "progress/state.bin"  # in the folder where the job works, and in out/
SAVE_SECONDS = 600


def libraries() -> list[str]:
    """What the code can use, Python first."""
    import platform
    from importlib.metadata import version

    python = f"Python {platform.python_version()}"
    # What follows a + only says how it was built, as in 2.16.0+cpu.
    return [python, *(f"{name} {version(name).split('+')[0]}" for name in LIBRARIES)]
