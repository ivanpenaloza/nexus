---
name: deploy-nexus
description: Installs Nexus step by step, on this computer with Docker and then in AWS with one command (Terraform, K3s and a machine for long trainings), following docs/deploy.md. Use it to install Nexus on a new laptop, to create or update its server in AWS, or to find out why an installation does not work.
argument-hint: "laptop, aws, or nothing to see where you are"
disable-model-invocation: true
---

# Install Nexus

The steps, the commands and what to do when one fails are in `docs/deploy.md`. Read all of it before the first command. Follow it in its order, and do not invent other steps.

## How to work

1. **See where the person is.** Look, without changing anything: does `.env` exist, does `curl -s http://localhost:8180/api/health` answer, what does `scripts/check-computer.sh` say, and for AWS, what does `scripts/server.sh check` say? Then say in two lines what is done and what comes next. Begin at the first step that is missing.
2. **Do one step at a time.** Say what it does in one short sentence, run it, and check its result with what the page says before the next one.
3. **Run what is slow in the background**, and tell the person how it goes. `scripts/dev.sh` never ends: give it a terminal of its own, and leave it running.
4. **In AWS, one command does everything**: `scripts/server.sh install`. The person runs it in their own terminal, because it asks them questions and a yes. Your part is before and after: that part A works, that they are signed in, that everything is in a commit, and to explain what it says. If it stops, find out why, correct it, and ask them to run it again: it goes on where it was.
5. **If something fails**, look for it in "When something fails", and in the text of the error. Try again only after changing something. After two tries, stop and tell the person what happened, with the exact error.
6. **At the end of each part**, say what works, what does not, and the address to open. After part B, also what only a person can do: the table of step B.3.

## Where you stop, always

Ask, and wait for the answer:

- before part B, whether they want to go on: from there it can cost money;
- after `aws sts get-caller-identity`, whether that account is the right one;
- before `install`, whether they know the answers that it asks for: the table of step B.2. They write them in the terminal, not in the chat;
- when `install` says that something would be destroyed or replaced. Say what it is, and why, before anything else.

**`scripts/server.sh install`, `prepare` and `apply` are run by the person, in their own terminal.** They ask for a yes that you must not write. You can run `check`, `plan`, `publish`, `test`, `status` and `seed`. `account` lets a person in without a code: only when the person who installs asks for it. After a `plan`, say how many things would be created, changed and destroyed, and the price that it says: about $85 a month for 10 people, explained in `docs/costs.md`. Never run `terraform apply` or `terraform destroy` in another way, nor `-auto-approve`.

## Never

- Never write in git, in the chat or in a file of the repository a password, a key, an account number, an address of a person or the name of the company. Those go in `.env` and in the `terraform.tfvars` files, which git ignores. `install` writes the second ones. Do not print them either.
- Never run `scripts/dev.sh --reset`: it deletes all the data.
- Never turn off the verification of certificates, open a port to the internet, or widen `allowed_cidrs` to make something work.
- Never upload data of real customers.
- Never write in `roles.auto.tfvars`, nor copy a role by hand: `plan` and `install` write it.
- Never change code to go around an error of the installation. If the code is wrong, say it, and correct it in a branch, by the path of "Git" in `.github/copilot-instructions.md`.
