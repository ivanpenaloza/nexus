"""Who is stopped first without memory, and how the programs of a terminal end."""

import os
import signal
import subprocess
import sys
import time

import pytest

from nexus_editor import programs


@pytest.fixture
def proc(tmp_path):
    def add(number, command):
        one = tmp_path / str(number)
        one.mkdir()
        (one / "cmdline").write_bytes(command.replace(" ", "\0").encode())
        (one / "oom_score_adj").write_text("0\n")

    add(1, "/sbin/docker-init")
    add(7, "python -m nexus_editor")
    add(29, "node /usr/lib/code-server --bind-addr=0.0.0.0:8080")
    add(52, "node /usr/lib/code-server/out/node/entry")
    add(60, "node bootstrap-fork --type=ptyHost")
    add(61, "node bootstrap-fork --type=extensionHost")
    add(62, "node basedpyright/langserver.index.js")
    add(63, "/usr/bin/bash")
    add(64, "")  # one of the system
    (tmp_path / "65").mkdir()  # it has just ended
    (tmp_path / "self").mkdir()
    return tmp_path


def test_the_server_is_the_last_one_to_be_stopped(proc):
    programs.order(proc)
    said = {
        int(one.name): int((one / "oom_score_adj").read_text())
        for one in proc.iterdir()
        if (one / "oom_score_adj").exists()
    }
    assert said == {1: 0, 7: 0, 29: 0, 52: 0, 60: 0, 61: 500, 62: 900, 63: 500, 64: 0}


@pytest.mark.skipif(sys.platform != "linux", reason="it reads /proc")
def test_the_terminals_of_a_model_end_with_what_they_started(tmp_path):
    def terminal(folder):
        # The program inside has another PYTHONPATH, as when a person changes it.
        inside = f"PYTHONPATH=/x {sys.executable} -c 'import time; time.sleep(300)' & echo $!; wait"
        one = subprocess.Popen(
            ["bash", "-c", inside],
            env={"PATH": os.environ["PATH"], programs.MODEL: str(folder)},
            stdout=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        return one, int(one.stdout.readline())

    def is_going(number):
        try:
            with open(f"/proc/{number}/stat") as file:
                return file.read().rpartition(")")[2].split()[0] != "Z"
        except OSError:
            return False

    mine, inside = terminal(tmp_path / "mine")
    other, of_other = terminal(tmp_path / "mine-too")
    try:
        assert programs.end(tmp_path / "mine", signal.SIGKILL) >= 2
        assert mine.wait(60) == -signal.SIGKILL
        until = time.monotonic() + 60
        while is_going(inside) and time.monotonic() < until:
            time.sleep(0.01)
        assert not is_going(inside)
        assert other.poll() is None and is_going(of_other)
    finally:
        programs.end(tmp_path / "mine-too", signal.SIGKILL)
        for one in (mine, other):
            one.wait(60)
            one.stdout.close()
