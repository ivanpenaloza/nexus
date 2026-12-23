variable "environment" {
  description = "dev or prod"
  type        = string
}

variable "name" {
  type    = string
  default = "nexus-poc"
}

variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "alb_security_group_id" { type = string }
variable "alb_listener_arn" { type = string }
variable "alb_dns_name" { type = string }
variable "vpc_origin_id" { type = string }
variable "static_bucket_domain_name" { type = string }
variable "static_oac_id" { type = string }
variable "deploy_role_arn" { type = string }
variable "web_acl_arn" {
  description = "Firewall that decides which addresses may reach this environment"
  type        = string
}

variable "listener_priority_base" {
  description = "First of two consecutive listener rule priorities; must differ per environment"
  type        = number
}

variable "kubernetes_version" {
  description = "Leave null to use the current EKS default. The cluster is kept on standard support."
  type        = string
  default     = null
}

variable "node_instance_type" {
  description = "Michelangelo's own sandbox needs 12 GiB of memory, so 16 GiB is the floor"
  type        = string
  default     = "t3.xlarge"
}

variable "node_disk_gb" {
  type    = number
  default = 80
}

variable "api_public_access_cidrs" {
  description = "Who may reach the Kubernetes API endpoint (IAM authentication is always required)"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "schedule_timezone" {
  type    = string
  default = "America/Mexico_City"
}

variable "schedule_start" {
  description = "Node comes up. 15 minutes before opening, because a fresh node pulls every image again."
  type        = string
  default     = "cron(45 7 ? * MON-FRI *)"
}

variable "schedule_stop" {
  type    = string
  default = "cron(0 18 ? * MON-FRI *)"
}

variable "node_ports" {
  description = "NodePorts the in-cluster services listen on (see deploy/)"
  type        = object({ ui = number, api = number })
  default     = { ui = 30011, api = 30010 }
}
