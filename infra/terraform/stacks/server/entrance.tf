# People -> CloudFront -> the screens in S3, and the API in the machine by a private link.
# The machine has no door open to the internet, and no domain is needed.

locals {
  buckets = toset(["portal", "programs"])
}

resource "aws_s3_bucket" "this" {
  for_each = local.buckets
  bucket   = "${local.name}-${each.key}-${var.aws_account_id}"
}

resource "aws_s3_bucket_public_access_block" "this" {
  for_each                = local.buckets
  bucket                  = aws_s3_bucket.this[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

data "aws_iam_policy_document" "portal" {
  statement {
    sid       = "OnlyThisDistribution"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.this["portal"].arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceArn"
      values   = [aws_cloudfront_distribution.this.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "portal" {
  bucket = aws_s3_bucket.this["portal"].id
  policy = data.aws_iam_policy_document.portal.json
}

# What people read while the machine is off, in the same shape as an error of the API.
resource "aws_s3_object" "closed" {
  bucket        = aws_s3_bucket.this["portal"].id
  key           = "closed.json"
  content_type  = "application/json"
  cache_control = "no-cache"
  content = jsonencode({ detail = {
    error   = "closed"
    message = "Nexus is off now, or it is starting. ${var.hours_text}"
  } })
}

resource "aws_ecr_repository" "this" {
  name                 = local.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

# Seven images in each version, so this one and the one before stay, to go back.
resource "aws_ecr_lifecycle_policy" "this" {
  repository = aws_ecr_repository.this.name
  policy = jsonencode({ rules = [{
    rulePriority = 1
    description  = "Keep the last three versions"
    selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 15 }
    action       = { type = "expire" }
  }] })
}

resource "aws_cloudfront_vpc_origin" "machine" {
  vpc_origin_endpoint_config {
    name                   = local.name
    arn                    = aws_instance.this.arn
    http_port              = 80
    https_port             = 443
    origin_protocol_policy = "http-only" # inside the network of AWS
    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }
}

# CloudFront makes this group with its private link. The machine opens only to it: the list of
# networks of CloudFront would also let in the distributions of other companies.
data "aws_security_group" "cloudfront" {
  vpc_id     = aws_vpc.this.id
  name       = "CloudFront-VPCOrigins-Service-SG"
  depends_on = [aws_cloudfront_vpc_origin.machine]
}

resource "aws_vpc_security_group_ingress_rule" "machine" {
  security_group_id            = aws_security_group.machine.id
  referenced_security_group_id = data.aws_security_group.cloudfront.id
  description                  = "The API, from the private link of CloudFront"
  ip_protocol                  = "tcp"
  from_port                    = 80
  to_port                      = 80
}

resource "aws_cloudfront_function" "door" {
  name    = "${local.name}-door"
  runtime = "cloudfront-js-2.0"
  comment = "Lets in only our addresses, and gives every screen the same page"
  publish = true
  code    = replace(file("${path.module}/door.js"), "/*ALLOWED*/ []", jsonencode(var.allowed_cidrs))
}

resource "aws_cloudfront_origin_access_control" "portal" {
  name                              = "${local.name}-portal"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_cloudfront_cache_policy" "disabled" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "optimized" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "all_viewer" { name = "Managed-AllViewerExceptHostHeader" }
data "aws_cloudfront_response_headers_policy" "security" { name = "Managed-SecurityHeadersPolicy" }

resource "aws_cloudfront_distribution" "this" {
  enabled             = true
  comment             = local.name
  default_root_object = "index.html"
  is_ipv6_enabled     = false # the list of addresses is of IPv4
  price_class         = "PriceClass_100"
  http_version        = "http2and3"

  origin {
    origin_id                = "portal"
    domain_name              = aws_s3_bucket.this["portal"].bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.portal.id
  }
  origin {
    origin_id           = "machine"
    domain_name         = aws_instance.this.private_dns
    connection_attempts = 1 # when it is off, people know it in 5 seconds and not in 30
    connection_timeout  = 5
    vpc_origin_config {
      vpc_origin_id            = aws_cloudfront_vpc_origin.machine.id
      origin_read_timeout      = 60
      origin_keepalive_timeout = 5
    }
  }

  default_cache_behavior {
    target_origin_id           = "portal"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.security.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.door.arn
    }
  }
  ordered_cache_behavior {
    path_pattern             = "/api/*"
    target_origin_id         = "machine"
    viewer_protocol_policy   = "https-only"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = false # the answers of the assistant arrive in parts
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.door.arn
    }
  }

  # Only these two: Nexus itself answers 503, with its own reason, and never one of these.
  dynamic "custom_error_response" {
    for_each = [502, 504]
    content {
      error_code            = custom_error_response.value
      response_code         = 503
      response_page_path    = "/closed.json"
      error_caching_min_ttl = 5
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
