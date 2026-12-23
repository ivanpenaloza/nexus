terraform {
  required_version = ">= 1.11"
  required_providers {
    aws    = { source = "hashicorp/aws", version = ">= 6.0" }
    random = { source = "hashicorp/random", version = ">= 3.6" }
  }
  backend "s3" {
    key          = "envs/prod/terraform.tfstate"
    use_lockfile = true
    # bucket, region and profile come from ../../backend.hcl
  }
}

variable "aws_profile" { type = string }
variable "aws_account_id" { type = string }
variable "state_bucket" { type = string }
variable "region" {
  type    = string
  default = "us-west-2"
}

provider "aws" {
  profile             = var.aws_profile
  region              = var.region
  allowed_account_ids = [var.aws_account_id]
  default_tags { tags = { Project = "nexus-poc", Environment = "prod", ManagedBy = "terraform" } }
}

data "terraform_remote_state" "shared" {
  backend = "s3"
  config = {
    bucket  = var.state_bucket
    key     = "shared/terraform.tfstate"
    region  = var.region
    profile = var.aws_profile
  }
}

module "environment" {
  source      = "../../modules/environment"
  environment = "prod"

  vpc_id                    = data.terraform_remote_state.shared.outputs.vpc_id
  public_subnet_ids         = data.terraform_remote_state.shared.outputs.public_subnet_ids
  alb_security_group_id     = data.terraform_remote_state.shared.outputs.alb_security_group_id
  alb_listener_arn          = data.terraform_remote_state.shared.outputs.alb_listener_arn
  alb_dns_name              = data.terraform_remote_state.shared.outputs.alb_dns_name
  vpc_origin_id             = data.terraform_remote_state.shared.outputs.vpc_origin_id
  static_bucket_domain_name = data.terraform_remote_state.shared.outputs.static_bucket_domain_name
  static_oac_id             = data.terraform_remote_state.shared.outputs.static_oac_id
  deploy_role_arn           = data.terraform_remote_state.shared.outputs.deploy_role_arn
  web_acl_arn               = data.terraform_remote_state.shared.outputs.web_acl_arn
  listener_priority_base    = 200
}

output "cluster_name" { value = module.environment.cluster_name }
output "url" { value = module.environment.url }
output "kubeconfig_command" { value = module.environment.kubeconfig_command }
output "gate_user" { value = module.environment.gate_user }
output "gate_password" {
  value     = module.environment.gate_password
  sensitive = true
}
