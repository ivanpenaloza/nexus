# Where the trainings and VS Code run: Kubernetes

Nexus asks Kubernetes to run each training, each score, and the VS Code of each person. Everything that Kubernetes needs for that is in this folder.

| Folder | What it is |
|---|---|
| `base/` | The same in any cluster: the place of the jobs (`nexus-jobs`), what Nexus can do there, no network for the code of people, and the two folders of the jobs |
| `editors/` | The place of VS Code (`nexus-editors`), one Pod for each person: it reaches the internet and the API of Nexus, and nothing else |
| `k3s/` | The server of today: where those two folders are in its machines, and the key of Nexus |
| `eks/` | EKS, later: the same folders in the shared file system, and the four groups of machines |

## In K3s

One command, and it can be repeated:

```bash
kubectl apply -k deploy/kubernetes/k3s
```

`deploy/server/nexus.sh` does it each time that the server starts. Nobody has to do it by hand.

What it expects of the machines, which `deploy/server` prepares:

- The server has the label `nexus/trainings=yes`, and the folders `/srv/nexus/jobs` (its disk) and `/srv/nexus/long-jobs` (shared), both of the user 1000.
- The server also has the label `nexus/editors=yes`, and the folder `/srv/nexus/editors`, of the user 1000, with the home of each person.
- The rules of the network never cover the machine of the Pod itself. `nexus.sh` closes it to every Pod (`close_machine`).
- The machine of the long trainings has the label `nexus/long=yes`, the taint `nexus/group=long:NoSchedule`, and the same shared folder in the same place.
- What the server keeps for Nexus itself (`system-reserved`) leaves about 7 GB: one training, a score and the VS Code of three people. A second training waits, because there is processor only for one.
- `pod-max-pids` is set in both, because Kubernetes has no such limit for one Pod.
- The image of the runner is already in both, or they can download it.

Nexus enters with the key that Kubernetes writes in the Secret `nexus` of `nexus-jobs`.

## The settings of Nexus

| Setting | What it says |
|---|---|
| `NEXUS_JOBS_PLACE` | `kubernetes`. Without it, the container beside Nexus runs the jobs |
| `NEXUS_JOBS_FOLDER` | The folder of the short jobs, as Nexus sees it |
| `NEXUS_LONG_JOBS_FOLDER` | The shared folder. Empty: nobody can ask for a long training |
| `NEXUS_KUBERNETES_CONFIG` | The file that says how to reach the cluster. Empty: Nexus is inside it |
| `NEXUS_RUNNER_IMAGE` | The image that runs the code |
| `NEXUS_EDITORS_PLACE` | `kubernetes`. Without it, VS Code is the container of one computer |
| `NEXUS_EDITOR_IMAGE`, `NEXUS_EDITOR_API` | The image of VS Code, and where its Pods find the API |
| `NEXUS_EDITOR_SCREEN` | The address of VS Code for the browser. Empty: there is no VS Code, and the files are only read |
| `NEXUS_JOB_SIZES` | Other sizes for a kind of job, for larger machines |

## What changes in EKS

Only this folder and the settings. The code of Nexus is the same.

1. **Groups of machines.** `eks/node-groups.yaml` has the four: platform, editors, trainings and long. Terraform reads it. EKS adds a machine when a job of its group waits, so nothing else has to turn machines on.
2. **The network rules must be turned on.** K3s follows them from the beginning, and EKS does not: without this, the rule in `base/network.yaml` is accepted and does nothing. The add-on `vpc-cni` needs `{"enableNetworkPolicy": "true"}`, as [the page of AWS](https://docs.aws.amazon.com/eks/latest/userguide/cni-network-policy-configure.html) says. The same page explains the strict mode, which closes a Pod from its first moment; it asks for a rule for every other Pod of the cluster too. The runner closes the network from inside in any case.
3. **The folders** are in the shared file system, which the driver of EFS opens (3.0 or newer): [S3 Files in EKS](https://docs.aws.amazon.com/eks/latest/userguide/s3files-csi.html). `<file-system>` and `<runner-image>` are written by whoever applies it, from what Terraform made.
4. **Nexus is inside the cluster**, so it needs no key.

Nothing of `eks/` has run in AWS yet. The rehearsal must prove two things before anyone moves: that a training has no network, and that the option `actimeo` of `eks/volumes.yaml` is accepted.

## Checking it

```bash
scripts/tests/kubernetes.sh   # the trainings
scripts/tests/editors.sh      # VS Code
```

The first makes a small K3s of two machines in Docker, applies `k3s/`, runs real trainings, tries to escape from one, turns machines off in the middle, and deletes everything.
