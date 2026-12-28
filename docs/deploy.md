# Install Nexus, step by step

From an empty laptop of the company to Nexus running in AWS. For the person who installs it, alone or with GitHub Copilot.

**With Copilot:** open this repository in VS Code, open the chat in Agent mode, and write `/deploy-nexus`. It follows this page, runs the commands, and stops where a person has to decide.

| Part | What you get | What it costs |
|---|---|---|
| [A. On the laptop](#a-on-the-laptop) | Nexus complete, only for you | Nothing |
| [B. In AWS](#b-in-aws) | One server for the team, from Monday to Friday, 8:00 to 18:00 | About $75 a month for 10 people, with assistant and tax |
| [C. What comes next](#c-what-comes-next) | Long trainings, and later EKS | See [infrastructure.md](architecture/infrastructure.md) |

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

**It works when** you see the project "Credit card default" with its maps, pipelines, data and model. The assistant says that it is not connected: it needs step B.3 and the lines that go in `.env` ([how](../README.md#connect-it-on-your-computer)).

## B. In AWS

You need the AWS CLI version 2, Terraform 1.11 or newer, part A working, and permission in the account to create networks, machines, databases and roles.

### 1. Sign in

Name the profile `nexus-poc`, so that every command finds it. The region is `us-west-2`.

```bash
aws configure sso --profile nexus-poc      # or the way of your company
aws sts get-caller-identity --profile nexus-poc
```

**A person looks at the account number:** is it the one that the company gave you for this?

### 2. Prepare

```bash
scripts/server.sh prepare
```

It writes which account this is, in files that git ignores, and creates one private bucket where Terraform remembers what exists. Keep the file `infra/terraform/bootstrap/terraform.tfstate`.

### 3. The assistant and the mail

Both are separate, and Nexus also works without them.

- **Mail** is needed for people to create accounts on the server. Without it, only the sample people can enter.
- **The assistant** needs the agreement of the Claude model in Amazon Bedrock, accepted by a person in the console.

For each one, in `infra/terraform/stacks/mail` and `infra/terraform/stacks/assistant` (mail has a `terraform.tfvars.example` to copy to `terraform.tfvars` first):

```bash
terraform init -backend-config=../../backend.hcl
terraform plan -var-file=../../terraform.tfvars -out=saved.tfplan      # a person reads it
terraform apply saved.tfplan && rm saved.tfplan
terraform output -raw env                                              # the next step needs it
```

AWS then writes to the address of the mail: open that message and accept it. A new account only sends to addresses that accepted: write the others in `test_receivers`.

### 4. Choose

Write your choices in `infra/terraform/stacks/server/terraform.tfvars`, which `prepare` created:

| Setting | What to write |
|---|---|
| `allowed_cidrs` | The public addresses that can open Nexus. Yours: `curl -4 https://checkip.amazonaws.com`. For an office, ask the network team |
| `email_domains`, `organization` | The same as in `.env`. The second never changes once there is data |
| `alert_email` | Who hears about the spending and the problems |
| `assistant_role`, `mail_role`, `mail_from` | What step 3 printed: `NEXUS_ASSISTANT_ROLE`, `NEXUS_MAIL_ROLE` and `NEXUS_MAIL_FROM` |

### 5. Look at the plan, and say yes

```bash
scripts/server.sh check     # everything must say ok
scripts/server.sh plan      # what would be created: about 65 things, nothing changed nor destroyed
```

**A person reads the plan.** From here it costs money. Then **the person** runs this in a terminal, and writes `yes`:

```bash
scripts/server.sh apply     # about 20 minutes: the database and CloudFront are slow
```

AWS sends a message to `alert_email`: accept it, or the warnings do not arrive.

### 6. Publish and test

```bash
scripts/server.sh publish   # makes the images of this commit and starts them; the first time, about half an hour
scripts/server.sh test      # does it work, and is it closed to everyone else?
```

`publish` only takes what is in a commit. `test` must end with "Everything works". If one of its lines fails, stop and read [When something fails](#when-something-fails): do not let people in.

Open the address that it says, create your account, and add the sample project:

```bash
scripts/server.sh seed you@company.com
```

Without the mail of step 3 nobody can create an account yet: write no email there, and enter as the sample people. They, as `lucia@nexus.example`, use the password in Parameter Store, `/nexus-server/passwords/NEXUS_SEED_PASSWORD`.

### Every day

| To | Run |
|---|---|
| See if it is on, and what is running | `scripts/server.sh status` |
| Turn it on outside the hours | `scripts/server.sh on` |
| Keep it on some hours more | `scripts/server.sh stay 3` |
| Turn it off now, if nothing is running | `scripts/server.sh off` |
| Publish a new version | `scripts/server.sh publish`. It refuses while something is running |
| Open MLflow and Airflow | `scripts/server.sh tools`. It needs the Session Manager plugin of AWS |
| Let another address in, or change the hours | Change `terraform.tfvars`, then `plan` and `apply` |

A training or a pipeline that is running keeps the server on until it ends, up to 7 days (`longest_work_hours`). Whoever started it can stop it in Nexus.

### When something fails

| What you see | What to do |
|---|---|
| `check` says MISSING | Do what it says beside it, from the top |
| "Access denied" in `plan` or `apply` | The person of the account has to give that permission. Do not look for a way around it |
| The page says that Nexus is closed, inside the hours | `scripts/server.sh status`, then `scripts/server.sh on` |
| "403" when opening the page | Your address changed. Write the new one in `allowed_cidrs`, then `plan` and `apply` |
| `test` fails in "The voice and other two-way lines" | The private link of CloudFront does not take them. Only the microphone is lost: the rest can be used. Write it down for step C |
| `test` says that the API does not answer | Wait 15 minutes the first time: the private link is slow to begin. Then `status` |
| It did not turn off at night | `status` says what was running |

### Take it all away

This deletes the data, so a person decides it and does it. In `infra/terraform/stacks/server`: take out the two lines `prevent_destroy` and write `deletion_protection = false`; empty the two buckets and the images; `plan` and `apply`; and then `terraform destroy` with the same files. A last copy of the database stays, called `nexus-server-last`: delete it in the console if nobody needs it.

## C. What comes next

The steps are in [infrastructure.md](architecture/infrastructure.md), with what each one costs and how to know that it is finished. **They are not built yet.** To do one with Copilot, ask for one line of a table each time, as in: "Build *Progress that is saved*, of step 2 in docs/architecture/infrastructure.md". It already knows the rules of the project and the path of a change, which are in `.github/copilot-instructions.md`.
