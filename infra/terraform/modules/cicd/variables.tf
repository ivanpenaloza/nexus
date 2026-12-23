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
