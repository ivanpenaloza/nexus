"""The adapter of Nexus against the cluster that ``editors.sh`` makes.

editors.py <image> <folder of the homes> <address of the API> <address of the machine> <cluster>
"""

import subprocess
import sys
import time
from pathlib import Path

import httpx
from kubernetes import client, config
from nexus_api.making.editors import Bench
from nexus_api.making.person_editors import CODE, PersonEditors, Pods, Times

IMAGE, HOMES, API, NODE, CLUSTER = sys.argv[1:]
REACH = """
import socket, sys
for one in sys.argv[1:]:
    host, port = one.split(":")
    try:
        socket.create_connection((host, int(port)), timeout=3).close()
        print("yes", end=" ")
    except OSError:
        print("no", end=" ")
"""


def kubectl(*order: str) -> str:
    done = subprocess.run(
        ["kubectl", "-n", "nexus-editors", *order], capture_output=True, text=True
    )
    return done.stdout.strip() or done.stderr.strip()


def reach(address: str, port: int) -> str:
    """The Pods have addresses that only the machine knows, so one is asked from there."""
    name = kubectl("get", "pods", f"--field-selector=status.podIP={address}", "-o", "name")
    line = subprocess.Popen(
        ["kubectl", "-n", "nexus-editors", "port-forward", name, f":{port}"],
        stdout=subprocess.PIPE,
        text=True,
    )
    LINES.append(line)
    return "http://" + line.stdout.readline().split()[2]


def main() -> None:
    config.load_kube_config()
    pods = client.CoreV1Api()
    place = PersonEditors(
        Pods(lambda: pods, "nexus-editors"),
        image=IMAGE,
        api=f"http://{API}:8000",
        screen="https://code.test",
        homes=Path(HOMES),
        secret="only-for-this-test-0123456789",
        times=Times(ready=90),
        reach=reach,
    )
    bench = Bench(7, "sample", "model", "session")
    start = time.monotonic()
    entrance = place.open(bench, "key")
    print(f"ok      VS Code opened in {time.monotonic() - start:.0f} seconds: {entrance.address}")
    file = "/home/nexus/work/p7/sample/model/a.py"
    assert kubectl("exec", "vscode-p7", "--", "cat", file) == "x = 1", "the files are not there"
    way = place.way(7)
    assert way, "it does not give its cookie"
    door = httpx.Client(base_url=reach(way.address.split(":")[0], CODE))
    assert door.get("/").status_code == 302, "it opens without its password"
    page = door.get("/", headers={"Cookie": way.cookie}, follow_redirects=True)
    assert page.status_code == 200 and "workbench" in page.text, "its cookie does not open it"
    print("ok      It opens only with what Nexus knows")

    other = place.open(Bench(8, "sample", "model", "session"), "key")
    assert other.address.startswith("https://code.test")
    beside = pods.read_namespaced_pod("vscode-p8", "nexus-editors").status.pod_ip
    wanted = {
        f"{API}:8000": "yes",  # the API
        "1.1.1.1:443": "yes",  # the internet
        f"{API}:5000": "no",  # any other service of ours
        f"{beside}:{CODE}": "no",  # another person
        "169.254.169.254:80": "no",  # the permissions of the machine
        "10.43.0.1:443": "no",  # Kubernetes
    }
    said = kubectl("exec", "vscode-p7", "--", "python", "-c", REACH, *wanted).split()
    assert said == list(wanted.values()), f"it reaches {dict(zip(wanted, said, strict=False))}"
    print("ok      It reaches the API and the internet, and nothing else of ours")
    assert "root" not in kubectl("exec", "vscode-p7", "--", "id")
    assert "No such" in kubectl("exec", "vscode-p7", "--", "ls", "/var/run/secrets")

    kubectl("exec", "vscode-p7", "--", "sh", "-c", "echo mine >/home/nexus/mine")
    pods.delete_namespaced_pod("vscode-p7", "nexus-editors", grace_period_seconds=0)
    place.open(bench, "key")
    assert kubectl("exec", "vscode-p7", "--", "cat", "/home/nexus/mine") == "mine"
    print("ok      The home of the person stays")


LINES: list[subprocess.Popen] = []
try:
    main()
finally:
    for one in LINES:
        one.kill()
