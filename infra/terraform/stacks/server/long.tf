# The machine of the long trainings: a node of the same Kubernetes (K3s) as the server, only for them.
# It is off, and costs almost nothing, until a long training waits for it. Then the server turns it
# on (deploy/server/nexus.sh machines), and it turns itself off when it has nothing to do, also when
# the server is off. In EKS this is the group of machines "long", and its autoscaler does the same.

resource "aws_security_group" "long" {
  name_prefix = "${local.name}-long-"
  description = "Only the server comes in"
  vpc_id      = aws_vpc.this.id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_egress_rule" "long" {
  security_group_id = aws_security_group.long.id
  description       = "To AWS, to the server, and to download packages. The code of people has no network"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

locals {
  between_nodes = {
    "server from long, Kubernetes" = { into = "machine", from = "long", port = 6443, protocol = "tcp" }
    "server from long, network"    = { into = "machine", from = "long", port = 8472, protocol = "udp" }
    "long from server, network"    = { into = "long", from = "machine", port = 8472, protocol = "udp" }
    "long from server, kubelet"    = { into = "long", from = "machine", port = 10250, protocol = "tcp" }
  }
  groups = { machine = aws_security_group.machine.id, long = aws_security_group.long.id }
}

resource "aws_vpc_security_group_ingress_rule" "between_nodes" {
  for_each                     = local.between_nodes
  security_group_id            = local.groups[each.value.into]
  referenced_security_group_id = local.groups[each.value.from]
  description                  = each.key
  ip_protocol                  = each.value.protocol
  from_port                    = each.value.port
  to_port                      = each.value.port
}

resource "aws_instance" "long" {
  ami                         = data.aws_ssm_parameter.system.value
  instance_type               = var.long_machine_size
  subnet_id                   = aws_subnet.machine.id
  vpc_security_group_ids      = [aws_security_group.long.id]
  iam_instance_profile        = aws_iam_instance_profile.long.name
  associate_public_ip_address = true # its only way out; nobody can come in
  user_data = templatefile("${path.module}/first-boot-long.sh.tftpl", {
    name   = local.name
    region = var.region
    bucket = aws_s3_bucket.this["programs"].id
  })
  instance_initiated_shutdown_behavior = "stop"
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_type = "gp3"
    volume_size = var.long_machine_disk_gb
    encrypted   = true
  }
  tags = { Name = "${local.name}-long" }
  # Nothing of value stays in it: change its size, or make it again, when no training is running.
  # While it is off it has no address, and without this Terraform would want to make it again.
  lifecycle { ignore_changes = [ami, user_data, associate_public_ip_address] }
  depends_on = [aws_iam_role_policy.long, aws_iam_role_policy.open_files, aws_s3files_mount_target.this]
}

# A system that hangs would keep it on, and paid. After this a training goes on from its last saved point.
resource "aws_cloudwatch_metric_alarm" "long_hangs" {
  alarm_name          = "${local.name}-long-does-not-answer"
  alarm_description   = "The machine of the long trainings does not answer, so AWS starts it again"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed_Instance"
  dimensions          = { InstanceId = aws_instance.long.id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching" # it is off
  alarm_actions       = ["arn:aws:automate:${var.region}:ec2:reboot", aws_sns_topic.alerts.arn]
}

# --- What it may do: its programs, the image, one password, and the folder of the trainings ----

data "aws_iam_policy_document" "long" {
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
    sid       = "ReadHowToJoin"
    actions   = ["ssm:GetParametersByPath"]
    resources = ["arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter/${local.name}-cluster/*", "arn:aws:ssm:${var.region}:${var.aws_account_id}:parameter/${local.name}-cluster"]
  }
}

resource "aws_iam_role" "long" {
  name               = "${local.name}-long"
  assume_role_policy = data.aws_iam_policy_document.who["ec2"].json
}

resource "aws_iam_role_policy" "long" {
  name   = "nexus"
  role   = aws_iam_role.long.id
  policy = data.aws_iam_policy_document.long.json
}

resource "aws_iam_role_policy_attachment" "long" {
  role       = aws_iam_role.long.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "long" {
  name = "${local.name}-long"
  role = aws_iam_role.long.name
}

# --- How both machines find each other. Apart from the passwords of Nexus, which it never reads ---

ephemeral "random_password" "join" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "join" {
  name             = "/${local.name}-cluster/NEXUS_JOIN_TOKEN"
  type             = "SecureString"
  value_wo         = ephemeral.random_password.join.result
  value_wo_version = 1
}

resource "aws_ssm_parameter" "cluster" {
  for_each = {
    NEXUS_SERVER_ADDRESS   = aws_instance.this.private_ip
    NEXUS_FOLDER_TRAININGS = aws_s3files_file_system.this["trainings"].id
  }
  name  = "/${local.name}-cluster/${each.key}"
  type  = "String"
  value = each.value
}
