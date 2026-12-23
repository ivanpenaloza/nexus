# Nexus POC infrastructure

Everything in AWS is created by the Terraform in this folder. Nothing is created by hand in the console.

## What gets created

| Stack | Folder | Contents |
|---|---|---|
| Bootstrap | `bootstrap/` | The S3 bucket that holds Terraform state |
| Shared | `stacks/shared/` | VPC, internal load balancer, outside-hours page, ECR, CodeCommit, CodeBuild, CodePipeline, cost alarm |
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

3. Create the shared stack. Add `-var budget_email=you@example.com` to receive cost alarms.

   ```bash
   cd ../stacks/shared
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

## Opening the app

```bash
cd envs/dev
terraform output url
terraform output gate_user
terraform output -raw gate_password
```

The browser asks for that user and password. Michelangelo ships with its own sign-in switched off, and anyone who reaches it can run pipelines, so this shared password is the only protection until OIDC sign-in is configured in the Helm values (`apiserver.auth`).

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
