# VS Code in the browser has an address of its own, apart from the one of Nexus. What runs there is
# the code of people, and in the same address it could read the session of whoever opens it.
# People -> CloudFront -> the gate in the machine (deploy/server/gate) -> the VS Code of that person.

resource "aws_cloudfront_vpc_origin" "editor" {
  vpc_origin_endpoint_config {
    name                   = "${local.name}-editor"
    arn                    = aws_instance.this.arn
    http_port              = 8080
    https_port             = 443
    origin_protocol_policy = "http-only" # inside the network of AWS
    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }
}

resource "aws_vpc_security_group_ingress_rule" "editor" {
  security_group_id            = aws_security_group.machine.id
  referenced_security_group_id = data.aws_security_group.cloudfront.id
  description                  = "The gate of VS Code, from the private link of CloudFront"
  ip_protocol                  = "tcp"
  from_port                    = 8080
  to_port                      = 8080
}

resource "aws_cloudfront_function" "editor_door" {
  name    = "${local.name}-editor-door"
  runtime = "cloudfront-js-2.0"
  comment = "Lets in only our addresses, and changes no path"
  publish = true
  code = replace(replace(file("${path.module}/door.js"), "/*ALLOWED*/ []", jsonencode(var.allowed_cidrs)),
  "IS_PORTAL = true", "IS_PORTAL = false")
}

resource "aws_cloudfront_distribution" "editor" {
  enabled         = true
  comment         = "${local.name}-editor"
  is_ipv6_enabled = false # the list of addresses is of IPv4
  price_class     = "PriceClass_100"
  http_version    = "http2and3"

  origin {
    origin_id           = "gate"
    domain_name         = aws_instance.this.private_dns
    connection_attempts = 1
    connection_timeout  = 5
    vpc_origin_config {
      vpc_origin_id            = aws_cloudfront_vpc_origin.editor.id
      origin_read_timeout      = 60
      origin_keepalive_timeout = 60
    }
  }

  # Nothing is kept here: each answer is of one person. Their browser keeps the files of VS Code.
  default_cache_behavior {
    target_origin_id         = "gate"
    viewer_protocol_policy   = "https-only"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = true
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.editor_door.arn
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
