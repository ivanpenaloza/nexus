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
