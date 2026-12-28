# The infrastructure of Nexus, step by step

Where Nexus runs, what it costs, and how it goes from one computer to EKS. For whoever builds it, and for the people who approve it. Drawings: [the interactive page](index.html).

**There is one stage now:** one server with K3s and a PostgreSQL managed by AWS, the files in S3 seen as folders, and one machine only for long trainings, which is off until one waits. Then comes EKS, and then the North Star.

**Everything is code.** From a clone of the repository, one command creates it: `scripts/server.sh install`. A person reads the plan and says yes. The first time in an account there are two yes: one for the bucket where Terraform remembers, and one for everything else. If the command stops, run it again and it goes on from there. Nothing is made by hand in the console. Step by step: [deploy.md](../deploy.md).

## The hours

Nexus is on from Monday to Friday, 8:00 to 18:00, and never costs money at night only to wait.

**Work that is running always finishes.**

- **A long training** goes on in its own machine, also for days, at night and at weekends. The server does not wait for it: it turns off, and finds the result when it is on again.
- **Any other work**, as a short training, a pipeline or an evaluation, keeps the server on until it ends. It turns off when nothing was running three times in a row, 10 to 15 minutes later. If Nexus does not answer, it stays on, because an hour costs less than losing work.

## What it costs

For 10 people, in those hours, with tests, assistant and tax. All the prices are calculated in the same way. **Every line of the three plans is in [costs.md](../costs.md).**

| Stage | A month | What it is |
|---|---|---|
| Now: one server, with K3s | $85 | Everything of the agreed stage |
| EKS | $258 | A group of machines for each kind of work, also for code. $191 without the machines for code |
| North Star | $309 | Two zones, a standby database and a firewall. $242 without the machines for code |

What is inside the $85, before tax:

| Part | A month | What is counted |
|---|---|---|
| Server | $26.76 | `r6a.large`, 236 hours: each day from 7:30 to 18:15, and 2 hours to update |
| Assistant | $21.73 | 10 questions in each working day, for everybody together, at 10 cents. The measured cost is about 5 |
| Database | $6.08 | `db.t4g.micro` in those hours, and its disk of 20 GB. Its copies of 7 days are free |
| Three disks | $5.28 | 30 GB for the system, 20 GB of data, and 16 GB of the machine of the long trainings. Paid also when they are off |
| S3 Files | $3.90 | The buckets as folders: 10 GB in use, and 10 GB of new files |
| S3 | $3.03 | 100 GB, 10 GB of old copies, and the requests |
| Tests | $2.80 | 40 times, 7 minutes each |
| Address | $1.18 | Only while the server is on |
| Copy of the data disk | $1.00 | One each day, kept for a week |
| Images, three alarms, mail and uploads | $1.10 | Three versions of Nexus are kept |
| Tax, 16% | $11.66 | |

**Not inside, because it depends on the work** (with tax):

- **The hours of the machine of the long trainings:** about $0.07 an hour, so a training of 3 days is about $5.
- **The server after 18:00:** about $0.16 an hour, so a whole weekend is about $10.
- **More questions to the assistant:** 10 more in each working day are up to $25 a month.

**What costs nothing, and why:** there is no domain, because CloudFront gives an address; no encryption key of our own, because those of AWS are free; no logs in CloudWatch, because they stay on the server; and no firewall (WAF), because a small function of CloudFront lets in only our addresses. CloudFront, its private link to the server, Parameter Store and the budget are inside the free amounts of AWS.

**With the $85, three people can have VS Code in the browser open at once.** It runs in the same server, so it costs nothing more. While it is full, the others write in the simple editor of Nexus. For everybody, VS Code goes on the computer of each person, and that is NOT built yet.

These are estimates, with the public prices of AWS in Oregon on 28 December 2026. The machines, the disks and the hours come from the code; the files, the questions and the tests are guesses until there is a month of real use. `node docs/architecture/source/costs.mjs` shows every line. Change a price or a size there, and the build says which texts to correct.

## Now: one server, with K3s

| Part | How it is |
|---|---|
| Entrance | CloudFront, only for the addresses in a list. It reaches the server by a private link. The server has no door open to the internet, and no SSH |
| Screens | Files in S3. They open even when the server is off, and then say when it opens |
| Nexus, MLflow, Airflow | The same Docker Compose as on a computer, in one `r6a.large` (2 processors, 16 GB) |
| Trainings | K3s, a small Kubernetes, in the same server. Each training and each score is a Pod: no network, no passwords, and only the folder of its job. One short training at a time; the others wait. A score does not wait |
| VS Code in the browser | Each person has their own, a Pod of K3s: no data, no passwords, and it reaches only the API of Nexus and the internet. It has an address of its own in CloudFront, and a small gate in the server takes each person to theirs. It ends 10 minutes after they close it, and their files stay |
| Long trainings | Another machine, `m7a.medium` (1 processor, 4 GB), of the same Kubernetes. The server turns it on when a long training waits, and it turns itself off |
| Database | PostgreSQL 16 in RDS, with copies of the last 7 days |
| Files | Five buckets of S3: bronze, silver, gold, ml, and one for the long trainings. S3 Files shows them as folders. What is deleted by mistake is there for 7 days, or 1 day in the last bucket |
| Passwords | Made by Terraform, and kept only in Parameter Store |
| Hours | EventBridge turns the server on at 7:30. It turns itself off |
| Warnings | A mail for the spending, for a machine that does not answer, or for a database that is nearly full |

![A training of days, while the server is off](06-long-training.svg)

**A long training saves its progress** every 10 minutes, when its code uses `track`. If its machine fails, Nexus asks for it again by itself, up to 3 times, and it goes on from there.

What it does not have, so nobody is surprised:

- **VS Code for more than three people at once.** The memory of the server is not enough.
- **One server.** If it fails, Nexus stops until it is on again. A long training goes on.
- **Only invented data**, until a security review.

## Where each step is

"Code" means that it is written. It is finished only when the last column was seen in AWS.

| Step | Where it is | It is finished when |
|---|---|---|
| Server, database, entrance, hours and warnings | Code | `scripts/server.sh test` passes |
| Files in S3, as folders | Code | A file that is uploaded goes from bronze to gold, and is in the buckets |
| K3s in the server, with the adapter of `JobRunner` for Kubernetes | Code | A short training ends there, and the test of safety finds no network and no passwords |
| Progress that is saved | Code | A training that is killed in the middle ends, and did not begin again |
| The machine of the long trainings | Code | The server turns off at 18:00, the training goes on, and its result is in Nexus the next morning |
| All with one command, from a clone | Code | Someone who never did it installs Nexus with `scripts/server.sh install` |
| VS Code in the browser, one for each person | Code | A person opens a model at the address of AWS, writes in VS Code, and it is saved in Nexus |
| **VS Code on the computer of each person**, with an extension of Nexus | **Not built** | A person signs in, writes and trains from there, and customer data never reaches that computer |
| EKS | Later. Only the Kubernetes files of the trainings are written | See below |
| North Star | Later | See below |

## EKS

The trainings move without new code, because they already run in Kubernetes:

![From K3s to EKS: what stays and what changes](05-from-k3s-to-eks.svg)

| | Now, K3s | EKS |
|---|---|---|
| Image of the trainings | From ECR | The same |
| Kubernetes files, in `deploy/kubernetes/` | `base` with `k3s` | The same `base`, with `eks` |
| Files | Folders of S3 | The same folders, opened by the EFS driver of Kubernetes |
| Database | RDS | The same |
| Who turns machines on | `nexus.sh machines` | The autoscaler of Kubernetes |
| Settings of the API | The address of K3s, the size of each training | Those of EKS |

Still to be written: the Terraform of EKS, and the Kubernetes files of Nexus, MLflow and Airflow. VS Code moves as the trainings do: `deploy/kubernetes/editors` is the same.

### The groups of machines

Each kind of work has its own machines, so a heavy training never makes Nexus slow. The names are the same as now: the server is of the group `trainings`, and the other machine is the group `long`.

| Group | For | Machine to begin with | When it is on | With tax |
|---|---|---|---|---|
| `platform` | Nexus, MLflow, Airflow and its pipelines | One `r6a.large` | In the working hours, and while something runs | $33 a month |
| `editors` | VS Code in the browser, one for each person, 8 in each machine | `r6a.large` | While someone has it open | $33 a month for each machine. 10 people need two |
| `trainings` | Short trainings and scores, many at once | `m7a.medium` | While one is running | $0.07 an hour. 200 trainings of 10 minutes are about $6 a month |
| `long` | Trainings of hours or days | `m7a.medium`, or larger for one training | Until it ends, also at night | From $0.07 an hour, not inside the $258 |

- A machine of `r6a.large` costs $0.14 an hour. The largest part of the $258 is the cluster and its load balancer: about $105 a month with tax, because they are paid also at night.
- `m7a.medium` has 1 processor, and Kubernetes keeps a little of it. There a short training must ask for as much as a long one, and not for a whole processor as in the server. It is a setting, `NEXUS_JOB_SIZES`.
- The autoscaler runs in `platform`, so a machine of that group stays on until the last training ends.

### Before the move: one day of rehearsal

For 8 hours, a small cluster beside the server runs the same training and the same safety tests, and then it is deleted. It costs $2.66, once. In EKS the network rules are not on by default, as they are in K3s: **a training without network must be proved there** before anyone moves.

### The move, in one evening

Publish the same images, turn off the server, start EKS on the same database and files, run `scripts/server.sh test` and the main functions, and change CloudFront to point to it. People keep the same address. **To go back**, point CloudFront to the server again.

### When it is worth it

Move when at least one of these is true, not before:

- several people wait for each other's trainings every day;
- Nexus with everybody working uses more than the 16 GB of the server;
- a failure of one machine can no longer stop everybody;
- the company asks for Kubernetes looked after by AWS.

## North Star

A second zone, a standby copy of the database, a firewall, sign-in with the accounts of the company, and a security review. **Only after that review can real data go in.**

## What never changes between steps

- Nexus reaches everything outside through ports. Another step is another adapter or another setting, never another Nexus.
- The same images, the same paths of files and the same tests of safety.
- Nothing is created without reading the plan of Terraform and saying yes.
