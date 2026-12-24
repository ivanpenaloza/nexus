variable "name" { type = string }
variable "aws_account_id" { type = string }
variable "region" { type = string }
variable "environments" { type = list(string) }
variable "ecr_repository_arns" { type = list(string) }

variable "branches" {
  description = "Which branch deploys to which environment"
  type        = map(string)
  default     = { dev = "develop", prod = "main" }
}

variable "build_image" {
  type    = string
  default = "aws/codebuild/standard:7.0"
}

variable "pipelines_enabled" {
  description = "Create the deploy pipelines. Off while nothing is deployed, so a merge does not start a deploy that has no target."
  type        = bool
  default     = true
}
