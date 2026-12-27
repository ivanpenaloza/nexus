# What Nexus needs to send mail: the address it writes from, and a role that can only send from
# that address. Amazon SES costs nothing while nothing is sent.
#
# A new account of AWS is in the test mode of SES: 200 messages a day, and only to addresses that
# accepted a message from AWS. Leaving it is a request to AWS, best made with the domain of the
# company.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0" }
  }
  backend "s3" {
    key          = "mail/terraform.tfstate"
    use_lockfile = true
    # bucket, region and profile come from ../../backend.hcl
  }
}

provider "aws" {
  profile             = var.aws_profile
  region              = var.region
  allowed_account_ids = [var.aws_account_id]
  default_tags { tags = { Project = "nexus-poc", Environment = "shared", ManagedBy = "terraform" } }
}

locals {
  name = "nexus-poc-mail"
}

# AWS sends a message to each address, and it works once its owner accepts it.
resource "aws_sesv2_email_identity" "address" {
  for_each       = setunion([var.sender], var.test_receivers)
  email_identity = each.value
}

# --- The role ----------------------------------------------------------------

data "aws_iam_policy_document" "who" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.aws_account_id}:root"]
    }
  }
}

# In test mode SES also asks for permission on the address that receives, so the limit is who it
# is sent from.
data "aws_iam_policy_document" "what" {
  statement {
    sid       = "SendFromNexus"
    actions   = ["ses:SendEmail"]
    resources = ["arn:aws:ses:${var.region}:${var.aws_account_id}:identity/*"]
    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [var.sender]
    }
  }
}

resource "aws_iam_role" "mail" {
  name                 = local.name
  description          = "Nexus sends its mail from one address, nothing else"
  assume_role_policy   = data.aws_iam_policy_document.who.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "mail" {
  name   = "send"
  role   = aws_iam_role.mail.id
  policy = data.aws_iam_policy_document.what.json
}
