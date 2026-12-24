output "vpc_id" { value = module.network.vpc_id }
output "vpc_cidr" { value = module.network.vpc_cidr }
output "public_subnet_ids" { value = module.network.public_subnet_ids }
output "alb_security_group_id" { value = aws_security_group.alb.id }
output "alb_listener_arn" { value = one(aws_lb_listener.http[*].arn) }
output "alb_dns_name" { value = one(aws_lb.internal[*].dns_name) }
output "vpc_origin_id" { value = one(aws_cloudfront_vpc_origin.alb[*].id) }
output "static_bucket_domain_name" { value = aws_s3_bucket.static.bucket_regional_domain_name }
output "static_oac_id" { value = aws_cloudfront_origin_access_control.static.id }
output "web_acl_arn" { value = one(aws_wafv2_web_acl.this[*].arn) }
output "ecr_repository_urls" { value = { for k, r in aws_ecr_repository.this : k => r.repository_url } }
output "deploy_role_arn" { value = module.cicd.deploy_role_arn }
output "codecommit_clone_url_http" { value = module.cicd.clone_url_http }
output "codecommit_clone_url_grc" { value = "codecommit::${var.region}://${module.cicd.repository_name}" }
