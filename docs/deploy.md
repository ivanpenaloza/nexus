# Install Nexus, step by step

From an empty laptop of the company to Nexus running in AWS. For the person who installs it, alone or with GitHub Copilot.

**With Copilot:** open this repository in VS Code, open the chat in Agent mode, and write `/deploy-nexus`. It follows this page, runs the commands, and stops where a person has to decide.

| Part | What you get | What it costs |
|---|---|---|
| [A. On the laptop](#a-on-the-laptop) | Nexus complete, only for you | Nothing |
| [B. In AWS](#b-in-aws) | Nexus for the team, from Monday to Friday, 8:00 to 18:00, with **one command**. Trainings of days go on at night | About $85 a month for 10 people, with assistant and tax ([costs.md](costs.md)) |
| [C. What comes next](#c-what-comes-next) | EKS, only when it is worth it | See [costs.md](costs.md) |

Do part A first: it shows that everything works before anything costs money.

**Before you begin, ask in the company:** may this code be on that laptop, may you use Docker there, and which AWS account may you use? Only invented data goes in, in both parts.

## A. On the laptop

### 1. Install the tools

Docker with 10 GB of memory for it, Git, and 30 GB free on the disk. On Windows, install WSL2 with Ubuntu, and do **everything** inside Ubuntu, also the folder of the repository. In VS Code, open it with the extension WSL.

### 2. Bring the code

From AWS CodeCommit, with a profile that can read that account:

```bash
pipx install git-remote-codecommit     # or: pip install git-remote-codecommit
git clone codecommit::us-west-2://<PROFILE>@nexus
cd nexus && git checkout develop
```

If the laptop cannot reach that account, make one file on the first computer, bring it in the way that the company allows, and clone from it:

```bash
git bundle create nexus.bundle develop main     # on the first computer
git clone -b develop nexus.bundle nexus         # on the laptop
```

Then, if the company has its own place for repositories: `git remote add company <ADDRESS>` and push `develop` there. The repository in GitHub has only the first version: do not clone that one.

The passwords, the keys and the data of the first computer are not in the repository, and are not needed: the laptop makes its own.

### 3. Check the laptop

```bash
scripts/check-computer.sh
```

It changes nothing. It says what is missing, and which places of internet the network of the company closes. Nexus is built with packages from those places, so ask for the ones marked as necessary. If the company uses a proxy, write it in `~/.docker/config.json` ([how](https://docs.docker.com/engine/cli/proxy/)). Never turn off the verification of certificates to go around it.

### 4. Say who can have an account

```bash
echo 'NEXUS_EMAIL_DOMAINS=<DOMAIN OF THE EMAILS>' >> .env      # for example company.com
echo 'NEXUS_ORGANIZATION=<SHORT NAME>' >> .env                 # up to 13 lower-case letters, digits or hyphens
```

`.env` never goes to git. Do not lose it: it also gets the passwords and the key of the data.

### 5. Start it

```bash
scripts/dev.sh        # leave it running; the first time takes several minutes
```

Open http://localhost:5180, create your account, and then, in another terminal:

```bash
scripts/seed.sh       # the sample project, in about three minutes
```

**It works when** you see the project "Credit card default" with its maps, pipelines, data and model. The assistant says that it is not connected. After part B it can be: `terraform -chdir=infra/terraform/stacks/assistant output -raw env` gives the lines that go in `.env` ([how](../README.md#connect-it-on-your-computer)).

## B. In AWS

One command creates everything: the network, the server with Kubernetes (K3s), the machine of the long trainings, the database, the files in S3, the entrance, the passwords, the assistant and the mail. Nothing is made by hand in the console.

### 1. Before the command

You need the AWS CLI version 2, Terraform 1.11 or newer, Docker, and permission in the account to create networks, machines, databases and roles. Sign in with a profile called `nexus-poc`, so that every command finds it. The region is `us-west-2`.

```bash
aws configure sso --profile nexus-poc      # or the way of your company
aws sts get-caller-identity --profile nexus-poc
```

**Look at the account number:** is it the one that the company gave you for this?

### 2. The command

A person runs it, in a terminal:

```bash
scripts/server.sh install
```

1. It checks the tools, and says what is missing. It brings the street map if it is not there.
2. It creates one private bucket, where Terraform remembers what exists. **The first time in an account it asks for a yes**, and shows the number of the account.
3. It asks what only you know, once. Press Enter to accept what is between `[ ]`:

   | It asks | What to write |
   |---|---|
   | The end of the emails | Who can have an account, as `company.com` |
   | A short name | `<organization>`, up to 13 letters. It goes in the names of the files, and never changes later |
   | The email of the warnings | Who hears about the spending and the problems |
   | The addresses that can open Nexus | It offers yours. For an office, ask the network team |
   | Connect the assistant, connect the mail | `yes` or `no`. Without mail nobody can create an account, and only the sample people enter |
   | The email that Nexus writes from | One whose mail you can read |

4. It shows the whole plan, how many things it creates, and the price of a month. **It asks for one yes. From there it costs money.** If something would be destroyed or replaced, it says what, and stops.
5. It creates everything (about 20 minutes), publishes this version (the first time, about half an hour), tests it, and adds the sample project.

It ends with the address. **If it stops, correct what it says and run it again:** it asks nothing twice, and goes on from there. It is also the way to publish a new version, or to apply a choice that you changed.

Your answers are in `terraform.tfvars` files that git ignores, in `infra/terraform/stacks/server` and `mail`. Keep them, and `infra/terraform/bootstrap/terraform.tfstate`, in a safe place. To be asked nothing, give them before as variables of the terminal: `NEXUS_EMAIL_DOMAINS`, `NEXUS_ORGANIZATION`, `NEXUS_ALERT_EMAIL`, `NEXUS_ALLOWED_CIDRS`, `NEXUS_CONNECT_ASSISTANT`, `NEXUS_CONNECT_MAIL` and `NEXUS_MAIL_SENDER`. The yes is always of a person.

### 3. What only a person can do

| What | Why it is not in the command |
|---|---|
| Accept the message of AWS in the mail that Nexus writes from | AWS wants to know that the address is yours. Until then Nexus sends no mail |
| Accept "AWS Notification" in the mail of the warnings | The same. Until then no warning arrives |
| Accept the agreement of the Claude model, in the console of Amazon Bedrock, if the assistant does not answer | It is a contract of the company |
| Create your account in Nexus, and then `scripts/server.sh seed you@company.com` | It puts you in the sample project. Running `install` again also does it |

If Nexus says that it cannot send mail to an address, `scripts/server.sh account you@company.com` lets that person create it without mail. A new account of AWS only sends mail to addresses that accepted. For more people, write them in `test_receivers`, in `infra/terraform/stacks/mail/terraform.tfvars`, and run `install` again. For everybody, ask AWS to take Amazon SES out of its test mode.

The sample people, as `lucia@nexus.example`, use the password in Parameter Store, `/nexus-server/passwords/NEXUS_SEED_PASSWORD`.

**It works when** the tests end with "Everything works". If one fails, `install` stops there: read [When something fails](#when-something-fails), and do not let people in.

### One step at a time

`install` does these in order. Each one can also be run alone:

| Command | What it does |
|---|---|
| `scripts/server.sh check` | Is everything ready on this computer? It changes nothing |
| `scripts/server.sh prepare` | The questions, and the bucket of Terraform |
| `scripts/server.sh plan` | What would change, in the assistant, the mail and the server. It passes the roles of the first two to the server |
| `scripts/server.sh apply` | Does that plan, after a person writes `yes` |
| `scripts/server.sh publish` | Makes the images of this commit, and starts them. It only takes what is in a commit |
| `scripts/server.sh test` | Does it work, and is it closed to everyone else? |
| `scripts/server.sh account you@company.com` | When the screen says that mail cannot be sent to that address: that person can create their account there without a code, once, in the next hour. Do it only for a person that you know |
| `scripts/server.sh seed you@company.com` | The sample project, for you. Without an email, only for the sample people |

### The long trainings

There is nothing to install or to turn on. When someone marks a training as long, it runs on a machine of its own:

- The machine is off, and costs almost nothing. It turns on by itself when a long training waits, in a few minutes, and turns off a few minutes after the last one ends. While it is on, it costs about $0.07 an hour.
- **The server still turns off at 18:00, and the training goes on**, up to 7 days (`longest_work_hours`). Its result is in Nexus when the server is on again.
- A training saves its progress. If its machine fails, Nexus starts it again from there.
- `scripts/server.sh status` says if the machine is on, and lists the trainings.

### Every day

| To | Run |
|---|---|
| See if it is on, and what is running | `scripts/server.sh status` |
| Turn it on outside the hours | `scripts/server.sh on` |
| Keep it on some hours more | `scripts/server.sh stay 3` |
| Turn it off now, if nothing is running | `scripts/server.sh off` |
| Publish a new version | `scripts/server.sh publish`, or `install` if the infrastructure also changed. It refuses while something is running |
| Open MLflow and Airflow | `scripts/server.sh tools`. It needs the Session Manager plugin of AWS |
| Let another address in, or change the hours | Change `infra/terraform/stacks/server/terraform.tfvars`, then `plan` and `apply` |

A pipeline or a normal training that is running keeps the server on until it ends. A long training does not need the server. Whoever started them can stop them in Nexus.

### When something fails

| What you see | What to do |
|---|---|
| `install` or `check` says MISSING | Do what it says beside it, from the top |
| `install` says that something would be destroyed or replaced | It did nothing. If it was cut while it created things, AWS may have to make one again: run `plan`, read it with care, and `apply`. If you changed `organization`, write the old one again. In any other case, ask who looks after the code |
| "Error acquiring the state lock" | Someone else is running it. If nobody is, because it was cut: `terraform -chdir=infra/terraform/stacks/<STACK> force-unlock <ID>`, with the ID that it says |
| "There are changes without a commit" | What runs in AWS is always a commit. Commit them, or take them away |
| "Access denied" in `install`, `plan` or `apply` | The person of the account has to give that permission. Do not look for a way around it |
| The page says that Nexus is closed, inside the hours | `scripts/server.sh status`, then `scripts/server.sh on` |
| "403" when opening the page | Your address changed. Write the new one in `allowed_cidrs`, then `plan` and `apply` |
| `test` fails in "The voice and other two-way lines" | The private link of CloudFront does not take them. Only the microphone is lost: the rest can be used |
| `test` says that the API does not answer | `scripts/server.sh status`, and read its last lines. The first time, the private link can take 15 minutes; `install` waits for it |
| `test` fails in "Kubernetes is ready" or "The folder of S3" | No training can run. `scripts/server.sh status`, and then `scripts/server.sh publish`, which starts them again |
| `test` fails in a line that begins with "Nexus cannot" or "The code of people" | Let nobody train until it is corrected: the trainings are not as closed as they must be |
| A long training waits more than 15 minutes for its machine | `scripts/server.sh status`. AWS may have no machine of that size at that moment: it tries again every half minute |
| It did not turn off at night | `status` says what was running |

### Take it all away

This deletes the data, so a person decides it and does it. Wait until no training is running. In `infra/terraform/stacks/server`: take out the lines `prevent_destroy`, and write `deletion_protection = false` and `disable_api_termination = false`; empty all its buckets, also the old versions of the files, and the images; `plan` and `apply`; and then `terraform destroy` with the same files. The same in `mail` and `assistant`, without the first part. A last copy of the database stays, called `nexus-server-last`: delete it in the console if nobody needs it.

## C. What comes next

Only EKS, the Kubernetes that AWS looks after, with a group of machines for each kind of work. **It is not built yet.** [infrastructure.md](architecture/infrastructure.md) says when it is worth it and how to know that it is finished, and [costs.md](costs.md) what it costs. The trainings already run in Kubernetes and the files are already in S3, so those two parts move with settings, and not with new code.

To build a part with Copilot, ask for one line of a table each time. It already knows the rules of the project and the path of a change, which are in `.github/copilot-instructions.md`.
