"""What the containers of the server in AWS are, once both files of Docker Compose are together."""

import json
import sys

root = sys.argv[1]
services = json.load(sys.stdin)["services"]
RUN_HERE = {"api", "mlflow", "runner", "db-setup", "seed"} | {
    f"airflow-{part}" for part in ("setup", "api", "reader", "scheduler")
}
assert set(services) == RUN_HERE, f"other containers: {set(services) ^ RUN_HERE}"

for name, one in services.items():
    assert "build" not in one, f"{name} would be built on the server"
    assert one["image"].startswith(("images:", "postgres:")), f"{name}: {one['image']}"
    assert float(one.get("cpus") or 0) <= 2, f"{name} asks for more processors than there are"
    for volume in one.get("volumes", []):
        source = str(volume.get("source"))
        is_ours = source.startswith(root) and not source.endswith("scripts/db-setup.sh")
        assert not is_ours, f"{name} reads the repository: {source}"
    settings = one.get("environment") or {}
    assert settings.get("NEXUS_ENVIRONMENT", "dev") == "dev", f"{name} is not of this server"
    assert "@db:" not in json.dumps(settings), f"{name} looks for a database in a container"
    for port in one.get("ports", []):
        is_api = name == "api" and port["published"] == "80"
        assert is_api or port.get("host_ip") == "127.0.0.1", f"{name} opens {port}"

hours = services["api"]["environment"]["NEXUS_LONGEST_WORK_HOURS"]
assert hours == "168", f"work of days would end after {hours} hours"
assert not services["runner"].get("environment"), "the runner must not be told anything"
assert services["runner"]["network_mode"] == "none", "the code of people has a network"
with_key = {n for n, one in services.items() if (one.get("environment") or {}).get("NEXUS_ID_KEY")}
assert with_key == {"airflow-scheduler", "seed"}, f"the key of the ids is in {with_key}"
limits = sum(int(one["mem_limit"]) for name, one in services.items() if name != "seed")
assert limits < 13 * 1024**3, "the containers can use more memory than the machine has"
print("The containers of the server are right.")
