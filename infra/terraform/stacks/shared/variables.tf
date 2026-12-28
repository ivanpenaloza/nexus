variable "aws_profile" {
  description = "AWS CLI profile of the dedicated POC account"
  type        = string
}

variable "aws_account_id" {
  description = "Account ID of the dedicated POC account; Terraform refuses to run against any other"
  type        = string
}

variable "region" {
  type    = string
  default = "us-west-2"
}

variable "allowed_cidrs" {
  description = "Public IPv4 addresses allowed to open the app, in CIDR form, e.g. [\"203.0.113.7/32\"]. Everyone else is refused."
  type        = list(string)

  validation {
    condition     = length(var.allowed_cidrs) > 0 && alltrue([for c in var.allowed_cidrs : can(cidrhost(c, 0)) && !startswith(c, "0.0.0.0/")])
    error_message = "List at least one IPv4 CIDR, and not 0.0.0.0/0: that would open the app to the whole internet."
  }
}

variable "service_hours_text" {
  description = "Text shown on the page served outside service hours"
  type        = string
  default     = "Monday to Friday, 8:00 a.m. to 6:00 p.m. (Mexico City time)"
}

variable "budget_limit_usd" {
  type    = number
  default = 300
}

variable "budget_email" {
  description = "Where cost alarms are sent; leave empty to skip the budget"
  type        = string
  default     = ""
}

variable "deployed" {
  description = "Whether anything is deployed. When false, the load balancer, the firewall and the deploy pipelines are not created, so the account costs almost nothing. The repository, the pull-request test gate, the network and the registries stay."
  type        = bool
  default     = false
}
