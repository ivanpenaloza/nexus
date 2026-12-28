# The machine, its disk of data, what it may do, and when it turns on. It turns itself off:
# deploy/server/nexus.sh looks every five minutes, and never does it while something is running.

data "aws_ssm_parameter" "system" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "this" {
  ami                         = data.aws_ssm_parameter.system.value
  instance_type               = var.machine_size
  subnet_id                   = aws_subnet.machine.id
  vpc_security_group_ids      = [aws_security_group.machine.id]
  iam_instance_profile        = aws_iam_instance_profile.machine.name
  associate_public_ip_address = true
  user_data = templatefile("${path.module}/first-boot.sh.tftpl", {
    name   = local.name
    region = var.region
    bucket = aws_s3_bucket.this["programs"].id
  })

  # Turning itself off only stops it: its disks stay.
  instance_initiated_shutdown_behavior = "stop"
  disable_api_termination              = true

  # One jump: the machine reads its permissions, and a container cannot.
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_type = "gp3"
    volume_size = 30
    encrypted   = true
  }
  tags = { Name = local.name }

  # A newer system is chosen on purpose, and not because AWS published one: see infrastructure.md.
  # While it is off it has no address, and without this Terraform would want to make it again.
  lifecycle { ignore_changes = [ami, user_data, associate_public_ip_address] }
}

# Apart from the disk of the system, so that the machine can be made again without losing anything.
resource "aws_ebs_volume" "data" {
  availability_zone = local.zones[0]
  size              = var.data_disk_gb
  type              = "gp3"
  encrypted         = true
  tags              = { Name = "${local.name}-data", Copies = local.name }
  lifecycle { prevent_destroy = true }
}

resource "aws_volume_attachment" "data" {
  device_name = "/dev/sdf"
  volume_id   = aws_ebs_volume.data.id
  instance_id = aws_instance.this.id
}

# --- A copy of the disk each day ----------------------------------------------

data "aws_iam_policy_document" "who" {
  for_each = toset(["ec2", "dlm", "scheduler"])
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["${each.key}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "copies" {
  name               = "${local.name}-copies"
  assume_role_policy = data.aws_iam_policy_document.who["dlm"].json
}

resource "aws_iam_role_policy_attachment" "copies" {
  role       = aws_iam_role.copies.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "data" {
  description        = "Files of Nexus - a copy each day - kept for a week"
  execution_role_arn = aws_iam_role.copies.arn
  policy_details {
    resource_types = ["VOLUME"]
    target_tags    = { Copies = local.name }
    schedule {
      name = "daily"
      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["23:30"] # UTC: at the end of the working day
      }
      retain_rule { count = 7 }
      copy_tags = true
    }
  }
}

# --- What the machine may do ----------------------------------------------------

data "aws_iam_policy_document" "machine" {
  statement {
    sid       = "ReadItsPrograms"
    actions   = ["s3:GetObject", "s3:ListBucket"]
    resources = [aws_s3_bucket.this["programs"].arn, "${aws_s3_bucket.this["programs"].arn}/*"]
  }
  statement {
    sid       = "SignInToTheImages"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"] # this action cannot be limited to one resource
  }
  statement {
    sid       = "ReadTheImages"
    actions   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"]
    resources = [aws_ecr_repository.this.arn]
  }
  statement {
    sid     = "ReadItsPasswordsAndSettings"
    actions = ["ssm:GetParametersByPath"]
    resources = [
      "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter/${local.name}",
      "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter/${local.name}/*",
      "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter/${local.name}-cluster",
      "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter/${local.name}-cluster/*",
    ]
  }
  statement {
    sid       = "TurnOnTheMachineOfTheLongTrainings"
    actions   = ["ec2:StartInstances"]
    resources = [aws_instance.long.arn]
  }
  statement {
    sid       = "SeeIfItIsOn"
    actions   = ["ec2:DescribeInstances"]
    resources = ["*"] # this action cannot be limited to one resource
  }
  statement {
    sid       = "TurnTheDatabaseOnAndOff"
    actions   = ["rds:DescribeDBInstances", "rds:StartDBInstance", "rds:StopDBInstance"]
    resources = [aws_db_instance.this.arn]
  }
  dynamic "statement" {
    for_each = length(local.lent_roles) > 0 ? [1] : []
    content {
      sid       = "AssistantAndMail"
      actions   = ["sts:AssumeRole"]
      resources = local.lent_roles
    }
  }
}

locals {
  lent_roles = compact([var.assistant_role, var.mail_role])
}

resource "aws_iam_role" "machine" {
  name               = "${local.name}-machine"
  assume_role_policy = data.aws_iam_policy_document.who["ec2"].json
}

resource "aws_iam_role_policy" "machine" {
  name   = "nexus"
  role   = aws_iam_role.machine.id
  policy = data.aws_iam_policy_document.machine.json
}

# Whoever looks after the machine enters with Session Manager. There is no SSH.
resource "aws_iam_role_policy_attachment" "machine" {
  role       = aws_iam_role.machine.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "machine" {
  name = "${local.name}-machine"
  role = aws_iam_role.machine.name
}

# --- Turn it on ------------------------------------------------------------------

data "aws_iam_policy_document" "turn_on" {
  statement {
    actions   = ["ec2:StartInstances"]
    resources = [aws_instance.this.arn]
  }
}

resource "aws_iam_role" "turn_on" {
  name               = "${local.name}-turn-on"
  assume_role_policy = data.aws_iam_policy_document.who["scheduler"].json
}

resource "aws_iam_role_policy" "turn_on" {
  name   = "start"
  role   = aws_iam_role.turn_on.id
  policy = data.aws_iam_policy_document.turn_on.json
}

# The machine turns on the database, and waits for it.
resource "aws_scheduler_schedule" "turn_on" {
  name                         = "${local.name}-turn-on"
  schedule_expression          = var.turn_on
  schedule_expression_timezone = var.timezone
  flexible_time_window { mode = "OFF" }
  target {
    arn      = "arn:aws:scheduler:::aws-sdk:ec2:startInstances"
    role_arn = aws_iam_role.turn_on.arn
    input    = jsonencode({ InstanceIds = [aws_instance.this.id] })
  }
}

# --- When something goes wrong ------------------------------------------------------

resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

resource "aws_sns_topic_subscription" "alerts" {
  count     = var.alert_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# AWS already moves the machine to other hardware by itself. This is for a system that hangs.
resource "aws_cloudwatch_metric_alarm" "hangs" {
  alarm_name          = "${local.name}-does-not-answer"
  alarm_description   = "The machine of Nexus does not answer, so AWS starts it again"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed_Instance"
  dimensions          = { InstanceId = aws_instance.this.id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching" # it is off
  alarm_actions       = ["arn:aws:automate:${var.region}:ec2:reboot", aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "database_room" {
  alarm_name          = "${local.name}-database-is-full"
  alarm_description   = "Less than 3 GB are left in the database"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.this.identifier }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 3
  threshold           = 3 * 1024 * 1024 * 1024
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_budgets_budget" "monthly" {
  count        = var.alert_email == "" ? 0 : 1
  name         = "${local.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  dynamic "notification" {
    for_each = [50, 80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}
