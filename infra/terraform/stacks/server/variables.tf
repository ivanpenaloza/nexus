variable "aws_profile" {
  description = "AWS CLI profile of the account"
  type        = string
}

variable "aws_account_id" {
  description = "The account; Terraform refuses to run against any other"
  type        = string
}

variable "region" {
  type    = string
  default = "us-west-2"
}

variable "allowed_cidrs" {
  description = "Public IPv4 addresses that can open Nexus, as in [\"203.0.113.7/32\"]. Everyone else is refused"
  type        = list(string)
  validation {
    condition     = length(var.allowed_cidrs) > 0 && alltrue([for c in var.allowed_cidrs : can(cidrhost(c, 0)) && !strcontains(c, ":") && try(tonumber(split("/", c)[1]) >= 8, false)])
    error_message = "List at least one IPv4 network, from /8 to /32. A wider one would open Nexus to the internet."
  }
}

variable "email_domains" {
  description = "The emails that can have an account, separated by commas, as in company.com"
  type        = string
  validation {
    condition     = length(trimspace(var.email_domains)) > 0
    error_message = "Without a domain nobody could create an account."
  }
}

variable "organization" {
  description = "The first word of the name of every bucket of the medallion. It never changes once there is data"
  type        = string
  default     = "organization"
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{0,12}$", var.organization))
    error_message = "Up to 13 lower-case letters, digits or hyphens."
  }
}

variable "alert_email" {
  description = "Who hears about the spending and the problems. Empty: nobody, and no limit of spending is watched"
  type        = string
  default     = ""
}

variable "budget_usd" {
  description = "The spending of a month that gives a warning. It warns, and does not stop anything"
  type        = number
  default     = 100
}

variable "machine_size" {
  description = "r6a.large has 2 processors and 16 GB"
  type        = string
  default     = "r6a.large"
}

variable "long_machine_size" {
  description = "The machine of the long trainings. m7a.medium has 1 processor and 4 GB. To change it, first wait until it is off"
  type        = string
  default     = "m7a.medium"
}

variable "long_machine_disk_gb" {
  description = "Only the system and the image of the trainings"
  type        = number
  default     = 16
}

variable "database_size" {
  type    = string
  default = "db.t4g.micro"
}

variable "database_password_version" {
  description = "Add one to change the password of the database"
  type        = number
  default     = 1
}

variable "data_disk_gb" {
  description = "Files, models and logs. It can grow, never shrink"
  type        = number
  default     = 20
}

variable "timezone" {
  type    = string
  default = "America/Mexico_City"
}

variable "turn_on" {
  description = "When AWS turns the machine on. Before the working day, because the database takes some minutes"
  type        = string
  default     = "cron(30 7 ? * MON-FRI *)"
}

variable "open_from" {
  description = "From this time, Monday to Friday, it never turns itself off. As 0730"
  type        = string
  default     = "0730"
}

variable "open_until" {
  description = "From this time it turns itself off, once nothing is running. As 1800"
  type        = string
  default     = "1800"
}

variable "longest_work_hours" {
  description = "How long one training or one pipeline can take, also at night and at weekends. It keeps the server on: 168 hours, a week, cost about 26 USD"
  type        = number
  default     = 168
  validation {
    condition     = var.longest_work_hours >= 6 && var.longest_work_hours <= 336 && floor(var.longest_work_hours) == var.longest_work_hours
    error_message = "From 6 to 336 whole hours."
  }
}

variable "hours_text" {
  description = "What people read when it is off"
  type        = string
  default     = "It is on from Monday to Friday, 8:00 to 18:00 (Mexico City)."
}

# From stacks/assistant and stacks/mail: scripts/server.sh writes them in roles.auto.tfvars. One that
# a person writes in terraform.tfvars stays instead. Empty: that part is not connected.
variable "assistant_role" {
  type    = string
  default = ""
}

variable "assistant_parameters" {
  type    = string
  default = "/nexus-poc/assistant"
}

variable "mail_role" {
  type    = string
  default = ""
}

variable "mail_from" {
  type    = string
  default = ""
}
