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

# Addresses are personal: write them in terraform.tfvars beside this file, which git ignores.
variable "sender" {
  description = "The address that Nexus writes from, in lower case. Its owner has to accept a message from AWS"
  type        = string
  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.sender)) && var.sender == lower(var.sender)
    error_message = "Write one complete email, in lower case."
  }
}

variable "test_receivers" {
  description = "Other people who can receive mail while SES is in test mode. Each has to accept a message from AWS"
  type        = set(string)
  default     = []
}
