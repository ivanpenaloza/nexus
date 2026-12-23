# One-time setup: the S3 bucket that holds Terraform state for every other stack.
# Its own state stays local (bootstrap/terraform.tfstate); keep that file safe.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0" }
  }
}

variable "aws_profile" { type = string }
variable "aws_account_id" { type = string }
variable "region" {
  type    = string
  default = "us-west-2"
}

provider "aws" {
  profile             = var.aws_profile
  region              = var.region
  allowed_account_ids = [var.aws_account_id]
  default_tags { tags = { Project = "nexus-poc", ManagedBy = "terraform" } }
}

resource "aws_s3_bucket" "state" {
  bucket = "nexus-poc-tfstate-${var.aws_account_id}"
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

output "state_bucket" { value = aws_s3_bucket.state.bucket }
