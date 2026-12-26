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

variable "models" {
  description = "The models that the assistant is allowed to ask. The one it uses is chosen in Parameter Store"
  type        = list(string)
  default = [
    "anthropic.claude-opus-5-6",
    "anthropic.claude-opus-5-5",
    "anthropic.claude-sonnet-5-6",
    "anthropic.claude-sonnet-4-6",
  ]
}

variable "model" {
  description = "The model it starts with. Later changes are made in Parameter Store"
  type        = string
  default     = "anthropic.claude-sonnet-4-6"
  validation {
    condition     = contains(var.models, var.model)
    error_message = "It has to be one of the models that the assistant is allowed to ask."
  }
}
