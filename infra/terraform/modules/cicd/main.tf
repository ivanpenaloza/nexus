# Repository, the pull-request test gate, and one deploy pipeline per environment.
#
#   feature/* or fix/*  --PR-->  develop  --pipeline-->  dev
#   develop             --PR-->  main     --pipeline-->  prod
#
# A pull request can be merged only after the test build approves it, and a pipeline
# stops before deploying if its own test stage fails.

terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0" }
  }
}

locals {
  protected_refs = [for b in values(var.branches) : "refs/heads/${b}"]
  # Branch protection and the pull-request test gate stay when the pipelines are off.
  pipelines = var.pipelines_enabled ? var.branches : {}
  projects  = toset(["pr-tests", "test", "build", "deploy"])
  log_arn   = "arn:aws:logs:${var.region}:${var.aws_account_id}:log-group:/aws/codebuild/${var.name}-*"
}

resource "aws_codecommit_repository" "this" {
  repository_name = "nexus"
  description     = "Nexus POC: Michelangelo, KPI service and infrastructure"
}

resource "aws_s3_bucket" "artifacts" {
  bucket        = "${var.name}-pipeline-artifacts-${var.aws_account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "artifacts" {
  bucket                  = aws_s3_bucket.artifacts.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  rule {
    id     = "expire"
    status = "Enabled"
    filter {}
    expiration { days = 14 }
  }
}

# --- Roles ----------------------------------------------------------------------

data "aws_iam_policy_document" "assume" {
  for_each = toset(["codebuild", "codepipeline", "events"])
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["${each.key}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "codebuild" {
  for_each           = local.projects
  name               = "${var.name}-codebuild-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.assume["codebuild"].json
}

data "aws_iam_policy_document" "codebuild_base" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [local.log_arn, "${local.log_arn}:*"]
  }
  statement {
    sid       = "Artifacts"
    actions   = ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject", "s3:GetBucketLocation"]
    resources = [aws_s3_bucket.artifacts.arn, "${aws_s3_bucket.artifacts.arn}/*"]
  }
}

resource "aws_iam_role_policy" "codebuild_base" {
  for_each = local.projects
  name     = "base"
  role     = aws_iam_role.codebuild[each.key].id
  policy   = data.aws_iam_policy_document.codebuild_base.json
}

data "aws_iam_policy_document" "pr_tests" {
  statement {
    sid = "ReadAndApprove"
    actions = [
      "codecommit:GitPull",
      "codecommit:GetPullRequest",
      "codecommit:UpdatePullRequestApprovalState",
      "codecommit:PostCommentForPullRequest",
    ]
    resources = [aws_codecommit_repository.this.arn]
  }
}

resource "aws_iam_role_policy" "pr_tests" {
  name   = "pull-requests"
  role   = aws_iam_role.codebuild["pr-tests"].id
  policy = data.aws_iam_policy_document.pr_tests.json
}

data "aws_iam_policy_document" "build" {
  statement {
    sid       = "RegistryLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid = "PushImages"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:CompleteLayerUpload",
      "ecr:DescribeImages",
      "ecr:GetDownloadUrlForLayer",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
    ]
    resources = var.ecr_repository_arns
  }
}

resource "aws_iam_role_policy" "build" {
  name   = "registry"
  role   = aws_iam_role.codebuild["build"].id
  policy = data.aws_iam_policy_document.build.json
}

# Kubernetes permissions for this role come from an EKS access entry in each environment.
data "aws_iam_policy_document" "deploy" {
  statement {
    sid       = "FindCluster"
    actions   = ["eks:DescribeCluster"]
    resources = [for e in var.environments : "arn:aws:eks:${var.region}:${var.aws_account_id}:cluster/${var.name}-${e}"]
  }
}

resource "aws_iam_role_policy" "deploy" {
  name   = "clusters"
  role   = aws_iam_role.codebuild["deploy"].id
  policy = data.aws_iam_policy_document.deploy.json
}

# --- Build projects ---------------------------------------------------------------

resource "aws_codebuild_project" "this" {
  for_each      = local.projects
  name          = "${var.name}-${each.key}"
  service_role  = aws_iam_role.codebuild[each.key].arn
  build_timeout = 45

  artifacts {
    type = each.key == "pr-tests" ? "NO_ARTIFACTS" : "CODEPIPELINE"
  }

  environment {
    type            = "LINUX_CONTAINER"
    image           = var.build_image
    compute_type    = each.key == "deploy" ? "BUILD_GENERAL1_SMALL" : "BUILD_GENERAL1_MEDIUM"
    privileged_mode = each.key == "build"

    environment_variable {
      name  = "AWS_ACCOUNT_ID"
      value = var.aws_account_id
    }
    environment_variable {
      name  = "CLUSTER_PREFIX"
      value = var.name
    }
  }

  source {
    type      = each.key == "pr-tests" ? "CODECOMMIT" : "CODEPIPELINE"
    location  = each.key == "pr-tests" ? aws_codecommit_repository.this.clone_url_http : null
    buildspec = "deploy/buildspec-${each.key == "pr-tests" ? "test" : each.key}.yml"
  }
}

# --- Pull-request gate --------------------------------------------------------------

resource "aws_codecommit_approval_rule_template" "tests" {
  name        = "${var.name}-tests-must-pass"
  description = "A pull request into a protected branch needs the approval of the automated test build"
  content = jsonencode({
    Version               = "2018-11-08"
    DestinationReferences = local.protected_refs
    Statements = [{
      Type                    = "Approvers"
      NumberOfApprovalsNeeded = 1
      ApprovalPoolMembers     = ["arn:aws:sts::${var.aws_account_id}:assumed-role/${aws_iam_role.codebuild["pr-tests"].name}/*"]
    }]
  })
}

resource "aws_codecommit_approval_rule_template_association" "tests" {
  approval_rule_template_name = aws_codecommit_approval_rule_template.tests.name
  repository_name             = aws_codecommit_repository.this.repository_name
}

resource "aws_iam_role" "events" {
  name               = "${var.name}-cicd-events"
  assume_role_policy = data.aws_iam_policy_document.assume["events"].json
}

data "aws_iam_policy_document" "events" {
  statement {
    actions   = ["codebuild:StartBuild"]
    resources = [aws_codebuild_project.this["pr-tests"].arn]
  }
  dynamic "statement" {
    for_each = length(local.pipelines) > 0 ? [1] : []
    content {
      actions   = ["codepipeline:StartPipelineExecution"]
      resources = [for p in aws_codepipeline.this : p.arn]
    }
  }
}

resource "aws_iam_role_policy" "events" {
  role   = aws_iam_role.events.id
  policy = data.aws_iam_policy_document.events.json
}

resource "aws_cloudwatch_event_rule" "pull_request" {
  name        = "${var.name}-pull-request-tests"
  description = "Run the tests whenever a pull request into a protected branch is opened or updated"
  event_pattern = jsonencode({
    source      = ["aws.codecommit"]
    detail-type = ["CodeCommit Pull Request State Change"]
    resources   = [aws_codecommit_repository.this.arn]
    detail = {
      event                = ["pullRequestCreated", "pullRequestSourceBranchUpdated"]
      destinationReference = local.protected_refs
    }
  })
}

resource "aws_cloudwatch_event_target" "pull_request" {
  rule     = aws_cloudwatch_event_rule.pull_request.name
  arn      = aws_codebuild_project.this["pr-tests"].arn
  role_arn = aws_iam_role.events.arn

  input_transformer {
    input_paths = {
      pr       = "$.detail.pullRequestId"
      revision = "$.detail.revisionId"
      commit   = "$.detail.sourceCommit"
    }
    input_template = <<-JSON
      {
        "sourceVersion": <commit>,
        "environmentVariablesOverride": [
          {"name": "PULL_REQUEST_ID", "value": <pr>, "type": "PLAINTEXT"},
          {"name": "PULL_REQUEST_REVISION_ID", "value": <revision>, "type": "PLAINTEXT"}
        ]
      }
    JSON
  }
}

# --- Deploy pipelines ------------------------------------------------------------------

resource "aws_iam_role" "codepipeline" {
  name               = "${var.name}-codepipeline"
  assume_role_policy = data.aws_iam_policy_document.assume["codepipeline"].json
}

data "aws_iam_policy_document" "codepipeline" {
  statement {
    sid       = "Artifacts"
    actions   = ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject", "s3:GetBucketLocation", "s3:ListBucket"]
    resources = [aws_s3_bucket.artifacts.arn, "${aws_s3_bucket.artifacts.arn}/*"]
  }
  statement {
    sid = "Source"
    actions = [
      "codecommit:GetBranch",
      "codecommit:GetCommit",
      "codecommit:GetRepository",
      "codecommit:GetUploadArchiveStatus",
      "codecommit:UploadArchive",
      "codecommit:CancelUploadArchive",
    ]
    resources = [aws_codecommit_repository.this.arn]
  }
  statement {
    sid       = "Builds"
    actions   = ["codebuild:StartBuild", "codebuild:BatchGetBuilds"]
    resources = [for k in ["test", "build", "deploy"] : aws_codebuild_project.this[k].arn]
  }
}

resource "aws_iam_role_policy" "codepipeline" {
  role   = aws_iam_role.codepipeline.id
  policy = data.aws_iam_policy_document.codepipeline.json
}

resource "aws_codepipeline" "this" {
  for_each       = local.pipelines
  name           = "${var.name}-${each.key}"
  role_arn       = aws_iam_role.codepipeline.arn
  pipeline_type  = "V2"
  execution_mode = "QUEUED"

  artifact_store {
    type     = "S3"
    location = aws_s3_bucket.artifacts.bucket
  }

  stage {
    name = "Source"
    action {
      name             = "Source"
      category         = "Source"
      owner            = "AWS"
      provider         = "CodeCommit"
      version          = "1"
      namespace        = "Source"
      output_artifacts = ["source"]
      configuration = {
        RepositoryName       = aws_codecommit_repository.this.repository_name
        BranchName           = each.value
        PollForSourceChanges = "false"
      }
    }
  }

  # Nothing below runs unless every test passes.
  stage {
    name = "Test"
    action {
      name            = "Test"
      category        = "Build"
      owner           = "AWS"
      provider        = "CodeBuild"
      version         = "1"
      input_artifacts = ["source"]
      configuration   = { ProjectName = aws_codebuild_project.this["test"].name }
    }
  }

  stage {
    name = "Build"
    action {
      name            = "Images"
      category        = "Build"
      owner           = "AWS"
      provider        = "CodeBuild"
      version         = "1"
      input_artifacts = ["source"]
      configuration = {
        ProjectName = aws_codebuild_project.this["build"].name
        EnvironmentVariables = jsonencode([
          { name = "IMAGE_TAG", value = "#{Source.CommitId}", type = "PLAINTEXT" },
        ])
      }
    }
  }

  stage {
    name = "Deploy"
    action {
      name            = "Deploy"
      category        = "Build"
      owner           = "AWS"
      provider        = "CodeBuild"
      version         = "1"
      input_artifacts = ["source"]
      configuration = {
        ProjectName = aws_codebuild_project.this["deploy"].name
        EnvironmentVariables = jsonencode([
          { name = "IMAGE_TAG", value = "#{Source.CommitId}", type = "PLAINTEXT" },
          { name = "TARGET_ENV", value = each.key, type = "PLAINTEXT" },
        ])
      }
    }
  }
}

resource "aws_cloudwatch_event_rule" "branch" {
  for_each    = local.pipelines
  name        = "${var.name}-${each.key}-pipeline"
  description = "Start the ${each.key} pipeline when ${each.value} changes"
  event_pattern = jsonencode({
    source      = ["aws.codecommit"]
    detail-type = ["CodeCommit Repository State Change"]
    resources   = [aws_codecommit_repository.this.arn]
    detail = {
      event         = ["referenceCreated", "referenceUpdated"]
      referenceType = ["branch"]
      referenceName = [each.value]
    }
  })
}

resource "aws_cloudwatch_event_target" "branch" {
  for_each = local.pipelines
  rule     = aws_cloudwatch_event_rule.branch[each.key].name
  arn      = aws_codepipeline.this[each.key].arn
  role_arn = aws_iam_role.events.arn
}

# --- No direct pushes to protected branches ------------------------------------------------
# Add every person who works on the repository to this group. Changes then reach
# develop and main only through pull requests, which need the test approval above.

data "aws_iam_policy_document" "protect_branches" {
  statement {
    sid    = "NoDirectChangesToProtectedBranches"
    effect = "Deny"
    actions = [
      "codecommit:GitPush",
      "codecommit:DeleteBranch",
      "codecommit:PutFile",
      "codecommit:CreateCommit",
      "codecommit:MergeBranchesByFastForward",
      "codecommit:MergeBranchesBySquash",
      "codecommit:MergeBranchesByThreeWay",
    ]
    resources = [aws_codecommit_repository.this.arn]
    condition {
      test     = "StringEqualsIfExists"
      variable = "codecommit:References"
      values   = local.protected_refs
    }
    condition {
      test     = "Null"
      variable = "codecommit:References"
      values   = ["false"]
    }
  }
  statement {
    sid    = "NoBypassingTheTestApproval"
    effect = "Deny"
    actions = [
      "codecommit:OverridePullRequestApprovalRules",
      "codecommit:DisassociateApprovalRuleTemplateFromRepository",
      "codecommit:DeletePullRequestApprovalRule",
    ]
    resources = [aws_codecommit_repository.this.arn]
  }
}

resource "aws_iam_policy" "protect_branches" {
  name   = "${var.name}-protect-branches"
  policy = data.aws_iam_policy_document.protect_branches.json
}

resource "aws_iam_group" "developers" {
  name = "${var.name}-developers"
}

resource "aws_iam_group_policy_attachment" "protect_branches" {
  group      = aws_iam_group.developers.name
  policy_arn = aws_iam_policy.protect_branches.arn
}

output "repository_name" { value = aws_codecommit_repository.this.repository_name }
output "clone_url_http" { value = aws_codecommit_repository.this.clone_url_http }
output "deploy_role_arn" { value = aws_iam_role.codebuild["deploy"].arn }
output "developers_group" { value = aws_iam_group.developers.name }
