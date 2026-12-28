# The files of Nexus: four buckets of the medallion, and one for the trainings that are running on the
# other machine. S3 Files shows each bucket as a folder, so the code reads and writes files, on one
# machine today and on many in EKS, and nothing has to move that day.

locals {
  # As in docs/architecture/medallion.md. The end of the name keeps it apart from any other account.
  file_buckets = {
    for level in ["bronze", "silver", "gold", "ml", "trainings"] :
    level => "${var.organization}-nexus-dev-${level}"
  }
}

resource "aws_s3_bucket" "files" {
  for_each         = local.file_buckets
  bucket           = "${each.value}-${var.aws_account_id}-${var.region}-an"
  bucket_namespace = "account-regional"
  tags             = { Level = each.key }
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket_public_access_block" "files" {
  for_each                = local.file_buckets
  bucket                  = aws_s3_bucket.files[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# S3 Files needs it. It is also the copy: what someone deletes by mistake is there for a week.
resource "aws_s3_bucket_versioning" "files" {
  for_each = local.file_buckets
  bucket   = aws_s3_bucket.files[each.key].id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "files" {
  for_each   = local.file_buckets
  bucket     = aws_s3_bucket.files[each.key].id
  depends_on = [aws_s3_bucket_versioning.files]
  rule {
    id     = "old-copies"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = each.key == "trainings" ? 1 : 7 }
    abort_incomplete_multipart_upload { days_after_initiation = 2 }
    expiration { expired_object_delete_marker = true }
  }
}

# --- What S3 Files may do with each bucket ------------------------------------------

data "aws_iam_policy_document" "files_who" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["elasticfilesystem.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [var.aws_account_id]
    }
    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:s3files:${var.region}:${var.aws_account_id}:file-system/*"]
    }
  }
}

data "aws_iam_policy_document" "files" {
  for_each = local.file_buckets
  statement {
    sid       = "TheBucket"
    actions   = ["s3:ListBucket", "s3:ListBucketVersions"]
    resources = [aws_s3_bucket.files[each.key].arn]
  }
  statement {
    sid       = "ItsFiles"
    actions   = ["s3:AbortMultipartUpload", "s3:DeleteObject*", "s3:GetObject*", "s3:List*", "s3:PutObject*"]
    resources = ["${aws_s3_bucket.files[each.key].arn}/*"]
  }
  # How it learns that something changed in the bucket.
  statement {
    sid = "ItsOwnRules"
    actions = [
      "events:PutRule", "events:DeleteRule", "events:EnableRule", "events:DisableRule",
      "events:PutTargets", "events:RemoveTargets",
    ]
    resources = ["arn:aws:events:*:*:rule/DO-NOT-DELETE-S3-Files*"]
    condition {
      test     = "StringEquals"
      variable = "events:ManagedBy"
      values   = ["elasticfilesystem.amazonaws.com"]
    }
  }
  statement {
    sid       = "ReadRules"
    actions   = ["events:DescribeRule", "events:ListRuleNamesByTarget", "events:ListRules", "events:ListTargetsByRule"]
    resources = ["arn:aws:events:*:*:rule/*"]
  }
}

resource "aws_iam_role" "files" {
  for_each           = local.file_buckets
  name               = "${local.name}-files-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.files_who.json
}

resource "aws_iam_role_policy" "files" {
  for_each = local.file_buckets
  name     = "its-bucket"
  role     = aws_iam_role.files[each.key].id
  policy   = data.aws_iam_policy_document.files[each.key].json
}

# --- The folders -------------------------------------------------------------------------

resource "aws_s3files_file_system" "this" {
  for_each   = local.file_buckets
  bucket     = aws_s3_bucket.files[each.key].arn
  role_arn   = aws_iam_role.files[each.key].arn
  tags       = { Name = "${local.name}-${each.key}" }
  depends_on = [aws_iam_role_policy.files, aws_s3_bucket_versioning.files]
}

# What nobody read for a week stays only in S3, which costs a tenth.
resource "aws_s3files_synchronization_configuration" "this" {
  for_each       = local.file_buckets
  file_system_id = aws_s3files_file_system.this[each.key].id
  expiration_data_rule { days_after_last_access = 7 }
  import_data_rule {
    prefix         = ""
    size_less_than = 131072
    trigger        = "ON_DIRECTORY_FIRST_ACCESS"
  }
}

resource "aws_security_group" "files" {
  name_prefix = "${local.name}-files-"
  description = "Only the two machines of Nexus come in"
  vpc_id      = aws_vpc.this.id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_ingress_rule" "files" {
  for_each                     = { server = aws_security_group.machine.id, long = aws_security_group.long.id }
  security_group_id            = aws_security_group.files.id
  referenced_security_group_id = each.value
  description                  = "Files, from the machine: ${each.key}"
  ip_protocol                  = "tcp"
  from_port                    = 2049
  to_port                      = 2049
}

resource "aws_s3files_mount_target" "this" {
  for_each        = local.file_buckets
  file_system_id  = aws_s3files_file_system.this[each.key].id
  subnet_id       = aws_subnet.machine.id
  security_groups = [aws_security_group.files.id]
}

# --- Who may open them ------------------------------------------------------------------------

data "aws_iam_policy_document" "open_files" {
  for_each = { server = keys(local.file_buckets), long = ["trainings"] }
  statement {
    sid       = "OpenTheFolders"
    actions   = ["s3files:ClientMount", "s3files:ClientWrite", "s3files:ClientRootAccess"]
    resources = [for level in each.value : aws_s3files_file_system.this[level].arn]
  }
  # Large files are read straight from the bucket.
  statement {
    sid       = "ReadLargeFiles"
    actions   = ["s3:GetObject", "s3:GetObjectVersion"]
    resources = [for level in each.value : "${aws_s3_bucket.files[level].arn}/*"]
  }
  statement {
    sid       = "ListThem"
    actions   = ["s3:ListBucket"]
    resources = [for level in each.value : aws_s3_bucket.files[level].arn]
  }
  statement {
    sid       = "FindTheFolders"
    actions   = ["elasticfilesystem:DescribeMountTargets", "s3files:ListMountTargets", "s3files:GetMountTarget", "ec2:DescribeAvailabilityZones"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "open_files" {
  for_each = { server = aws_iam_role.machine.id, long = aws_iam_role.long.id }
  name     = "files"
  role     = each.value
  policy   = data.aws_iam_policy_document.open_files[each.key].json
}
