# Nexus POC infrastructure

**To put Nexus in AWS, run `scripts/server.sh install`, as [docs/deploy.md](../../docs/deploy.md) says.** It runs the Terraform of the first three parts of this table, in order, and nothing else of this file is needed for it. All of it costs about $85 a month for 10 people: [docs/costs.md](../../docs/costs.md) has each part.

| In use | What it is |
|---|---|
| `bootstrap/` | The bucket where Terraform remembers |
| `stacks/assistant/`, `stacks/mail/` | The roles of the assistant and of the mail. Both are optional |
| `stacks/server/` | Nexus: its own network, the server with K3s, the machine of the long trainings, the database, the files in S3, CloudFront, the hours and the warnings |
| `stacks/shared/` | Today, only the repository and the tests of the pull requests |

Three files have what is only of one account, and git ignores them:

| File | Who writes it |
|---|---|
| `terraform.tfvars` and `backend.hcl`, here | `server.sh prepare`: the account and the bucket |
| `terraform.tfvars` in each stack | `server.sh prepare`, with your answers. Change them there. A stack of the assistant or the mail without this file is not connected |
| `stacks/server/roles.auto.tfvars` | `server.sh plan`, with what the assistant and the mail give to the server. Never by hand: a role of your own goes in `terraform.tfvars` of the server, and then that stack is left alone |

**The rest of this file describes the earlier proof of concept on EKS** (`envs/`, `modules/` and most of `stacks/shared/`). It is not deployed.

Everything in AWS is created by the Terraform in this folder. Nothing is created by hand in the console.

## What gets created

| Stack | Folder | Contents |
|---|---|---|
| Bootstrap | `bootstrap/` | The S3 bucket that holds Terraform state |
| Shared | `stacks/shared/` | VPC, internal load balancer, firewall (allowed addresses), outside-hours page, ECR, CodeCommit, CodeBuild, CodePipeline, cost alarm |
| Dev | `envs/dev/` | EKS cluster `nexus-poc-dev`, its node schedule, routing and CloudFront distribution |
| Prod | `envs/prod/` | The same for `nexus-poc-prod` |

All regional resources go to `us-west-2`. CloudFront, IAM and the budget are global services.

Each cluster has one node, which exists only Monday to Friday. It starts at 7:45 a.m. and stops at 6:00 p.m. (Mexico City time), so the service is ready by 8:00. Outside those hours CloudFront shows a "not available right now" page. The EKS control planes and the load balancer cannot be paused.

## One-time setup

You need Terraform 1.11 or later, the AWS CLI, and a CLI profile for the dedicated POC account.

1. Copy the two example files and fill in the account ID and profile name:

   ```bash
   cd infra/terraform
   cp backend.hcl.example backend.hcl
   cp account.tfvars.example terraform.tfvars
   ```

   Both copies are ignored by git. Every stack refuses to run against any account other than the one in `terraform.tfvars`.

2. Create the state bucket:

   ```bash
   cd bootstrap
   terraform init
   terraform apply -var-file=../terraform.tfvars
   ```

3. Create the shared stack. First say which addresses may open the app: copy `terraform.tfvars.example` to `terraform.tfvars` in `stacks/shared/` and put your public IPv4 address in `allowed_cidrs`.

   ```bash
   cd ../stacks/shared
   cp terraform.tfvars.example terraform.tfvars   # then edit it
   terraform init -backend-config=../../backend.hcl
   terraform apply -var-file=../../terraform.tfvars
   ```

4. Create each environment. `state_bucket` is the bucket name printed by step 2.

   ```bash
   cd ../../envs/dev
   terraform init -backend-config=../../backend.hcl
   terraform apply -var-file=../../terraform.tfvars -var state_bucket=nexus-poc-tfstate-<ACCOUNT_ID>
   ```

   Repeat in `envs/prod`. Creating an EKS cluster takes about 15 minutes.

5. Push the repository to CodeCommit. The address is the `codecommit_clone_url_grc` output of the shared stack and needs the `git-remote-codecommit` helper.

   ```bash
   git remote add aws <codecommit_clone_url_grc>
   git push aws main develop
   ```

   Pushing `develop` starts the dev pipeline and pushing `main` starts the prod pipeline. Each one tests, builds the images, and installs everything in its cluster.

6. Add every person who works on the repository to the IAM group `nexus-poc-developers`. Members cannot push to `develop` or `main` directly and cannot override the test approval.

## Pausing: nothing deployed, almost no cost

While the platform is built and tested on a developer's computer, nothing needs to run in AWS.

1. Destroy each environment that exists: `terraform destroy` in `envs/dev` (and `envs/prod`), with the same arguments as `apply`.
2. In `stacks/shared/terraform.tfvars` set `deployed = false` and apply the shared stack. This removes the load balancer, the firewall and the deploy pipelines.

What stays: the repository, the pull-request test gate, branch protection, the network and the image registries. Pull requests are still tested before they can be merged; merging no longer starts a deploy.

To come back, set `deployed = true`, apply the shared stack, then apply the environments.

## Opening the app

```bash
cd envs/dev
terraform output url
```

There are two locks:

- **Firewall.** A WAF in front of CloudFront lets through only the addresses in `allowed_cidrs` (`stacks/shared/terraform.tfvars`). Anyone else gets a 403 and never reaches the cluster. The load balancer itself has no public address, so CloudFront is the only way in.
- **Log in.** The app opens on its landing page, where people log in or create an account with a user and a password. Accounts are kept in the cluster's MySQL database (see `michelangelo/go/accounts`). The log in decides who enters the UI; it does not check calls made straight to the API.

If your address changes (most home and many office connections change it from time to time), you will get a 403. Update `allowed_cidrs` and run `terraform apply` in `stacks/shared`; it takes about a minute. The firewall reads IPv4 addresses, so the distributions have IPv6 switched off.

## Connecting to the cluster

`kubectl` talks to each cluster's API endpoint, signed in with your AWS profile. Run the command Terraform prints, once per cluster:

```bash
cd envs/dev
$(terraform output -raw kubeconfig_command) --profile nexus-poc
kubectl --context nexus-poc-dev get nodes
```

The identity that ran `terraform apply` is cluster administrator. The deploy pipeline has its own administrator entry. To give someone else access, add an `aws_eks_access_entry` for their IAM role in `modules/environment/eks.tf`.

Outside service hours the cluster has no node: `kubectl` still connects, but `get nodes` is empty and pods stay pending.

The API endpoint accepts connections from any address and rejects any request not signed by an allowed AWS identity. It is not limited to your address because the deploy pipeline connects from AWS addresses that are not fixed. To limit it anyway, set `api_public_access_cidrs` on the `environment` module; deploys then have to run from an allowed address.

## Day-to-day flow

1. Work on `feature/ip70574/<name>` or `fix/ip70574/<name>` and push the branch.
2. Open a pull request into `develop`. The test build runs and, if everything passes, approves the pull request. It cannot be merged without that approval.
3. Merging starts the dev pipeline: test, build, deploy to dev.
4. Open a pull request from `develop` into `main`. The same gate applies, and merging deploys to prod.

A deploy needs the cluster's node, so a pipeline that reaches its deploy stage outside service hours fails there. Retry that stage the next morning.

Run the same checks locally with `scripts/ci-test.sh`.

## Changing the schedule or node size

Set these on the `environment` module in `envs/<env>/main.tf`: `schedule_start`, `schedule_stop`, `schedule_timezone`, `node_instance_type`. Michelangelo needs at least 12 GiB of memory on the node.

To bring a node up outside the schedule:

```bash
aws eks update-nodegroup-config --cluster-name nexus-poc-dev --nodegroup-name main \
  --scaling-config minSize=0,maxSize=1,desiredSize=1
```

## Removing everything

Destroy in reverse order: `envs/prod`, `envs/dev`, `stacks/shared`, then `bootstrap`. The database and object-store volumes use a `Retain` policy, so delete any remaining EBS volumes tagged for the clusters afterwards, or they keep costing money.
