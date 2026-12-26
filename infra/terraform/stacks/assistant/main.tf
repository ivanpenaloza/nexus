# What the assistant of Nexus needs: a role that can only talk to its Claude models and to
# Amazon Transcribe, what was chosen for it, and the list of technical terms. Nothing here costs
# money while nobody asks.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0" }
  }
  backend "s3" {
    key          = "assistant/terraform.tfstate"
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
  name      = "nexus-poc-assistant"
  languages = { es = "es-US", en = "en-US" }
  path      = "/nexus-poc/assistant"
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

# Each profile sends a question to one of its regions, so the model is allowed in all of them.
data "aws_iam_policy_document" "what" {
  statement {
    sid     = "AskClaude"
    actions = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]
    resources = concat(
      [for model in var.models : "arn:aws:bedrock:${var.region}:${var.aws_account_id}:inference-profile/us.${model}"],
      [for model in var.models : "arn:aws:bedrock:us-*::foundation-model/${model}"],
    )
  }
  statement {
    sid       = "WriteDownSpeech"
    actions   = ["transcribe:StartStreamTranscription"]
    resources = ["*"] # this action cannot be limited to one resource
  }
  statement {
    sid     = "ReadItsChoices"
    actions = ["ssm:GetParametersByPath"]
    resources = [
      "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter${local.path}",
      "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter${local.path}/*",
    ]
  }
}

resource "aws_iam_role" "assistant" {
  name                 = local.name
  description          = "The assistant of Nexus: two Claude models and speech, nothing else"
  assume_role_policy   = data.aws_iam_policy_document.who.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "assistant" {
  name   = "ask-and-listen"
  role   = aws_iam_role.assistant.id
  policy = data.aws_iam_policy_document.what.json
}

# --- What was chosen -----------------------------------------------------------

# Nexus reads them again every five minutes, so a change needs no restart. Whoever looks after the
# assistant changes them in AWS, and Terraform leaves what they wrote. They are not secrets.
resource "aws_ssm_parameter" "choices" {
  for_each = {
    model               = { value = "us.${var.model}", what = "The Claude model that answers" }
    second-model        = { value = "none", what = "Answers when the first one declines, or none" }
    region              = { value = var.region, what = "Where Bedrock and Transcribe are used" }
    daily-questions     = { value = "100", what = "The most questions of each person in a day" }
    remembered-messages = { value = "30", what = "How many messages of a chat it reads again with each question, up to 100" }
    speech              = { value = "true", what = "Whether the microphone is on: true or false" }
    speech-vocabulary   = { value = join(",", sort([for each in aws_transcribe_vocabulary.words : each.vocabulary_name])), what = "Lists of technical terms of Transcribe" }
  }
  name        = "${local.path}/${each.key}"
  description = each.value.what
  type        = "String"
  value       = each.value.value
  lifecycle { ignore_changes = [value] }
}

# --- Technical terms -----------------------------------------------------------

# Transcribe reads its lists of words from a bucket. They have no names of customers or people.
resource "aws_s3_bucket" "words" {
  bucket = "${local.name}-${var.aws_account_id}"
}

resource "aws_s3_bucket_public_access_block" "words" {
  bucket                  = aws_s3_bucket.words.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_object" "words" {
  for_each     = local.languages
  bucket       = aws_s3_bucket.words.id
  key          = "words-${each.key}-${filemd5("${path.module}/words-${each.key}.txt")}.txt"
  source       = "${path.module}/words-${each.key}.txt"
  content_type = "text/plain"
  depends_on   = [aws_s3_bucket_public_access_block.words]
}

resource "aws_transcribe_vocabulary" "words" {
  for_each            = local.languages
  vocabulary_name     = "nexus-${each.key}"
  language_code       = each.value
  vocabulary_file_uri = "s3://${aws_s3_bucket.words.id}/${aws_s3_object.words[each.key].key}"
}
