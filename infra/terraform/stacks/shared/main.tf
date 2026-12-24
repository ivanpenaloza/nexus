# Everything dev and prod share: network, the internal load balancer,
# the outside-hours page, image registries, CI/CD and the cost alarm.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = ">= 6.0" }
  }
  backend "s3" {
    key          = "shared/terraform.tfstate"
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

# CloudFront is a global service: its firewall must be created in us-east-1,
# whatever region the rest of the project lives in.
provider "aws" {
  alias               = "global"
  profile             = var.aws_profile
  region              = "us-east-1"
  allowed_account_ids = [var.aws_account_id]
  default_tags { tags = { Project = "nexus-poc", Environment = "shared", ManagedBy = "terraform" } }
}

locals {
  name         = "nexus-poc"
  environments = ["dev", "prod"]
}

module "network" {
  source = "../../modules/network"
  name   = local.name
}

# --- Internal load balancer, reached only through CloudFront ---------------

resource "aws_security_group" "alb" {
  name_prefix = "${local.name}-alb-"
  # Changing this text would replace the security group, which the environments refer to.
  description = "Internal load balancer: reachable only from inside the VPC (CloudFront VPC origin)"
  vpc_id      = module.network.vpc_id
  egress {
    description = "To cluster nodes"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = [module.network.vpc_cidr]
  }
  lifecycle { create_before_destroy = true }
}

resource "aws_lb" "internal" {
  count              = var.deployed ? 1 : 0
  name               = local.name
  internal           = true
  load_balancer_type = "application"
  subnets            = module.network.isolated_subnet_ids
  security_groups    = [aws_security_group.alb.id]
  idle_timeout       = 120
}

resource "aws_lb_listener" "http" {
  count             = var.deployed ? 1 : 0
  load_balancer_arn = aws_lb.internal[0].arn
  port              = 80
  protocol          = "HTTP"

  # Requests that match no environment rule are refused.
  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "Not found"
      status_code  = "404"
    }
  }
}

resource "aws_cloudfront_vpc_origin" "alb" {
  count = var.deployed ? 1 : 0
  vpc_origin_endpoint_config {
    name                   = local.name
    arn                    = aws_lb.internal[0].arn
    http_port              = 80
    https_port             = 443
    origin_protocol_policy = "http-only"
    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }
}

# CloudFront creates this security group in the VPC for its private link. The load
# balancer must name it: a rule that only allows the VPC's address range does not
# match CloudFront's traffic, and every request times out.
data "aws_security_group" "cloudfront_vpc_origin" {
  count      = var.deployed ? 1 : 0
  vpc_id     = module.network.vpc_id
  name       = "CloudFront-VPCOrigins-Service-SG"
  depends_on = [aws_cloudfront_vpc_origin.alb]
}

resource "aws_vpc_security_group_ingress_rule" "cloudfront_to_alb" {
  count                        = var.deployed ? 1 : 0
  security_group_id            = aws_security_group.alb.id
  referenced_security_group_id = data.aws_security_group.cloudfront_vpc_origin[0].id
  description                  = "HTTP from the CloudFront VPC origin"
  ip_protocol                  = "tcp"
  from_port                    = 80
  to_port                      = 80
}

# --- Page shown outside service hours --------------------------------------

resource "aws_s3_bucket" "static" {
  bucket = "${local.name}-static-${var.aws_account_id}"
}

resource "aws_s3_bucket_public_access_block" "static" {
  bucket                  = aws_s3_bucket.static.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_object" "service_hours" {
  bucket        = aws_s3_bucket.static.id
  key           = "service-hours.html"
  content_type  = "text/html; charset=utf-8"
  cache_control = "max-age=60"
  content = templatefile("${path.module}/service-hours.html.tftpl", {
    hours = var.service_hours_text
  })
}

resource "aws_cloudfront_origin_access_control" "static" {
  name                              = "${local.name}-static"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_iam_policy_document" "static" {
  statement {
    sid       = "CloudFrontRead"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.static.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [var.aws_account_id]
    }
  }
}

resource "aws_s3_bucket_policy" "static" {
  bucket = aws_s3_bucket.static.id
  policy = data.aws_iam_policy_document.static.json
}

# --- Who may reach the app ---------------------------------------------------
# One firewall in front of both CloudFront distributions. Only the listed
# addresses get through; everyone else is refused before reaching the cluster.

resource "aws_wafv2_ip_set" "allowed" {
  count              = var.deployed ? 1 : 0
  provider           = aws.global
  name               = "${local.name}-allowed"
  description        = "Addresses allowed to open the Nexus POC"
  scope              = "CLOUDFRONT"
  ip_address_version = "IPV4"
  addresses          = var.allowed_cidrs
}

resource "aws_wafv2_web_acl" "this" {
  count       = var.deployed ? 1 : 0
  provider    = aws.global
  name        = local.name
  description = "Allow only known addresses to reach the Nexus POC"
  scope       = "CLOUDFRONT"

  default_action {
    block {
      custom_response {
        response_code            = 403
        custom_response_body_key = "blocked"
      }
    }
  }

  custom_response_body {
    key          = "blocked"
    content_type = "TEXT_PLAIN"
    content      = "This service is available only from authorised networks."
  }

  rule {
    name     = "allow-known-addresses"
    priority = 1
    action {
      allow {}
    }
    statement {
      ip_set_reference_statement {
        arn = aws_wafv2_ip_set.allowed[0].arn
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-allowed"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = local.name
    sampled_requests_enabled   = true
  }
}

# --- Image registries -------------------------------------------------------

resource "aws_ecr_repository" "this" {
  for_each             = toset(["ui", "apiserver"])
  name                 = "nexus/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "this" {
  for_each   = aws_ecr_repository.this
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 10 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }
      action       = { type = "expire" }
    }]
  })
}

# --- CI/CD -------------------------------------------------------------------

module "cicd" {
  source              = "../../modules/cicd"
  name                = local.name
  aws_account_id      = var.aws_account_id
  region              = var.region
  environments        = local.environments
  pipelines_enabled   = var.deployed
  ecr_repository_arns = [for r in aws_ecr_repository.this : r.arn]
}

# --- Cost alarm ---------------------------------------------------------------

resource "aws_budgets_budget" "monthly" {
  count        = var.budget_email == "" ? 0 : 1
  name         = "${local.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_limit_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = [80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.budget_email]
    }
  }
}

# --- Addresses changed when these resources became optional -------------------

moved {
  from = aws_lb.internal
  to   = aws_lb.internal[0]
}

moved {
  from = aws_lb_listener.http
  to   = aws_lb_listener.http[0]
}

moved {
  from = aws_cloudfront_vpc_origin.alb
  to   = aws_cloudfront_vpc_origin.alb[0]
}

moved {
  from = aws_vpc_security_group_ingress_rule.cloudfront_to_alb
  to   = aws_vpc_security_group_ingress_rule.cloudfront_to_alb[0]
}

moved {
  from = aws_wafv2_ip_set.allowed
  to   = aws_wafv2_ip_set.allowed[0]
}

moved {
  from = aws_wafv2_web_acl.this
  to   = aws_wafv2_web_acl.this[0]
}
