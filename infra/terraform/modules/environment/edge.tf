# Internet -> CloudFront -> internal load balancer -> NodePorts on the cluster node.
# Two routes per environment: the API paths go to Envoy, everything else to the UI.
# The shared load balancer tells the environments apart by a header CloudFront adds.

locals {
  env_header = "X-Nexus-Env"

  routes = {
    # Envoy turns the UI's JSON calls into gRPC. It has no health page, so any HTTP answer counts.
    api = { port = var.node_ports.api, paths = ["/michelangelo.api.*"], health = "/", ok = "200-499", offset = 0 }
    ui  = { port = var.node_ports.ui, paths = ["/*"], health = "/", ok = "200", offset = 1 }
  }
}

resource "aws_lb_target_group" "this" {
  for_each             = local.routes
  name                 = "${local.cluster_name}-${each.key}"
  vpc_id               = var.vpc_id
  port                 = each.value.port
  protocol             = "HTTP"
  target_type          = "instance"
  deregistration_delay = 15

  health_check {
    path                = each.value.health
    matcher             = each.value.ok
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_autoscaling_attachment" "this" {
  for_each               = local.routes
  autoscaling_group_name = aws_eks_node_group.this.resources[0].autoscaling_groups[0].name
  lb_target_group_arn    = aws_lb_target_group.this[each.key].arn
}

resource "aws_lb_listener_rule" "this" {
  for_each     = local.routes
  listener_arn = var.alb_listener_arn
  priority     = var.listener_priority_base + each.value.offset

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.this[each.key].arn
  }
  condition {
    http_header {
      http_header_name = local.env_header
      values           = [var.environment]
    }
  }
  condition {
    path_pattern { values = each.value.paths }
  }
}

resource "aws_vpc_security_group_ingress_rule" "alb_to_nodes" {
  security_group_id            = aws_eks_cluster.this.vpc_config[0].cluster_security_group_id
  referenced_security_group_id = var.alb_security_group_id
  description                  = "Load balancer to the service NodePorts"
  ip_protocol                  = "tcp"
  from_port                    = min(values(var.node_ports)...)
  to_port                      = max(values(var.node_ports)...)
}

# --- Sign-in gate ---------------------------------------------------------------
# Michelangelo ships with authentication off ("dummy" mode), and anyone who can reach
# it can run pipelines. The firewall (web_acl_arn) already limits who can connect; this
# shared password is a second lock, because one office address can be many people.

resource "random_password" "gate" {
  length  = 24
  special = false
}

resource "aws_cloudfront_function" "gate" {
  name    = "${local.cluster_name}-gate"
  runtime = "cloudfront-js-2.0"
  comment = "Shared-password gate for the ${var.environment} POC"
  publish = true
  code    = <<-JS
    function handler(event) {
      var expected = "Basic ${base64encode("nexus:${random_password.gate.result}")}";
      var header = event.request.headers.authorization;
      if (header && header.value === expected) {
        return event.request;
      }
      return {
        statusCode: 401,
        statusDescription: "Unauthorized",
        headers: { "www-authenticate": { value: 'Basic realm="Nexus POC"' } }
      };
    }
  JS
}

# --- CloudFront -------------------------------------------------------------------

data "aws_cloudfront_cache_policy" "disabled" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "optimized" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "all_viewer" { name = "Managed-AllViewerExceptHostHeader" }

resource "aws_cloudfront_distribution" "this" {
  enabled = true
  # The firewall lists IPv4 addresses, so viewers must arrive over IPv4.
  is_ipv6_enabled = false
  web_acl_id      = var.web_acl_arn
  comment         = local.cluster_name
  price_class     = "PriceClass_100"
  http_version    = "http2and3"

  origin {
    origin_id   = "cluster"
    domain_name = var.alb_dns_name
    vpc_origin_config {
      vpc_origin_id            = var.vpc_origin_id
      origin_read_timeout      = 60
      origin_keepalive_timeout = 5
    }
    custom_header {
      name  = local.env_header
      value = var.environment
    }
  }

  origin {
    origin_id                = "static"
    domain_name              = var.static_bucket_domain_name
    origin_access_control_id = var.static_oac_id
  }

  default_cache_behavior {
    target_origin_id         = "cluster"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = true
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.gate.arn
    }
  }

  # The outside-hours page lives in S3 and needs no password.
  ordered_cache_behavior {
    path_pattern           = "/service-hours.html"
    target_origin_id       = "static"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.optimized.id
  }

  # No node (outside hours, or still starting) means the load balancer answers 502/503/504.
  dynamic "custom_error_response" {
    for_each = [502, 503, 504]
    content {
      error_code            = custom_error_response.value
      response_code         = 503
      response_page_path    = "/service-hours.html"
      error_caching_min_ttl = 10
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
