# The infrastructure of Nexus, step by step

Where Nexus runs, what each step costs, and how it goes from one computer to EKS. For whoever builds it, and for the people who approve it. To do the first step, follow [deploy.md](../deploy.md).

**Nothing runs in AWS yet.** The code of the first server is ready and was tested on a computer; the later steps are a plan. Drawings: [the interactive page](index.html).

## The hours

Nexus is on from Monday to Friday, 8:00 to 18:00, and never costs money at night only to wait.

**Work that is running always finishes.** At 18:00 the server asks Nexus what is running. While a training, a pipeline or an evaluation goes on, also for days or over a weekend, the server stays on. It turns off when nothing is running three times in a row, 10 to 15 minutes later. If Nexus does not answer, it stays on, because an hour costs less than losing work.

## What it costs

For 10 people, in those hours, with everything: machines, database, copies, tests, assistant and tax. All the prices are calculated in the same way.

| Step | A month | What it adds |
|---|---|---|
| 1. First server | $75 | Nexus in AWS, with a database that AWS looks after |
| 2. Long trainings | $92 | Files in S3, and a machine only for the trainings of days |
| 3. EKS rehearsal | $2.42, once | It proves that the move works, in one day |
| 4. Platform in EKS | $196 | Machines for each kind of work, and VS Code in the browser for each person |
| 5. North Star | $244 | Two zones, a standby database and a firewall |

For 50 people: $184 in step 2, $273 in step 4 and $318 in step 5.

- **Working longer:** about $0.16 an hour for the server, so a whole weekend is about $10. The machine only for trainings costs about $0.07 an hour, so 3 days are about $5.
- **VS Code in the browser**, from step 4: about $31 a month for each 8 people who use it at the same time. On their own computers it costs nothing.
- **They are estimates**, with the public prices of AWS in Oregon on 28 December 2026 and 16% of tax. The assistant is counted as 10 questions in each working day for everybody together, at 10 cents; the measured cost is about 5.
- `node docs/architecture/source/costs.mjs` shows every line. Change a price or a size there, and the build says which texts to correct.

## Step 1. First server

One machine, `r6a.large` (2 processors, 16 GB), with the same Docker Compose as a computer.

| Part | How it is |
|---|---|
| Entrance | CloudFront, only for the addresses in a list. It reaches the server by a private link. The server has no door open to the internet, and no SSH |
| Screens | Files in S3. They open even when the server is off, and then say when it opens |
| Database | PostgreSQL 16 in RDS, with copies of the last 7 days |
| Files and models | A disk of 20 GB, copied each day |
| Passwords | Made by Terraform, and kept only in Parameter Store |
| Hours | EventBridge turns it on at 7:30. It turns itself off |
| Warnings | A mail for spending over $100 or a machine that fails |

What it does not have yet, so nobody is surprised:

- **One training at a time.** A training of days can go on for up to 7 days (`longest_work_hours`), but the others wait.
- **A training does not save its progress.** If the machine fails, it starts again from the beginning.
- **VS Code in the browser is off**, because today there is only one for everybody. People write models in the simple editor of Nexus.
- **No Kubernetes.** There would be nothing to run in it until step 2.
- **Only invented data**, until a security review.

## Step 2. Long trainings

Each part can be built, tested and published alone, in this order.

| To build | It is finished when |
|---|---|
| **Files in S3.** `lake.py` and the storage of the API write in the buckets of [medallion.md](medallion.md). Today `lake.py` uses links of files, which S3 does not have | The tests of `lake.py` pass on a folder and on S3, with the same paths |
| **Progress that is saved.** The code of a model can keep where it is, every 10 minutes, and go on from there | A training that is killed in the middle ends with the same model |
| **k3s in the server**, with a `JobRunner` for Kubernetes beside `folder_jobs.py` | It passes `test_jobs_contract.py` and `runner/tests/container.sh`: no network, no passwords |
| **The machine of the long trainings**, `m7a.medium`, off until someone marks a training as long | The server turns off at 18:00, the training goes on, and its result is in Nexus the next morning |
| **VS Code on the computer of each person**, with an extension of Nexus: sign in with the browser, the files go to Nexus, and Train runs there | Customer data never reaches that computer |

## Step 3. EKS rehearsal

For one day, a small EKS cluster beside the server runs the same training and the same safety tests, and then it is deleted. In EKS the network rules are not on by default, as they are in k3s: **a training without network must be proved there** before anyone moves.

## Step 4. Platform in EKS

The files and the database do not move: they are already in S3 and RDS. What must be written is the Kubernetes setup of Nexus, MLflow and Airflow, and an adapter of `Editors` with one VS Code for each person.

Yes, each kind of work can have its own machines. In EKS they are groups of machines, and each one goes down to zero when nobody uses it:

| Group | For | Machine to begin with | When it is on |
|---|---|---|---|
| Platform | Nexus, MLflow, Airflow | `r6a.large` | In the working hours, and while something runs |
| VS Code | One container for each person, 8 in each machine | `r6a.large` | While someone has it open |
| Trainings | Short trainings and checks, many at once | `m7a.medium` | While one is running |
| Long work | Trainings and pipelines of hours or days | `m7a.medium`, or larger for one training | Until it ends, also at night |

A training asks for its group, so a heavy one never makes Nexus slow, and one that needs more memory can have a larger machine only for the hours that it runs.

**The move, in one evening:** publish the same images in EKS, turn off the server, start EKS on the same database and files, run `scripts/server.sh test` and the main functions, and change CloudFront to point to it. **To go back**, point CloudFront to the server again.

**When it is worth it.** The cluster costs $73 a month before tax, also at night. Move when at least one of these is true, not before:

- several people wait for each other's trainings every day, also with the machine of step 2;
- Nexus with everybody working uses more than the 16 GB of the server;
- a failure of one machine can no longer stop everybody;
- the company asks for Kubernetes looked after by AWS.

## Step 5. North Star

A second zone, a standby copy of the database, a firewall, sign-in with the accounts of the company, and a security review. **Only after that review can real data go in.**

## What never changes between steps

- Nexus reaches everything outside through ports. Another step is another adapter or another setting, never another Nexus.
- The same images, the same paths of files and the same tests of safety.
- Nothing is created without reading the plan of Terraform and saying yes.
